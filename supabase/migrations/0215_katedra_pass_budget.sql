-- Katedra: AI potrosnja ogranicena po placenom Passu (paketu projekta), ne po danu.
--
-- Problem (odluka vlasnika 2026-12-12): 0079 katedra_reserve_request odbija svaki zahtjev kad je
-- dnevna potrosnja korisnika plus procjena iznad 100000 jedinica i vraca 'rate'. Jedno dugo
-- poglavlje rezervira oko 77000, pa drugo poglavlje istog dana pada, student vidi "pricekaj
-- minutu" i autopilot ne moze napisati cijeli rad nakon jedne uplate.
--
-- Rjesenje (ugovor v3, Katedra ga ukljucuje s KATEDRA_BILLING_RPC_CONTRACT=v3):
--   1. public.katedra_pass_budgets: proracun u internim jedinicama (ulaz + 5 x izlaz) po vrsti
--      Passa. Jedno mjesto koje vlasnik mijenja (update ... set budget_units). Vrijednost se cita
--      pri svakoj rezervaciji, pa promjena vrijedi odmah i za vec kupljene Passove.
--   2. katedra_request_reservations dobiva project_id i pass_entitlement_id: rezervacija pamti
--      Pass na ciji je proracun pala.
--   3. Novo preopterecenje katedra_reserve_request(p_user, p_request_id, p_estimated_charge,
--      p_project_id). Zastita od zloupotrebe ostaje po korisniku i po minuti (concurrency, rate).
--      Projekt s aktivnim Katedra Passom trosi proracun tog Passa: zbroj stvarne naplate i
--      otvorenih procjena svih rezervacija vezanih uz taj Pass, plus naplate tog projekta od
--      kupnje Passa koje nemaju rezervaciju. Iscrpljen proracun vraca 'budget', nikad 'rate'.
--      Projekt bez Passa (starter) zadrzava dnevni sigurnosni strop i vraca 'daily_ceiling'.
--   4. Stari katedra_reserve_request(uuid, text, bigint) ostaje s istim povratom ('rate' za dnevni
--      strop), ali u dnevni zbroj vise ne broji rezervacije vezane uz Pass. Dok Katedra ne prijede
--      na v3, takvih redaka nema, pa je ponasanje starog poziva nepromijenjeno.
--
-- Idempotentno: create table/index if not exists, add column if not exists, seed on conflict do
-- nothing (vlasnikova izmjena proracuna prezivi ponovni push), create or replace.

create table if not exists public.katedra_pass_budgets (
  work_type    text primary key check (work_type in ('seminarski', 'zavrsni', 'diplomski')),
  budget_units bigint not null check (budget_units > 0),
  updated_at   timestamptz not null default now()
);

-- Procjena: docs/product/MODELI_I_TROSAK.md u Katedri (naslijedena naplata cijelog rada 209400,
-- 302900 i 386776 jedinica uz 1,6 tokena po rijeci). Uz izmjerenih 2,2 tokena po rijeci to je oko
-- 254000, 373000 i 479000. Proracun je oko cetiri cijela rada (revizije, ponovna generiranja,
-- otvorene procjene do 2 x 82000 na kraju), a najvise oko 4, 6 i 8 USD stvarnog troska.
insert into public.katedra_pass_budgets (work_type, budget_units) values
  ('seminarski', 1000000),
  ('zavrsni', 1500000),
  ('diplomski', 2000000)
on conflict (work_type) do nothing;

alter table public.katedra_pass_budgets enable row level security;
revoke all on table public.katedra_pass_budgets from public, anon, authenticated;
grant all privileges on table public.katedra_pass_budgets to service_role;

-- on delete set null, NE cascade: korisnik smije obrisati vlastiti projekt (0035, 0038), a
-- rezervacije su povijest zastite od zloupotrebe (concurrency, rate, dnevni strop). Kaskada bi
-- brisanjem i ponovnim stvaranjem projekta resetirala ta ogranicenja. Brisanje racuna (0212)
-- ih i dalje brise izravno po user_id.
alter table public.katedra_request_reservations
  add column if not exists project_id uuid references public.academic_projects(id) on delete set null;
