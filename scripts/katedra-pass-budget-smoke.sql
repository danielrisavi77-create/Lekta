-- Smoke za 0215: AI potrosnja ogranicena po Katedra Passu, ne po danu.
--
-- Golim postgres:16 (bez Supabase sheme) glumimo auth.users, uloge, minimalne academic_projects i
-- entitlements te katedra_wallets/katedra_usage, pa ucitavamo PRAVE migracije 0068, 0079, 0083 i
-- 0215 (dvaput). Sve u transakciji koja se na kraju vraca. now() je u transakciji stalan, pa
-- pg_temp.ostari() pomice rezervacije izvan minutnog prozora zastite od zloupotrebe (ali unutar
-- dnevnog), da se proracun mjeri odvojeno od ogranicenja brzine.
\set ON_ERROR_STOP on
begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
create table auth.users (id uuid primary key);
grant usage on schema public to anon, authenticated, service_role;

create table public.academic_projects (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  deleted_at timestamptz
);
create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  work_type text not null,
  status text not null default 'active',
  order_id text not null default 'o',
  provider text not null,
  product_id text,
  academic_project_id uuid references public.academic_projects(id) on delete set null,
  created_at timestamptz not null default now(),
  purchase_expires_at timestamptz not null
);
create table public.katedra_wallets (user_id uuid primary key, balance bigint not null, updated_at timestamptz default now());
create table public.katedra_usage (user_id uuid, model text, input_tokens integer, output_tokens integer, charged bigint);

insert into auth.users values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444');
insert into public.academic_projects (id, user_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '22222222-2222-4222-8222-222222222222'),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', '33333333-3333-4333-8333-333333333333'),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', '44444444-4444-4444-8444-444444444444');

\i supabase/migrations/0068_katedra_billing_v2.sql
\i supabase/migrations/0079_fix_billing_daily_ceiling.sql
\i supabase/migrations/0083_billing_pending_marker.sql
\i supabase/migrations/0215_katedra_pass_budget.sql

-- Vlasnik mijenja proracun; drugi prolaz migracije ga ne smije vratiti na zadano.
update public.katedra_pass_budgets set budget_units = 1000001 where work_type = 'seminarski';
\i supabase/migrations/0215_katedra_pass_budget.sql
do $$ begin
  if (select budget_units from public.katedra_pass_budgets where work_type = 'seminarski') <> 1000001
     or (select count(*) from public.katedra_pass_budgets) <> 3 then
    raise exception 'FAIL drugi prolaz pregazio vlasnikov proracun';
  end if;
  update public.katedra_pass_budgets set budget_units = 1000000 where work_type = 'seminarski';
  raise notice 'ok: drugi prolaz je no-op za proracune';
end $$;

-- 0. Preopterecenje je jednoznacno za PostgREST (bira po imenima argumenata): v3 nema default,
--    pa poziv s tri ili dva imena pogada samo stari potpis. Default na p_project_id bi ovdje
--    pao s 42725 (u PostgRESTu PGRST203) i srusio Katedru koja jos zove v2.
do $$
declare r jsonb;
begin
  if (select pronargdefaults from pg_proc
      where oid = 'public.katedra_reserve_request(uuid, text, bigint, uuid)'::regprocedure) <> 0 then
    raise exception 'FAIL preopterecenje nije jednoznacno: v3 ima default';
  end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  begin
    r := public.katedra_reserve_request(p_user => '22222222-2222-4222-8222-222222222222',
      p_request_id => 'imena-3', p_estimated_charge => 1);
    r := public.katedra_reserve_request(p_user => '22222222-2222-4222-8222-222222222222',
      p_request_id => 'imena-2');
  exception when ambiguous_function then
    raise exception 'FAIL preopterecenje nije jednoznacno: %', sqlerrm;
  end;
  if r ->> 'status' <> 'reserved' or r ? 'scope' then
    raise exception 'FAIL poziv s imenima nije pogodio stari potpis: %', r;
  end if;
  delete from public.katedra_request_reservations where request_id in ('imena-3', 'imena-2');
  perform set_config('request.jwt.claim.role', '', true);
  raise notice 'ok: poziv s imenima starog ugovora pogada samo stari potpis';
end $$;

