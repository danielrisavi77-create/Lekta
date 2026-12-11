-- Katedra: zastita zapisa potvrde mentorova dopustenja za AI generiranje teksta (gen->'aiAck').
--
-- Problem: 0035/0038 dopustaju prijavljenom korisniku UPDATE vlastitog retka
-- public.katedra_projects, pa student kroz PostgREST moze izravno upisati gen->'aiAck' s
-- krivotvorenim vremenom (`at`), verzijom izjave ili factId, mimo Katedrine rute
-- /api/projects/ai-ack. Sama potvrda je izjava studenta; stiti se cjelovitost ZAPISA:
-- vrijeme je posluziteljsko, verzija izjave fiksna, factId vezan i formatno provjeren.
--
-- Rjesenje:
--   1. RPC katedra_set_ai_ack (security definer) jedini upisuje aiAck za korisnicku sesiju.
--      Jedan UPDATE nad zakljucanim retkom (bez read-modify-write utrke), vrijeme iz now().
--   2. BEFORE INSERT/UPDATE okidac odbija svaku promjenu aiAck koja ne dolazi iz RPC-a
--      (transakcijski GUC katedra.ai_ack_writer = 'rpc') ni od service_role.
--      Nepromijenjen aiAck prolazi: Katedrin PUT /api/state upserta cijeli gen i vraca
--      pohranjeni aiAck nepromijenjen. Upsert (INSERT ... ON CONFLICT DO UPDATE) najprije
--      okida BEFORE INSERT, pa se za INSERT usporeduje s postojecim retkom istog
--      (user_id, guest_project_id), to jest kljucem sukoba koji upsert koristi.
--   DELETE nije pogoden (brisanje racuna, academic_account_deletion_finalize, brise retke).
--
-- Idempotentno: create or replace, drop trigger if exists.

create or replace function public.katedra_set_ai_ack(
  p_project_id text,
  p_fact_id text,
  p_capabilities text[],
  p_statement_version text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  v_caps text[];
  v_ack jsonb;
  v_row_id uuid;
  v_stored jsonb;
begin
  if uid is null or not public.academic_suite_is_permanent_user() then
    raise exception 'KATEDRA_AI_ACK_AUTH: potvrda je dostupna samo prijavljenom trajnom racunu'
      using errcode = '42501';
  end if;
  if p_statement_version is distinct from 'mentor-ai-v1' then
    raise exception 'KATEDRA_AI_ACK_INVALID: nepoznata verzija izjave' using errcode = '22023';
  end if;
  if p_fact_id is null or p_fact_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$' then
    raise exception 'KATEDRA_AI_ACK_INVALID: neispravan factId' using errcode = '22023';
  end if;
  if p_project_id is null or length(p_project_id) not between 1 and 200 then
    raise exception 'KATEDRA_AI_ACK_INVALID: neispravan projekt' using errcode = '22023';
  end if;
  if p_capabilities is null or cardinality(p_capabilities) not between 1 and 3
     or array_position(p_capabilities, null) is not null
     or not (p_capabilities <@ array['generate_large_sections', 'generate_submission_text',
       'paraphrase_for_submission']::text[]) then
    raise exception 'KATEDRA_AI_ACK_INVALID: neispravne mogucnosti' using errcode = '22023';
  end if;
  select array_agg(distinct c order by c) into v_caps from unnest(p_capabilities) c;

  v_ack := jsonb_build_object(
    'factId', p_fact_id,
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'statementVersion', p_statement_version);

  -- Redak vlasnika: najprije po project_id, zatim po guest_project_id (kao Katedrin chat).
  select k.id into v_row_id
    from public.katedra_projects k
    where k.user_id = uid and (k.project_id = p_project_id or k.guest_project_id = p_project_id)
    order by (k.project_id = p_project_id) desc, k.updated_at desc
    limit 1
    for update;
  if v_row_id is null then
    raise exception 'KATEDRA_AI_ACK_NOT_FOUND: projekt nije pronaden za ovaj racun'
      using errcode = 'P0002';
  end if;

  perform set_config('katedra.ai_ack_writer', 'rpc', true);
  -- Jedan UPDATE: izraz se racuna nad zakljucanom zadnjom verzijom retka, pa istodobni upis
  -- druge mogucnosti ne moze biti izgubljen.
  update public.katedra_projects k set
    gen = jsonb_set(
      coalesce(k.gen, '{}'::jsonb),
      '{aiAck}',
      coalesce(case when jsonb_typeof(k.gen -> 'aiAck') = 'object' then k.gen -> 'aiAck' end, '{}'::jsonb)
        || (select jsonb_object_agg(c, v_ack) from unnest(v_caps) c),
      true),
    updated_at = now()
  where k.id = v_row_id and k.user_id = uid
  returning k.gen -> 'aiAck' into v_stored;
  perform set_config('katedra.ai_ack_writer', '', true);

  return jsonb_build_object(
    'status', 'saved',
    'aiAck', (select jsonb_object_agg(c, v_stored -> c) from unnest(v_caps) c));
end $$;

revoke all on function public.katedra_set_ai_ack(text, text, text[], text) from public, anon;
grant execute on function public.katedra_set_ai_ack(text, text, text[], text) to authenticated;

-- Okidac je security invoker namjerno: current_user je uloga pozivatelja (authenticated,
-- service_role), a pod RLS-om INSERT grana vidi samo vlastiti postojeci redak.
create or replace function public.katedra_projects_ai_ack_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_old jsonb;
begin
  if tg_op = 'UPDATE' then
    v_old := old.gen -> 'aiAck';
  else
    select k.gen -> 'aiAck' into v_old
      from public.katedra_projects k
      where k.user_id = new.user_id and k.guest_project_id = new.guest_project_id;
  end if;
  if (new.gen -> 'aiAck') is not distinct from v_old then
    return new;
  end if;
  if current_setting('katedra.ai_ack_writer', true) is not distinct from 'rpc'
     or current_user = 'service_role' then
    return new;
  end if;
  raise exception 'KATEDRA_AI_ACK_RPC_ONLY: potvrda mentorova dopustenja upisuje se samo kroz katedra_set_ai_ack'
    using errcode = '42501';
end $$;

revoke all on function public.katedra_projects_ai_ack_guard() from public, anon, authenticated;

drop trigger if exists katedra_projects_ai_ack_guard on public.katedra_projects;
create trigger katedra_projects_ai_ack_guard
before insert or update on public.katedra_projects
for each row execute function public.katedra_projects_ai_ack_guard();