alter table public.katedra_request_reservations
  add column if not exists pass_entitlement_id uuid references public.entitlements(id) on delete set null;

create index if not exists katedra_request_reservations_pass_idx
  on public.katedra_request_reservations (pass_entitlement_id)
  where pass_entitlement_id is not null;

-- 4. Stari ugovor: isti potpis, isti povrat; dnevni zbroj bez rezervacija vezanih uz Pass.
create or replace function public.katedra_reserve_request(
  p_user uuid,
  p_request_id text,
  p_estimated_charge bigint default 0
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing public.katedra_request_reservations;
  active_count integer;
  window_count integer;
  daily_charge bigint;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Only service role may reserve AI requests' using errcode = '42501';
  end if;
  if p_user is null or nullif(trim(p_request_id), '') is null
     or length(p_request_id) > 100 or p_estimated_charge < 0 then
    raise exception 'Invalid AI request reservation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user::text));
  select * into existing
  from public.katedra_request_reservations r
  where r.request_id = p_request_id
  for update;

  if existing.request_id is not null then
    if existing.user_id <> p_user then
      raise exception 'AI request belongs to another user' using errcode = '42501';
    end if;
    return jsonb_build_object('status', existing.status);
  end if;

  select count(*)::integer into active_count
  from public.katedra_request_reservations r
  where r.user_id = p_user
    and r.status = 'reserved'
    and r.created_at >= now() - interval '1 minute';
  if active_count >= 2 then
    return jsonb_build_object('status', 'concurrency');
  end if;

  select count(*)::integer into window_count
  from public.katedra_request_reservations r
  where r.user_id = p_user
    and r.created_at >= now() - interval '1 minute';
  if window_count >= 8 then
    return jsonb_build_object('status', 'rate');
  end if;

  select public.katedra_daily_charge(p_user) into daily_charge;
  if daily_charge + p_estimated_charge > 100000 then
    return jsonb_build_object('status', 'rate');
  end if;

  insert into public.katedra_request_reservations (
    request_id, user_id, estimated_charge, status
  ) values (
    p_request_id, p_user, p_estimated_charge, 'reserved'
  );

  return jsonb_build_object('status', 'reserved');
end $$;

-- Dnevni zbroj iz 0079, bez rezervacija koje trose proracun Passa. Stvarna naplata ili naplata u
-- rekoncilijaciji zamjenjuje procjenu; otpustena rezervacija bez naplate ne kosta nista. Druga
-- grana broji izravne ili naslijedene naplate bez retka rezervacije.
create or replace function public.katedra_daily_charge(p_user uuid)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(cost), 0)::bigint
  from (
    select case
      when b.status in ('settled', 'pending_reconciliation') then b.charged
      when r.status = 'reserved' then r.estimated_charge
      else 0
    end::bigint as cost
    from public.katedra_request_reservations r
    left join public.katedra_billing_attempts b
      on b.request_id = r.request_id and b.user_id = r.user_id
    where r.user_id = p_user
      and r.pass_entitlement_id is null
      and r.created_at >= now() - interval '24 hours'

    union all

    select b.charged::bigint as cost
    from public.katedra_billing_attempts b
    where b.user_id = p_user
      and b.created_at >= now() - interval '24 hours'
      and b.status in ('settled', 'pending_reconciliation')
      and not exists (
        select 1
        from public.katedra_request_reservations r
        where r.request_id = b.request_id and r.user_id = b.user_id
      )
  ) costs
$$;