-- Passovi: korisnik 1 ima aktivni Seminarski Pass na projektu a1, a2 nema Pass.
-- Korisnik 3 ima istekli i refundirani Pass. Korisnik 4 ima Pass bez retka proracuna.
insert into public.entitlements (id, user_id, work_type, provider, product_id, academic_project_id, created_at, purchase_expires_at, status) values
  ('e0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'seminarski', 'stripe', 'katedra_pass_seminarski', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now() - interval '1 hour', now() + interval '100 days', 'active'),
  ('e0000000-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333', 'seminarski', 'stripe', 'katedra_pass_seminarski', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', now() - interval '200 days', now() - interval '1 day', 'active'),
  ('e0000000-0000-4000-8000-000000000033', '33333333-3333-4333-8333-333333333333', 'seminarski', 'stripe', 'katedra_pass_seminarski', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', now() - interval '2 days', now() + interval '100 days', 'refunded'),
  ('e0000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444', 'diplomski', 'stripe', null, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', now() - interval '1 hour', now() + interval '100 days', 'active');

create function pg_temp.ostari() returns void language sql as
  $$ update public.katedra_request_reservations set created_at = now() - interval '2 minutes'
     where created_at > now() - interval '2 minutes' $$;

create function pg_temp.expect_error(stmt text, state text, what text) returns void
language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate = state then
      raise notice 'ok: %', what;
      return;
    end if;
    raise exception 'FAIL %: dobiveno % %, ocekivano %', what, sqlstate, sqlerrm, state;
  end;
  raise exception 'FAIL %: naredba je prosla, ocekivana greska %', what, state;
end $$;

select set_config('request.jwt.claim.role', 'service_role', true);

-- 1. Glavni regres: dva duga poglavlja istog dana na Passu prolaze (0079 je drugo odbijao s 'rate').
do $$
declare r jsonb;
begin
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'pog-1', 77000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'reserved' or r ->> 'scope' <> 'pass' or (r ->> 'budget')::bigint <> 1000000
     or (r ->> 'remaining')::bigint <> 923000 then
    raise exception 'FAIL prvo poglavlje na Passu: %', r;
  end if;
  -- Stvarna naplata prvog poglavlja i otpustanje rezervacije.
  insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status)
    values ('pog-1', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'm', 10000, 10000, 60000, 'settled');
  perform public.katedra_release_request('11111111-1111-4111-8111-111111111111', 'pog-1');
  perform pg_temp.ostari();
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'pog-2', 77000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'reserved' or (r ->> 'spent')::bigint <> 137000 then
    raise exception 'FAIL drugo poglavlje istog dana na Passu: %', r;
  end if;
  perform pg_temp.ostari();
  raise notice 'ok: drugo poglavlje istog dana prolazi, potrosnja = stvarna naplata + otvorena procjena';
end $$;

-- 2. Stari poziv (Katedra prije v3) i dalje radi i ne broji rezervacije Passa u dnevni strop.
do $$
declare r jsonb;
begin
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'stari-1', 90000);
  if r ->> 'status' <> 'reserved' then
    raise exception 'FAIL stari poziv broji rezervacije Passa u dnevni strop: %', r;
  end if;
  perform pg_temp.ostari();
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'stari-2', 20000);
  if r ->> 'status' <> 'rate' then
    raise exception 'FAIL stari dnevni strop vise ne grize: %', r;
  end if;
  raise notice 'ok: stari ugovor zadrzava dnevni strop s povratom rate';
end $$;

-- 3. Projekt bez Passa kroz v3: dnevni strop, poseban razlog daily_ceiling (ne rate, ne budget).
do $$
declare r jsonb;
begin
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'bez-1', 20000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
  if r ->> 'status' <> 'daily_ceiling' or r ->> 'scope' <> 'daily' then
    raise exception 'FAIL projekt bez Passa: %', r;
  end if;
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'bez-2', 5000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
  if r ->> 'status' <> 'reserved' or r ->> 'scope' <> 'daily' then
    raise exception 'FAIL projekt bez Passa ispod stropa: %', r;
  end if;
  perform pg_temp.ostari();
  raise notice 'ok: projekt bez Passa ostaje pod dnevnim stropom (daily_ceiling)';
end $$;

-- 4. Iscrpljen proracun Passa: 'budget' s preostalim iznosom, nikad 'rate'.
do $$
declare r jsonb;
begin
  update public.katedra_pass_budgets set budget_units = 200000 where work_type = 'seminarski';
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'pog-3', 77000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'budget' or r ->> 'scope' <> 'pass' or (r ->> 'remaining')::bigint <> 63000
     or (r ->> 'spent')::bigint <> 137000 then
    raise exception 'FAIL iscrpljen proracun Passa: %', r;
  end if;
  if exists (select 1 from public.katedra_request_reservations where request_id = 'pog-3') then
    raise exception 'FAIL odbijena rezervacija je upisana';
  end if;
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'pog-3b', 63000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'reserved' or (r ->> 'remaining')::bigint <> 0 then
    raise exception 'FAIL rezervacija tocno do proracuna: %', r;
  end if;
  perform pg_temp.ostari();
  update public.katedra_pass_budgets set budget_units = 1000000 where work_type = 'seminarski';
  raise notice 'ok: iscrpljen proracun vraca budget, rub proracuna prolazi';
end $$;

-- 5. Otpustena rezervacija bez naplate ne trosi proracun; naplata projekta bez rezervacije od
--    kupnje Passa trosi, ona prije kupnje ne.
do $$
declare before_spent bigint; after_spent bigint;
begin
  before_spent := public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001');
  perform public.katedra_release_request('11111111-1111-4111-8111-111111111111', 'pog-3b');
  after_spent := public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001');
  if before_spent - after_spent <> 63000 then
    raise exception 'FAIL otpustena rezervacija i dalje trosi: % -> %', before_spent, after_spent;
  end if;
  insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, created_at) values
    ('direkt-poslije', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'm', 1, 1, 1000, 'pending_reconciliation', now()),
    ('direkt-prije', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'm', 1, 1, 5000, 'settled', now() - interval '2 hours');
  if public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001') <> after_spent + 1000 then
    raise exception 'FAIL naplata bez rezervacije: %', public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001');
  end if;
  raise notice 'ok: proracun broji stvarnu naplatu od kupnje Passa, ne otpustene procjene';
