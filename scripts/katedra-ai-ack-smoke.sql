-- Smoke za 0214: zapis potvrde mentorova dopustenja (gen->'aiAck') upisuje se samo kroz RPC.
--
-- Golim postgres:16 (bez Supabase sheme) glumimo auth.uid()/auth.jwt(), uloge i minimalnu
-- katedra_projects s istim kljucem sukoba i RLS vlasnika kao produkcija, pa ucitavamo PRAVU
-- migraciju. Sve u transakciji koja se na kraju vraca.
\set ON_ERROR_STOP on
begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create or replace function public.academic_suite_is_permanent_user() returns boolean
language sql stable set search_path = public as
  $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is false $$;
grant execute on function public.academic_suite_is_permanent_user() to authenticated, service_role;

create table public.katedra_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  guest_project_id text not null,
  project_id text not null,
  gen jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, guest_project_id)
);
alter table public.katedra_projects enable row level security;
create policy own_select on public.katedra_projects for select to authenticated using (auth.uid() = user_id);
create policy own_insert on public.katedra_projects for insert to authenticated with check (auth.uid() = user_id);
create policy own_update on public.katedra_projects for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.katedra_projects for delete to authenticated using (auth.uid() = user_id);
grant select, insert, update, delete on public.katedra_projects to authenticated;
grant all on public.katedra_projects to service_role;

insert into auth.users values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.katedra_projects (user_id, guest_project_id, project_id, gen) values
  ('11111111-1111-4111-8111-111111111111', 'guest-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{"mode":"x"}'),
  ('22222222-2222-4222-8222-222222222222', 'guest-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '{}');

\i supabase/migrations/0214_katedra_ai_ack_guard.sql
-- Idempotencija: drugi prolaz migracije prolazi bez greske.
\i supabase/migrations/0214_katedra_ai_ack_guard.sql

-- Ocekivana greska s tocnim SQLSTATE i oznakom poruke; inace smoke pada.
create function pg_temp.expect_error(stmt text, state text, marker text, what text) returns void
language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate = state and position(marker in sqlerrm) > 0 then
      raise notice 'ok: %', what;
      return;
    end if;
    raise exception 'FAIL %: dobiveno % %, ocekivano % %', what, sqlstate, sqlerrm, state, marker;
  end;
  raise exception 'FAIL %: naredba je prosla, ocekivana greska %', what, state;
end $$;
grant execute on function pg_temp.expect_error(text, text, text, text) to authenticated, anon;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true),
       set_config('request.jwt.claims', '{"is_anonymous":false}', true);

-- 1. Izravni UPDATE koji upisuje aiAck: odbijen.
select pg_temp.expect_error(
  $q$update public.katedra_projects set gen = gen || '{"aiAck":{"generate_large_sections":{"factId":"f1","at":"2020-01-01T00:00:00.000Z","statementVersion":"mentor-ai-v1"}}}' where guest_project_id = 'guest-a'$q$,
  '42501', 'KATEDRA_AI_ACK_RPC_ONLY', 'izravni UPDATE aiAck odbijen');

-- 2. Izravni INSERT novog retka s aiAck: odbijen.
select pg_temp.expect_error(
  $q$insert into public.katedra_projects (user_id, guest_project_id, project_id, gen) values ('11111111-1111-4111-8111-111111111111', 'guest-n', 'n', '{"aiAck":{"generate_large_sections":{"factId":"f1"}}}')$q$,
  '42501', 'KATEDRA_AI_ACK_RPC_ONLY', 'izravni INSERT s aiAck odbijen');