-- Potrosnja jednog Passa: rezervacije vezane uz Pass (stvarna naplata ili otvorena procjena) i
-- naplate projekta od kupnje Passa koje nisu vezane ni uz jedan Pass. Naplata rezervacije drugog
-- Passa (npr. zahtjev starog Passa namiren nakon kupnje novog) trosi samo svoj Pass, ne oba.
-- Otvorena procjena vrijedi 24 sata, kao u dnevnom zbroju: rezervacija koju je srusen proces
-- ostavio bez naplate i bez otpustanja ne smije zauvijek jesti placeni proracun. Kasnija stvarna
-- naplata (katedra_consume, katedra_mark_pending) i dalje se broji preko retka naplate.
create or replace function public.katedra_pass_spent(p_pass_entitlement_id uuid)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with pass as (
    select e.id, e.user_id, e.academic_project_id, e.created_at
    from public.entitlements e
    where e.id = p_pass_entitlement_id
  )
  select coalesce(sum(cost), 0)::bigint
  from (
    select case
      when b.status in ('settled', 'pending_reconciliation') then b.charged
      when r.status = 'reserved' and r.created_at >= now() - interval '24 hours'
        then r.estimated_charge
      else 0
    end::bigint as cost
    from pass
    join public.katedra_request_reservations r
      on r.pass_entitlement_id = pass.id and r.user_id = pass.user_id
    left join public.katedra_billing_attempts b
      on b.request_id = r.request_id and b.user_id = r.user_id

    union all

    select b.charged::bigint as cost
    from pass
    join public.katedra_billing_attempts b
      on b.project_id = pass.academic_project_id and b.user_id = pass.user_id
    where b.created_at >= pass.created_at
      and b.status in ('settled', 'pending_reconciliation')
      and not exists (
        select 1
        from public.katedra_request_reservations r
        where r.request_id = b.request_id and r.pass_entitlement_id is not null
      )
  ) costs
$$;