end $$;

-- 5b. Novi Pass istog projekta ne placa namirenje zahtjeva starog Passa, a zastarjela otvorena
--     procjena (proces srusen bez otpustanja) ne jede proracun zauvijek.
do $$
declare p1_before bigint; spent bigint;
begin
  p1_before := public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001');
  insert into public.katedra_request_reservations (request_id, user_id, estimated_charge, status, created_at, project_id, pass_entitlement_id)
    values ('zastarjela', '11111111-1111-4111-8111-111111111111', 50000, 'reserved', now() - interval '2 days',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'e0000000-0000-4000-8000-000000000001');
  if public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001') <> p1_before then
    raise exception 'FAIL zastarjela otvorena procjena trosi proracun: %',
      public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001');
  end if;
  delete from public.katedra_request_reservations where request_id = 'zastarjela';

  insert into public.entitlements (id, user_id, work_type, provider, product_id, academic_project_id, created_at, purchase_expires_at, status) values
    ('e0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'seminarski', 'stripe', 'katedra_pass_seminarski',
     'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now() - interval '1 minute', now() + interval '100 days', 'active');
  -- pog-2 je rezerviran na starom Passu e...01 i namiren tek nakon kupnje novog.
  insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, created_at)
    values ('pog-2', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'm', 1, 1, 70000, 'settled', now());
  spent := public.katedra_pass_spent('e0000000-0000-4000-8000-000000000002');
  if spent <> 1000 then
    -- 1000 je direkt-poslije iz koraka 5 (naplata bez rezervacije, nakon kupnje oba Passa).
    raise exception 'FAIL novi Pass placa zahtjev starog Passa: %', spent;
  end if;
  delete from public.katedra_billing_attempts where request_id = 'pog-2';
  delete from public.entitlements where id = 'e0000000-0000-4000-8000-000000000002';
  raise notice 'ok: naplata trosi samo svoj Pass, zastarjela procjena ne trosi';
end $$;