-- 3. RPC upisuje posluziteljsko vrijeme, fiksnu verziju i factId za dvije mogucnosti.
do $$
declare r jsonb; g jsonb;
begin
  r := public.katedra_set_ai_ack('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'fact-1',
    array['generate_large_sections', 'paraphrase_for_submission', 'generate_large_sections'], 'mentor-ai-v1');
  if r ->> 'status' <> 'saved' or (select count(*) from jsonb_object_keys(r -> 'aiAck')) <> 2 then
    raise exception 'FAIL RPC povrat: %', r;
  end if;
  select gen into g from public.katedra_projects where guest_project_id = 'guest-a';
  if g -> 'aiAck' -> 'generate_large_sections' ->> 'factId' <> 'fact-1'
     or g -> 'aiAck' -> 'paraphrase_for_submission' ->> 'statementVersion' <> 'mentor-ai-v1'
     or (g -> 'aiAck' -> 'generate_large_sections' ->> 'at')
        <> to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
     or g ->> 'mode' <> 'x' then
    raise exception 'FAIL RPC zapis: %', g;
  end if;
  raise notice 'ok: RPC upisao posluziteljsko vrijeme i sacuvao ostatak gen';
exception when sqlstate '42501' then
  raise exception 'FAIL RPC upis odbijen: %', sqlerrm;
end $$;

-- 3b. Drugi RPC poziv po guest_project_id dodaje mogucnost i ne brise postojece.
do $$
declare g jsonb;
begin
  perform public.katedra_set_ai_ack('guest-a', 'fact-2', array['generate_submission_text'], 'mentor-ai-v1');
  select gen -> 'aiAck' into g from public.katedra_projects where guest_project_id = 'guest-a';
  if (select count(*) from jsonb_object_keys(g)) <> 3 or g -> 'generate_submission_text' ->> 'factId' <> 'fact-2' then
    raise exception 'FAIL RPC spajanje: %', g;
  end if;
  raise notice 'ok: RPC po guest_project_id spaja mogucnosti';
end $$;

-- 4. Upsert cijelog gen (Katedrin PUT /api/state) s nepromijenjenim aiAck: prolazi.
do $$
declare stored jsonb; g jsonb;
begin
  select gen -> 'aiAck' into stored from public.katedra_projects where guest_project_id = 'guest-a';
  insert into public.katedra_projects (user_id, guest_project_id, project_id, gen)
    values ('11111111-1111-4111-8111-111111111111', 'guest-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      jsonb_build_object('mode', 'y', 'aiAck', stored))
    on conflict (user_id, guest_project_id) do update set gen = excluded.gen;
  select gen into g from public.katedra_projects where guest_project_id = 'guest-a';
  if g ->> 'mode' <> 'y' or g -> 'aiAck' <> stored then
    raise exception 'FAIL upsert s nepromijenjenim aiAck: %', g;
  end if;
  update public.katedra_projects set gen = gen || '{"mode":"z"}' where guest_project_id = 'guest-a';
  raise notice 'ok: upsert i UPDATE s nepromijenjenim aiAck prolaze';
exception when sqlstate '42501' then
  raise exception 'FAIL upsert s nepromijenjenim aiAck odbijen: %', sqlerrm;
end $$;

-- 5. Upsert koji krivotvori vrijeme postojece potvrde: odbijen.
select pg_temp.expect_error(
  $q$insert into public.katedra_projects (user_id, guest_project_id, project_id, gen) values ('11111111-1111-4111-8111-111111111111', 'guest-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', jsonb_set((select gen from public.katedra_projects where guest_project_id = 'guest-a'), '{aiAck,generate_large_sections,at}', '"2020-01-01T00:00:00.000Z"')) on conflict (user_id, guest_project_id) do update set gen = excluded.gen$q$,
  '42501', 'KATEDRA_AI_ACK_RPC_ONLY', 'upsert s krivotvorenim at odbijen');

-- 6. Brisanje zapisa izravnim UPDATE-om: odbijeno (zapis je dokaz).
select pg_temp.expect_error(
  $q$update public.katedra_projects set gen = gen - 'aiAck' where guest_project_id = 'guest-a'$q$,
  '42501', 'KATEDRA_AI_ACK_RPC_ONLY', 'brisanje aiAck UPDATE-om odbijeno');

-- 7. Ulazne provjere RPC-a.
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-a', 'fact-1', array['generate_large_sections'], 'mentor-ai-v2')$q$,
  '22023', 'KATEDRA_AI_ACK_INVALID', 'kriva verzija izjave');
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-a', 'fact 1;drop', array['generate_large_sections'], 'mentor-ai-v1')$q$,
  '22023', 'KATEDRA_AI_ACK_INVALID', 'neispravan factId');
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-a', 'fact-1', array['socratic'], 'mentor-ai-v1')$q$,
  '22023', 'KATEDRA_AI_ACK_INVALID', 'nepoznata mogucnost');
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-a', 'fact-1', array[]::text[], 'mentor-ai-v1')$q$,
  '22023', 'KATEDRA_AI_ACK_INVALID', 'prazne mogucnosti');