-- 3. Ugovor v3: proracun po Passu, zastita od zloupotrebe po minuti.
-- p_project_id NAMJERNO nema default: PostgREST bira preopterecenje po imenima argumenata, pa
-- poziv s tri imena (p_user, p_request_id, p_estimated_charge) pogada samo stari potpis. Default
-- na p_project_id ucinio bi taj poziv dvoznacnim (PGRST203, u SQL-u 42725) i srusio Katedru v2.
create or replace function public.katedra_reserve_request(
  p_user uuid,
  p_request_id text,
  p_estimated_charge bigint,
  p_project_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing public.katedra_request_reservations;
  active_count integer;
  window_count integer;
  pass_id uuid;
  pass_work_type text;
  pass_budget bigint;
  spent bigint;
  daily_charge bigint;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Only service role may reserve AI requests' using errcode = '42501';
  end if;
  if p_user is null or p_project_id is null or nullif(trim(p_request_id), '') is null
     or length(p_request_id) > 100 or p_estimated_charge is null or p_estimated_charge < 0 then
    raise exception 'Invalid AI request reservation' using errcode = '22023';
  end if;

  -- Isti kljuc kao stari ugovor: stari i novi poziv istog korisnika ne mogu se preklopiti.
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  select * into existing
  from public.katedra_request_reservations r
  where r.request_id = p_request_id
  for update;

  if existing.request_id is not null then
    if existing.user_id <> p_user then
      raise exception 'AI request belongs to another user' using errcode = '42501';
    end if;
    -- Rezervacija starog ugovora (bez projekta) smije se ponoviti kroz v3 (retry agenta preko
    -- prelaska); rezervacija drugog projekta ne smije.
    if existing.project_id is not null and existing.project_id <> p_project_id then
      raise exception 'AI request is bound to another project' using errcode = '23505';
    end if;
    return jsonb_build_object('status', existing.status);
  end if;

  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the billing user' using errcode = '42501';
  end if;

  -- Zastita od zloupotrebe (prava ogranicenja brzine): po korisniku, po minuti.
  select count(*)::integer into active_count
  from public.katedra_request_reservations r
  where r.user_id = p_user
    and r.status = 'reserved'
    and r.created_at >= now() - interval '1 minute';
  if active_count >= 2 then
    return jsonb_build_object('status', 'concurrency');
  end if;

  select count(*)::integer into window_count
  from public.katedra_request_reservations r
  where r.user_id = p_user
    and r.created_at >= now() - interval '1 minute';
  if window_count >= 8 then
    return jsonb_build_object('status', 'rate');
  end if;

  -- Aktivni Katedra Pass ovog projekta (isti filtar kao Katedrin lookupActiveProjectPass).
  select e.id, e.work_type into pass_id, pass_work_type
  from public.entitlements e
  where e.user_id = p_user
    and e.academic_project_id = p_project_id
    and e.provider = 'stripe'
    and e.status = 'active'
    and e.purchase_expires_at > now()
    and (
      e.product_id in ('katedra_pass_seminarski', 'katedra_pass_zavrsni', 'katedra_pass_diplomski')
      or (e.product_id is null and e.work_type in ('seminarski', 'zavrsni', 'diplomski'))
    )
  order by e.created_at desc, e.id
  limit 1;

  if pass_id is null then
    -- Projekt bez Passa: starter ostaje pod dnevnim sigurnosnim stropom.
    select public.katedra_daily_charge(p_user) into daily_charge;
    if daily_charge + p_estimated_charge > 100000 then
      return jsonb_build_object(
        'status', 'daily_ceiling', 'scope', 'daily',
        'budget', 100000, 'spent', daily_charge,
        'remaining', greatest(100000 - daily_charge, 0)
      );
    end if;
    insert into public.katedra_request_reservations (
      request_id, user_id, estimated_charge, status, project_id
    ) values (
      p_request_id, p_user, p_estimated_charge, 'reserved', p_project_id
    );
    return jsonb_build_object(
      'status', 'reserved', 'scope', 'daily',
      'budget', 100000, 'spent', daily_charge + p_estimated_charge,
      'remaining', greatest(100000 - daily_charge - p_estimated_charge, 0)
    );
  end if;

  select b.budget_units into pass_budget
  from public.katedra_pass_budgets b
  where b.work_type = pass_work_type;
  if pass_budget is null then
    -- Pass bez proracuna je greska konfiguracije: zatvoreno, nikad neograniceno.
    raise exception 'Pass budget is not configured for %', pass_work_type using errcode = 'P0001';
  end if;

  select public.katedra_pass_spent(pass_id) into spent;
  if spent + p_estimated_charge > pass_budget then
    return jsonb_build_object(
      'status', 'budget', 'scope', 'pass', 'workType', pass_work_type,
      'budget', pass_budget, 'spent', spent,
      'remaining', greatest(pass_budget - spent, 0)
    );
  end if;

  insert into public.katedra_request_reservations (
    request_id, user_id, estimated_charge, status, project_id, pass_entitlement_id
  ) values (
    p_request_id, p_user, p_estimated_charge, 'reserved', p_project_id, pass_id
  );

  return jsonb_build_object(
    'status', 'reserved', 'scope', 'pass', 'workType', pass_work_type,
    'budget', pass_budget, 'spent', spent + p_estimated_charge,
    'remaining', greatest(pass_budget - spent - p_estimated_charge, 0)
  );
end $$;

revoke all on function public.katedra_reserve_request(uuid, text, bigint)
  from public, anon, authenticated;
grant execute on function public.katedra_reserve_request(uuid, text, bigint)
  to service_role;
revoke all on function public.katedra_reserve_request(uuid, text, bigint, uuid)
  from public, anon, authenticated;
grant execute on function public.katedra_reserve_request(uuid, text, bigint, uuid)
  to service_role;
revoke all on function public.katedra_daily_charge(uuid)
  from public, anon, authenticated;
grant execute on function public.katedra_daily_charge(uuid)
  to service_role;
revoke all on function public.katedra_pass_spent(uuid)
  from public, anon, authenticated;
grant execute on function public.katedra_pass_spent(uuid)
  to service_role;
