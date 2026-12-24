-- Katedra: naplata koja ceka poravnanje dobiva konacan iznos.
--
-- Zateceno (0068, 0083): kad provider ne javi potrosnju, katedra_mark_pending zapise PUNU procjenu (npr.
-- 77000) i ona trajno trosi proracun; kasniji katedra_consume sa stvarnih 10 jedinica nista ne ispravlja.
-- Uz to naplata pada ako student obrise projekt dok odgovor jos tece, pa je zahtjev besplatan.
--
-- 1. katedra_consume: stvarna potrosnja zamjenjuje procjenu, i kad stigne nakon zatvaranja (0219).
--    Jednom dokazana potrosnja se ne mijenja; ponovljen poziv nikad ne tereti dvaput.
-- 2. katedra_consume i katedra_mark_pending: vlasnistvo dokazuje i rezervacija istog korisnika i projekta,
--    pa brisanje projekta usred odgovora ne ponistava naplatu.
-- 3. record_katedra_billing_usage, reconcile_katedra_billing, list_reconcilable_katedra_billing (0109 i 0110
--    iz PR-a #57; produkcija ih vec ima): isti ugovor, uz pravila 1 i 2. Obrisan projekt vise ne ostavlja
--    naplatu vjecno otvorenom, a potrosnja dokazana nakon zatvaranja na procjenu tereti samo razliku.
-- 4. pg_cron svaki sat zatvara stare nepotvrdene naplate (0219, katedra_close_stale_pending); bez njega ih
--    zatvara sljedeca rezervacija istog korisnika.

create or replace function public.katedra_billing_owner_ok(p_user uuid, p_project_id uuid, p_request_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null
  ) or (
    -- Projekt je nestao nakon rezervacije. Postojeci projekt drugog korisnika ovime se ne otvara.
    exists (
      select 1 from public.katedra_request_reservations r
      where r.request_id = p_request_id and r.user_id = p_user
        and (r.project_id = p_project_id or r.project_id is null)
    )
    and not exists (
      select 1 from public.academic_projects p where p.id = p_project_id and p.user_id <> p_user
    )
  )
$$;
alter function public.katedra_billing_owner_ok(uuid, uuid, text) owner to postgres;
revoke all on function public.katedra_billing_owner_ok(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.katedra_consume(
  p_user       uuid,
  p_project_id uuid,
  p_request_id text,
  p_charged    bigint,
  p_model      text,
  p_in         integer,
  p_out        integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.katedra_billing_attempts%rowtype;
  v_balance bigint;
  v_paid bigint := 0;
  v_delta bigint;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may settle AI billing' using errcode = '42501';
  end if;
  if p_user is null or p_project_id is null or nullif(btrim(p_request_id), '') is null
     or length(p_request_id) > 100 or p_charged is null or p_charged < 0
     or p_in is null or p_in < 0 or p_out is null or p_out < 0 then
    raise exception 'Invalid AI billing settlement' using errcode = '22023';
  end if;
  if not public.katedra_billing_owner_ok(p_user, p_project_id, p_request_id) then
    raise exception 'Project is missing or is not owned by the billing user' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_request_id));
  select * into existing
  from public.katedra_billing_attempts a
  where a.request_id = p_request_id
  for update;

  if existing.request_id is not null then
    if existing.user_id <> p_user or existing.project_id <> p_project_id then
      raise exception 'Billing request is bound to another project' using errcode = '23505';
    end if;
    if existing.status = 'settled' and existing.settlement_basis is distinct from 'unproven' then
      return jsonb_build_object('status', 'already_settled');
    end if;
    if existing.status not in ('settled', 'pending_reconciliation') then
      return jsonb_build_object('status', existing.status);
    end if;
    if existing.input_tokens > 0 or existing.output_tokens > 0 then
      -- Potrosnja je vec dokazana, a novcanik nije imao dovoljno: vrijedi prvi zapis, ne novi iznos.
      p_charged := existing.charged; p_in := existing.input_tokens; p_out := existing.output_tokens;
      p_model := existing.model;
    elsif p_in = 0 and p_out = 0 then
      return jsonb_build_object('status', case when existing.status = 'settled' then 'already_settled' else existing.status end);
    end if;
    -- Zatvoreno po pravilu za nedokazanu potrosnju: tereti se samo razlika prema STVARNO skinutom iznosu.
    if existing.status = 'settled' then v_paid := coalesce(existing.wallet_charged, existing.charged); end if;
  end if;

  insert into public.katedra_wallets (user_id, balance) values (p_user, 0) on conflict (user_id) do nothing;
  select w.balance into v_balance from public.katedra_wallets w where w.user_id = p_user for update;

  if v_balance < p_charged - v_paid and existing.status is distinct from 'settled' then
    insert into public.katedra_billing_attempts (
      request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, settlement_basis
    ) values (
      p_request_id, p_user, p_project_id, p_model, p_in, p_out, p_charged, 'pending_reconciliation', 'usage'
    )
    on conflict (request_id) do update
      set model = excluded.model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
          estimated_charge = coalesce(katedra_billing_attempts.estimated_charge, katedra_billing_attempts.charged),
          charged = excluded.charged, settlement_basis = 'usage', updated_at = now();
    return jsonb_build_object('status', 'pending_reconciliation');
  end if;

  -- Negativna razlika je povrat; pozitivna uzima najvise ono cega ima.
  v_delta := least(p_charged - v_paid, greatest(v_balance, 0));
  update public.katedra_wallets w
  set balance = w.balance - v_delta, updated_at = now()
  where w.user_id = p_user
  returning w.balance into v_balance;
  insert into public.katedra_usage (user_id, model, input_tokens, output_tokens, charged)
  values (p_user, p_model, p_in, p_out, p_charged);
  insert into public.katedra_billing_attempts (
    request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, settled_at, settlement_basis, wallet_charged
  ) values (
    p_request_id, p_user, p_project_id, p_model, p_in, p_out, p_charged, 'settled', now(), 'usage', v_paid + v_delta
  )
  on conflict (request_id) do update
    set model = excluded.model, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
        estimated_charge = coalesce(katedra_billing_attempts.estimated_charge, katedra_billing_attempts.charged),
        charged = excluded.charged, status = 'settled', settled_at = now(), updated_at = now(), settlement_basis = 'usage',
        wallet_charged = excluded.wallet_charged;
  return jsonb_build_object('status', 'settled', 'balance', v_balance);
end $$;
alter function public.katedra_consume(uuid, uuid, text, bigint, text, integer, integer) owner to postgres;
revoke all on function public.katedra_consume(uuid, uuid, text, bigint, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.katedra_consume(uuid, uuid, text, bigint, text, integer, integer) to service_role;

create or replace function public.katedra_mark_pending(
  p_user uuid,
  p_project_id uuid,
  p_request_id text,
  p_estimated_charge bigint,
  p_model text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.katedra_billing_attempts%rowtype;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may mark AI billing pending' using errcode = '42501';
  end if;
  if p_user is null or p_project_id is null or nullif(btrim(p_request_id), '') is null
     or length(p_request_id) > 100 or p_estimated_charge is null or p_estimated_charge < 0
     or nullif(btrim(p_model), '') is null or length(p_model) > 100 then
    raise exception 'Invalid pending AI billing marker' using errcode = '22023';
  end if;
  if not public.katedra_billing_owner_ok(p_user, p_project_id, p_request_id) then
    raise exception 'Project is missing or is not owned by the billing user' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_request_id));
  select * into existing
  from public.katedra_billing_attempts a
  where a.request_id = p_request_id
  for update;
  if existing.request_id is not null then
    if existing.user_id <> p_user or existing.project_id <> p_project_id then
      raise exception 'Billing request is bound to another project' using errcode = '23505';
    end if;
    return jsonb_build_object('status', existing.status);
  end if;

  insert into public.katedra_billing_attempts (
    request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, estimated_charge
  ) values (
    p_request_id, p_user, p_project_id, p_model, 0, 0, p_estimated_charge, 'pending_reconciliation', p_estimated_charge
  );
  update public.katedra_request_reservations r
  set status = 'released', released_at = coalesce(r.released_at, now())
  where r.request_id = p_request_id and r.user_id = p_user and r.status = 'reserved';
  return jsonb_build_object('status', 'pending_reconciliation');
end $$;
alter function public.katedra_mark_pending(uuid, uuid, text, bigint, text) owner to postgres;
revoke all on function public.katedra_mark_pending(uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.katedra_mark_pending(uuid, uuid, text, bigint, text) to service_role;

-- Zapis dokazane potrosnje kad je ishod naplate nejasan. Tereti reconcile_katedra_billing, a ne ovaj poziv;
-- iznimka je naplata vec zatvorena na procjenu, koju ispravlja katedra_consume (samo razlika).
create or replace function public.record_katedra_billing_usage(
  p_user uuid, p_project_id uuid, p_request_id text, p_charged bigint, p_model text, p_in integer, p_out integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item public.katedra_billing_attempts%rowtype;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may record AI usage' using errcode = '42501';
  end if;
  if p_user is null or p_project_id is null or nullif(btrim(p_request_id), '') is null or length(p_request_id) > 100
     or nullif(btrim(p_model), '') is null or length(p_model) > 100
     or p_charged is null or p_charged <= 0 or p_in is null or p_out is null or p_in < 0 or p_out < 0
     or (p_in = 0 and p_out = 0) then
    raise exception 'Actual usage is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_request_id));
  select * into item from public.katedra_billing_attempts a where a.request_id = p_request_id for update;
  if item.request_id is not null then
    if item.user_id <> p_user or item.project_id <> p_project_id or item.model <> p_model then
      raise exception 'Billing identity conflict' using errcode = '23505';
    end if;
    if item.status = 'settled' and item.settlement_basis = 'unproven' then
      perform public.katedra_consume(p_user, p_project_id, p_request_id, p_charged, p_model, p_in, p_out);
      return jsonb_build_object('status', 'already_settled');
    end if;
    if item.input_tokens > 0 or item.output_tokens > 0 or item.status = 'settled' then
      if item.input_tokens <> p_in or item.output_tokens <> p_out or item.charged <> p_charged then
        raise exception 'Billing evidence conflict' using errcode = '23505';
      end if;
      return jsonb_build_object('status', case when item.status = 'settled' then 'already_settled' else item.status end);
    end if;
    if item.status <> 'pending_reconciliation' then
      return jsonb_build_object('status', item.status);
    end if;
  end if;
  if not public.katedra_billing_owner_ok(p_user, p_project_id, p_request_id) then
    raise exception 'Billing project unavailable' using errcode = '42501';
  end if;
  insert into public.katedra_billing_attempts (
    request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, settlement_basis
  ) values (
    p_request_id, p_user, p_project_id, p_model, p_in, p_out, p_charged, 'pending_reconciliation', 'usage'
  )
  on conflict (request_id) do update
    set input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
        estimated_charge = coalesce(katedra_billing_attempts.estimated_charge, katedra_billing_attempts.charged),
        charged = excluded.charged, settlement_basis = 'usage', updated_at = now();
  return jsonb_build_object('status', 'pending_reconciliation');
end $$;

-- Naplata zapisane potrosnje. Procjena bez dokaza (nula tokena) ovdje se nikad ne tereti.
create or replace function public.reconcile_katedra_billing(p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item public.katedra_billing_attempts%rowtype;
  available bigint;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may reconcile AI billing' using errcode = '42501';
  end if;
  if nullif(btrim(p_request_id), '') is null or length(p_request_id) > 100 then
    raise exception 'Invalid billing identity' using errcode = '22023';
  end if;
  -- Isti red brava i isti kljuc kao katedra_consume, i kod istodobnih ponavljanja.
  perform pg_advisory_xact_lock(hashtext(p_request_id));
  select * into item from public.katedra_billing_attempts a where a.request_id = p_request_id for update;
  if item.request_id is null then
    return jsonb_build_object('status', 'missing');
  end if;
  if item.status = 'settled' then
    return jsonb_build_object('status', 'already_settled');
  end if;
  if item.status <> 'pending_reconciliation' then
    return jsonb_build_object('status', item.status);
  end if;
  if (item.input_tokens = 0 and item.output_tokens = 0) or item.charged <= 0 then
    return jsonb_build_object('status', 'pending_reconciliation', 'reason', 'usage_evidence_required');
  end if;
  if not public.katedra_billing_owner_ok(item.user_id, item.project_id, item.request_id) then
    return jsonb_build_object('status', 'pending_reconciliation', 'reason', 'project_unavailable');
  end if;
  select w.balance into available from public.katedra_wallets w where w.user_id = item.user_id for update;
  if available is null or available < item.charged then
    return jsonb_build_object('status', 'pending_reconciliation', 'reason', 'insufficient_balance');
  end if;
  update public.katedra_wallets w set balance = w.balance - item.charged, updated_at = now()
  where w.user_id = item.user_id;
  insert into public.katedra_usage (user_id, model, input_tokens, output_tokens, charged)
  values (item.user_id, item.model, item.input_tokens, item.output_tokens, item.charged);
  update public.katedra_billing_attempts a
  set status = 'settled', settlement_basis = 'usage', wallet_charged = a.charged, settled_at = now(), updated_at = now()
  where a.request_id = p_request_id;
  return jsonb_build_object('status', 'settled');
end $$;

create or replace function public.list_reconcilable_katedra_billing()
returns setof public.katedra_billing_attempts
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may list AI billing work' using errcode = '42501';
  end if;
  return query
  select a.* from public.katedra_billing_attempts a
  join public.katedra_wallets w on w.user_id = a.user_id and w.balance >= a.charged
  where a.status = 'pending_reconciliation' and (a.input_tokens > 0 or a.output_tokens > 0) and a.charged > 0
    and public.katedra_billing_owner_ok(a.user_id, a.project_id, a.request_id)
  order by a.created_at, a.request_id
  limit 25;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'record_katedra_billing_usage(uuid, uuid, text, bigint, text, integer, integer)',
    'reconcile_katedra_billing(text)',
    'list_reconcilable_katedra_billing()'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Cisti SQL bez tajne, pa se zakazuje ovdje. Bez pg_crona pravilo i dalje vrijedi pri sljedecoj
-- rezervaciji, zato izostanak ne rusi migraciju.
do $$
declare
  v_name constant text := 'katedra-close-stale-pending';
  v_schedule constant text := '40 * * * *';
  v_command constant text := 'select public.katedra_close_stale_pending();';
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null or to_regclass('cron.job') is null then
    raise notice 'katedra-close-stale-pending nije zakazan: pg_cron nije dostupan';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = v_name and schedule = v_schedule and command = v_command) then
    perform cron.schedule(v_name, v_schedule, v_command);
  end if;
end $$;

notify pgrst, 'reload schema';