-- 5c. Vise aktivnih Passova istog projekta (odluka vlasnika 2026-12-12): neutroseni ostatak
--     starijeg Passa prelazi na noviji, potrosnja se mjeri nad cijelim skupom, rezervacija se
--     veze uz najstariji Pass s vlastitim ostatkom, a istekli Pass ispada iz skupa.
do $$
declare r jsonb; s1 bigint; est bigint;
begin
  update public.katedra_pass_budgets set budget_units = 200000 where work_type = 'seminarski';
  update public.katedra_pass_budgets set budget_units = 100000 where work_type = 'zavrsni';
  s1 := public.katedra_pass_spent('e0000000-0000-4000-8000-000000000001');
  insert into public.entitlements (id, user_id, work_type, provider, product_id, academic_project_id, created_at, purchase_expires_at, status) values
    ('e0000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'zavrsni', 'stripe', 'katedra_pass_zavrsni',
     'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now() - interval '1 minute', now() + interval '100 days', 'active');

  -- Sam novi Pass (100000) ni ostatak starog ne pokrivaju ovu procjenu; skup pokriva.
  est := (200000 - s1) + 100000 - 10000;
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'skup-1', est, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if est <= 100000 or r ->> 'status' <> 'reserved' or (r ->> 'budget')::bigint <> 300000
     or (r ->> 'passes')::integer <> 2 or (r ->> 'spent')::bigint <> s1 + est
     or (r ->> 'remaining')::bigint <> 10000 then
    raise exception 'FAIL ostatak starijeg Passa ne prelazi na noviji: s1=%, est=%, %', s1, est, r;
  end if;
  if (select pass_entitlement_id from public.katedra_request_reservations where request_id = 'skup-1')
     <> 'e0000000-0000-4000-8000-000000000001' then
    raise exception 'FAIL rezervacija nije vezana uz najstariji Pass s ostatkom';
  end if;
  perform pg_temp.ostari();

  -- Stari Pass je sad iscrpljen: iduca rezervacija ide na novi.
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'skup-2b', 5000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'reserved' or r ->> 'workType' <> 'zavrsni'
     or (select pass_entitlement_id from public.katedra_request_reservations where request_id = 'skup-2b')
        <> 'e0000000-0000-4000-8000-000000000005' then
    raise exception 'FAIL iscrpljen stari Pass i dalje prima rezervacije: %', r;
  end if;
  perform pg_temp.ostari();
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'skup-2', 20000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'budget' or (r ->> 'remaining')::bigint <> 5000 or (r ->> 'passes')::integer <> 2 then
    raise exception 'FAIL iscrpljen skup Passova: %', r;
  end if;

  -- Skup je zatvoren ako ijedan aktivni Pass nema proracun.
  delete from public.katedra_pass_budgets where work_type = 'zavrsni';
  begin
    r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'skup-x', 1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
    raise exception 'FAIL skup s Passom bez proracuna prolazi: %', r;
  exception when sqlstate 'P0001' then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  insert into public.katedra_pass_budgets (work_type, budget_units) values ('zavrsni', 100000);

  -- Istekli stariji Pass ispada iz skupa: ni proracun ni njegova potrosnja.
  update public.entitlements set purchase_expires_at = now() - interval '1 second'
    where id = 'e0000000-0000-4000-8000-000000000001';
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'skup-3', 20000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  -- 6000 = skup-2b (5000) + direkt-poslije iz koraka 5 (1000, naplata bez rezervacije).
  if r ->> 'status' <> 'reserved' or (r ->> 'budget')::bigint <> 100000 or (r ->> 'passes')::integer <> 1
     or (r ->> 'spent')::bigint <> 26000 then
    raise exception 'FAIL istekli stariji Pass ostaje u skupu: %', r;
  end if;
  perform pg_temp.ostari();

  update public.entitlements set purchase_expires_at = now() + interval '100 days'
    where id = 'e0000000-0000-4000-8000-000000000001';
  delete from public.katedra_request_reservations where request_id in ('skup-1', 'skup-2b', 'skup-3');
  delete from public.entitlements where id = 'e0000000-0000-4000-8000-000000000005';
  update public.katedra_pass_budgets set budget_units = 1000000 where work_type = 'seminarski';
  update public.katedra_pass_budgets set budget_units = 1500000 where work_type = 'zavrsni';
  raise notice 'ok: skup aktivnih Passova dijeli proracun, istekli Pass ispada';
end $$;

-- 6. Prava ogranicenja brzine ostaju: 2 otvorene rezervacije = concurrency, 8 u minuti = rate.
do $$
declare r jsonb; i integer;
begin
  perform public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'k-1', 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  perform public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'k-2', 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  r := public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'k-3', 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  if r ->> 'status' <> 'concurrency' then raise exception 'FAIL concurrency: %', r; end if;
  for i in 3..8 loop
    perform public.katedra_release_request('22222222-2222-4222-8222-222222222222', 'k-' || (i - 2));
    r := public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'k-' || i, 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
    if r ->> 'status' <> 'reserved' then raise exception 'FAIL rezervacija % u minuti: %', i, r; end if;
  end loop;
  perform public.katedra_release_request('22222222-2222-4222-8222-222222222222', 'k-7');
  perform public.katedra_release_request('22222222-2222-4222-8222-222222222222', 'k-8');
  r := public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'k-9', 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  if r ->> 'status' <> 'rate' then raise exception 'FAIL rate nakon 8 u minuti: %', r; end if;
  raise notice 'ok: concurrency i rate ostaju zastita od zloupotrebe po minuti';
end $$;

-- 7. Ponavljanje istog request_id: idempotentno; drugi projekt odbijen; stari zapis bez projekta smije.
do $$
declare r jsonb;
begin
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'pog-2', 77000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'reserved' or (select count(*) from public.katedra_request_reservations where request_id = 'pog-2') <> 1 then
    raise exception 'FAIL ponavljanje istog zahtjeva: %', r;
  end if;
  r := public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'stari-1', 90000, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if r ->> 'status' <> 'reserved' then raise exception 'FAIL ponavljanje starog zapisa kroz v3: %', r; end if;
  raise notice 'ok: ponavljanje je idempotentno';
end $$;
select pg_temp.expect_error($q$select public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'pog-2', 1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2')$q$,
  '23505', 'isti zahtjev na drugom projektu');
select pg_temp.expect_error($q$select public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'pog-2', 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1')$q$,
  '42501', 'tudi request_id');

-- 8. Tudi projekt i neispravan ulaz.
select pg_temp.expect_error($q$select public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'tudi-1', 1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')$q$,
  '42501', 'tudi projekt');
select pg_temp.expect_error($q$select public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'x', 1, null::uuid)$q$,
  '22023', 'projekt obavezan u v3');