-- 8. Tudi projekt kroz RPC: nije pronaden, tudi redak netaknut.
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'fact-1', array['generate_large_sections'], 'mentor-ai-v1')$q$,
  'P0002', 'KATEDRA_AI_ACK_NOT_FOUND', 'tudi projekt po project_id');
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-b', 'fact-1', array['generate_large_sections'], 'mentor-ai-v1')$q$,
  'P0002', 'KATEDRA_AI_ACK_NOT_FOUND', 'tudi projekt po guest_project_id');

-- 9. Anonimni racun: odbijen.
select set_config('request.jwt.claims', '{"is_anonymous":true}', true);
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-a', 'fact-1', array['generate_large_sections'], 'mentor-ai-v1')$q$,
  '42501', 'KATEDRA_AI_ACK_AUTH', 'anonimni racun');

-- 10. Bez prijave: odbijen.
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error($q$select public.katedra_set_ai_ack('guest-a', 'fact-1', array['generate_large_sections'], 'mentor-ai-v1')$q$,
  '42501', 'KATEDRA_AI_ACK_AUTH', 'bez prijave');

-- 11. GUC ne curi iz RPC-a: nakon RPC-a u istoj transakciji izravni upis i dalje pada.
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true),
       set_config('request.jwt.claims', '{"is_anonymous":false}', true);
do $$ begin
  perform public.katedra_set_ai_ack('guest-a', 'fact-3', array['generate_large_sections'], 'mentor-ai-v1');
end $$;
select pg_temp.expect_error(
  $q$update public.katedra_projects set gen = jsonb_set(gen, '{aiAck,generate_large_sections,factId}', '"krivo"') where guest_project_id = 'guest-a'$q$,
  '42501', 'KATEDRA_AI_ACK_RPC_ONLY', 'GUC ne curi nakon RPC-a');

-- 12. Brisanje retka (brisanje racuna, odjava projekta) nije pogodeno.
delete from public.katedra_projects where guest_project_id = 'guest-a';
reset role;

-- 13. Prava: anon nema execute, authenticated ima; service_role smije izravno.
do $$ begin
  if has_function_privilege('anon', 'public.katedra_set_ai_ack(text, text, text[], text)', 'execute') then
    raise exception 'FAIL anon ima execute nad katedra_set_ai_ack';
  end if;
  if not has_function_privilege('authenticated', 'public.katedra_set_ai_ack(text, text, text[], text)', 'execute') then
    raise exception 'FAIL authenticated nema execute nad katedra_set_ai_ack';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.katedra_set_ai_ack(text, text, text[], text)'::regprocedure) is not true then
    raise exception 'FAIL katedra_set_ai_ack nije security definer';
  end if;
  raise notice 'ok: prava RPC-a';
end $$;
set role service_role;
update public.katedra_projects set gen = '{"aiAck":{"generate_large_sections":{"factId":"admin"}}}' where guest_project_id = 'guest-b';
reset role;
do $$ begin
  if (select gen -> 'aiAck' -> 'generate_large_sections' ->> 'factId' from public.katedra_projects where guest_project_id = 'guest-b') <> 'admin' then
    raise exception 'FAIL service_role ne moze upisati aiAck';
  end if;
  raise notice 'ok: service_role smije izravni upis';
end $$;

-- Na kraju: postgres (vlasnik, kao SQL editor) bez GUC-a takoder ne prolazi.
select pg_temp.expect_error(
  $q$update public.katedra_projects set gen = '{}' where guest_project_id = 'guest-b'$q$,
  '42501', 'KATEDRA_AI_ACK_RPC_ONLY', 'postgres bez GUC-a odbijen');

\echo 'katedra-ai-ack-smoke: SVE OK'
rollback;