select pg_temp.expect_error($q$select public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'x', -1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')$q$,
  '22023', 'negativna procjena');

-- 8b. Brisanje vlastitog projekta ne brise povijest zastite od zloupotrebe: rezervacije ostaju
--     (project_id postaje null) i minutno ogranicenje i dalje grize na novom projektu.
do $$
declare r jsonb; n_before integer; n_after integer;
begin
  select count(*) into n_before from public.katedra_request_reservations
    where user_id = '22222222-2222-4222-8222-222222222222';
  delete from public.academic_projects where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  select count(*) into n_after from public.katedra_request_reservations
    where user_id = '22222222-2222-4222-8222-222222222222';
  insert into public.academic_projects (id, user_id) values
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222');
  r := public.katedra_reserve_request('22222222-2222-4222-8222-222222222222', 'k-10', 1, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2');
  if n_after <> n_before or n_before = 0 or r ->> 'status' <> 'rate' then
    raise exception 'FAIL brisanje projekta resetira zastitu od zloupotrebe: % -> %, %', n_before, n_after, r;
  end if;
  raise notice 'ok: brisanje projekta ne resetira concurrency, rate ni dnevni strop';
end $$;

-- 9. Istekli i refundirani Pass ne daju proracun: projekt pada na dnevni strop.
do $$
declare r jsonb;
begin
  r := public.katedra_reserve_request('33333333-3333-4333-8333-333333333333', 'ist-1', 1000, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1');
  if r ->> 'scope' <> 'daily' then raise exception 'FAIL istekli ili refundirani Pass daje proracun: %', r; end if;
  raise notice 'ok: istekli i refundirani Pass ne daju proracun';
end $$;

-- 10. Pass bez retka proracuna: zatvoreno (greska), nikad neograniceno.
delete from public.katedra_pass_budgets where work_type = 'diplomski';
select pg_temp.expect_error($q$select public.katedra_reserve_request('44444444-4444-4444-8444-444444444444', 'dipl-1', 1, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1')$q$,
  'P0001', 'Pass bez proracuna');
do $$
declare r jsonb;
begin
  insert into public.katedra_pass_budgets (work_type, budget_units) values ('diplomski', 2000000)
    on conflict (work_type) do update set budget_units = excluded.budget_units;
  r := public.katedra_reserve_request('44444444-4444-4444-8444-444444444444', 'dipl-2', 1, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1');
  if r ->> 'status' <> 'reserved' or r ->> 'workType' <> 'diplomski' then
    raise exception 'FAIL naslijedeni Pass bez product_id: %', r;
  end if;
  raise notice 'ok: Pass s product_id null i work_type diplomski dobiva proracun';
end $$;

-- 11. Bez service_role: odbijeno.
select set_config('request.jwt.claim.role', 'authenticated', true);
select pg_temp.expect_error($q$select public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'z-1', 1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')$q$,
  '42501', 'bez service_role');

-- 12. Prava: samo service_role izvrsava RPC-ove i cita proracune.
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.katedra_reserve_request(uuid, text, bigint, uuid)',
    'public.katedra_reserve_request(uuid, text, bigint)',
    'public.katedra_daily_charge(uuid)',
    'public.katedra_pass_spent(uuid)'
  ] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute') then
      raise exception 'FAIL anon ili authenticated ima execute nad %', fn;
    end if;
    if not has_function_privilege('service_role', fn, 'execute') then
      raise exception 'FAIL service_role nema execute nad %', fn;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.katedra_pass_budgets', 'select')
     or has_table_privilege('authenticated', 'public.katedra_pass_budgets', 'select') then
    raise exception 'FAIL klijent cita proracune';
  end if;
  raise notice 'ok: prava samo za service_role';
end $$;

rollback;
\echo 'katedra-pass-budget-smoke: sve tvrdnje prosle'
