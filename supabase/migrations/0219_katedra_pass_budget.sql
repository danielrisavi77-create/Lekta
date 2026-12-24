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
--      Projekt s aktivnim Katedra Passom trosi proracun Passa: zbroj stvarne naplate i
--      otvorenih procjena svih rezervacija vezanih uz taj Pass, plus naplate tog projekta od
--      kupnje Passa koje nemaju rezervaciju. Iscrpljen proracun vraca 'budget', nikad 'rate'.
--      Vise aktivnih Passova istog projekta (odluka vlasnika 2026-12-12): proracun je zbroj
--      njihovih proracuna, potrosnja se mjeri nad cijelim skupom, pa neutroseni ostatak starijeg
--      Passa prelazi na noviji.
--      Projekt bez Passa (starter) zadrzava dnevni sigurnosni strop i vraca 'daily_ceiling'.
--   4. Stari katedra_reserve_request(uuid, text, bigint) ostaje s istim povratom ('rate' za dnevni
--      strop), ali u dnevni zbroj vise ne broji rezervacije vezane uz Pass. Dok Katedra ne prijede
--      na v3, takvih redaka nema, pa je ponasanje starog poziva nepromijenjeno.
--
-- Porijeklo: PR #451 (0215_katedra_pass_budget.sql, nespojen; broj 0215 je u meduvremenu zauzet).
-- Razlike prema #451: uloga iz 0218, Passovi specijalisticki i doktorski (0216) ulaze u skup, i
-- projekt bez Passa smije imati samo jednu otvorenu rezervaciju (starter se ne moze potrositi dvaput).
--
-- Idempotentno: create table/index if not exists, add column if not exists, seed on conflict do
-- nothing (vlasnikova izmjena proracuna prezivi ponovni push), create or replace.

create table if not exists public.katedra_pass_budgets (
  work_type    text primary key check (work_type in (
    'seminarski', 'zavrsni', 'diplomski', 'specijalisticki', 'doktorski'
  )),
  budget_units bigint not null check (budget_units > 0),
  updated_at   timestamptz not null default now()
);

-- ODLUKA VLASNIKA: iznosi su prijedlog iz Katedrine dokumentacije (KATEDRA_BILLING_RPC_CONTRACT.md,
-- odjeljak v3), ne mjerenje. Promjena vrijedi odmah i prezivi ponovni push:
--   update public.katedra_pass_budgets set budget_units = <n>, updated_at = now() where work_type = '<vrsta>';
-- Za 'specijalisticki' i 'doktorski' dokumentacija NEMA iznos, pa retka namjerno nema: rezervacija za
-- takav Pass pada (P0001, zatvoreno) dok vlasnik ne upise iznos. Prije prodaje tih Passova:
--   insert into public.katedra_pass_budgets (work_type, budget_units) values ('<vrsta>', <n>);
insert into public.katedra_pass_budgets (work_type, budget_units) values
  ('seminarski', 1000000),
  ('zavrsni', 1500000),
  ('diplomski', 2000000)
on conflict (work_type) do nothing;

alter table public.katedra_pass_budgets enable row level security;
revoke all on table public.katedra_pass_budgets from public, anon, authenticated;
grant all privileges on table public.katedra_pass_budgets to service_role;

-- Povijest potrosnje mora prezivjeti brisanje projekta. Korisnik smije trajno obrisati vlastiti projekt
-- (0038), a 0068 je naplate vezao s on delete cascade: brisanjem projekta nestajala je stvarna naplata,
-- dnevni zbroj padao je na nulu, a novi projekt opet dobivao starter. Zato oba project_id ostaju kao
-- vrijednost BEZ stranog kljuca (set null bi izgubio identitet, pa bi ponovno stvoren projekt s istim
-- id-om krenuo od nule). Brisanje racuna (0212, 0223) obje tablice brise izravno po user_id.
set local lock_timeout = '5s';
alter table public.katedra_billing_attempts
  drop constraint if exists katedra_billing_attempts_project_id_fkey;
alter table public.katedra_billing_attempts
  add column if not exists estimated_charge bigint,
  add column if not exists settlement_basis text check (settlement_basis in ('usage', 'unproven')),
  add column if not exists wallet_charged bigint check (wallet_charged >= 0);
alter table public.katedra_request_reservations
  add column if not exists project_id uuid;
alter table public.katedra_request_reservations
  add column if not exists pass_entitlement_id uuid references public.entitlements(id) on delete set null;

-- ODLUKA VLASNIKA (prijedlog, jedan redak): koliko projekata po racunu dobiva besplatni starter, i kako
-- se zatvara naplata ciju stvarnu potrosnju provider nikad nije javio (vidi katedra_close_stale_pending).
--   update public.katedra_billing_settings set starter_projects = <n>;
create table if not exists public.katedra_billing_settings (
  only_row               boolean primary key default true check (only_row),
  starter_projects       integer not null default 3 check (starter_projects between 0 and 100),
  unproven_after_hours   integer not null default 24 check (unproven_after_hours between 1 and 720),
  unproven_charge_percent integer not null default 25 check (unproven_charge_percent between 1 and 100)
);
insert into public.katedra_billing_settings default values on conflict do nothing;
alter table public.katedra_billing_settings enable row level security;
revoke all on table public.katedra_billing_settings from public, anon, authenticated;
grant all privileges on table public.katedra_billing_settings to service_role;

create index if not exists katedra_request_reservations_pass_idx
  on public.katedra_request_reservations (pass_entitlement_id)
  where pass_entitlement_id is not null;

-- Zatvaranje naplata koje cekaju poravnanje dulje od unproven_after_hours. Pravilo:
--   * stvarna potrosnja je poznata (novcanik nije imao dovoljno): naplacuje se cijela, novcanik ide
--     najnize do nule, a proracun Passa i starter pamte puni iznos;
--   * potrosnja nije poznata (samo procjena): naplacuje se unproven_charge_percent procjene. Procjena
--     racuna puni dopusteni izlaz s tezinom 5, pa je cetvrtina priblizno njezin ulazni dio. Nije nula,
--     jer bi prekinut zahtjev inace bio besplatan; nije puna, jer bi student trajno placao procjenu.
-- Ako stvarna potrosnja stigne i kasnije, katedra_consume (0226) ispravlja iznos. Zato wallet_charged pamti
-- koliko je STVARNO skinuto: kad novcanik ima manje od naplate, charged je veci od toga, pa bi razlika
-- racunata od charged vratila novac koji nikad nije uzet.
-- Zove se pri svakoj rezervaciji korisnika i iz pg_crona (0226), zato nema provjeru uloge, ali ni
-- pravo izvrsavanja ni za jednu ulogu API-ja.
create or replace function public.katedra_close_stale_pending(p_user uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.katedra_billing_attempts%rowtype;
  v_hours integer;
  v_percent integer;
  v_charge bigint;
  v_proven boolean;
  v_balance bigint;
  v_taken bigint;
  v_n integer := 0;
begin
  select s.unproven_after_hours, s.unproven_charge_percent into v_hours, v_percent
  from public.katedra_billing_settings s;
  if v_hours is null then
    raise exception 'katedra_billing_settings is empty' using errcode = 'P0001';
  end if;
  for a in
    select * from public.katedra_billing_attempts b
    where b.status = 'pending_reconciliation'
      and (p_user is null or b.user_id = p_user)
      and b.created_at < now() - make_interval(hours => v_hours)
    order by b.request_id
    limit 500
    for update skip locked
  loop
    v_proven := a.input_tokens > 0 or a.output_tokens > 0;
    v_charge := case when v_proven then a.charged
      else ceil(coalesce(a.estimated_charge, a.charged) * v_percent / 100.0)::bigint end;
    select w.balance into v_balance from public.katedra_wallets w where w.user_id = a.user_id for update;
    v_taken := greatest(least(coalesce(v_balance, 0), v_charge), 0);
    update public.katedra_wallets w
    set balance = w.balance - v_taken, updated_at = now()
    where w.user_id = a.user_id;
    if v_proven then
      insert into public.katedra_usage (user_id, model, input_tokens, output_tokens, charged)
      values (a.user_id, a.model, a.input_tokens, a.output_tokens, v_charge);
    end if;
    update public.katedra_billing_attempts b
    set status = 'settled', charged = v_charge, wallet_charged = v_taken, settled_at = now(), updated_at = now(),
        estimated_charge = case when v_proven then b.estimated_charge else coalesce(b.estimated_charge, b.charged) end,
        settlement_basis = case when v_proven then 'usage' else 'unproven' end
    where b.request_id = a.request_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

alter function public.katedra_close_stale_pending(uuid) owner to postgres;
revoke all on function public.katedra_close_stale_pending(uuid) from public, anon, authenticated, service_role;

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
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may reserve AI requests' using errcode = '42501';
  end if;
  if p_user is null or nullif(trim(p_request_id), '') is null
     or length(p_request_id) > 100 or p_estimated_charge < 0 then
    raise exception 'Invalid AI request reservation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user::text));
  perform public.katedra_close_stale_pending(p_user);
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

-- Potrosnja skupa aktivnih Passova jednog projekta (odluka vlasnika 2026-12-12: neutroseni
-- ostatak starijeg Passa prelazi na noviji, potrosnja se mjeri nad cijelim skupom). Broje se
-- rezervacije vezane uz bilo koji Pass iz skupa (stvarna naplata ili otvorena procjena) i naplate
-- projekta od najranije kupnje u skupu koje nisu vezane ni uz jedan Pass. Naplata zahtjeva Passa
-- izvan skupa (npr. isteklog) ne trosi skup. Otvorena procjena vrijedi 24 sata, kao u dnevnom
-- zbroju: rezervacija koju je srusen proces ostavio bez naplate i bez otpustanja ne smije zauvijek
-- jesti placeni proracun. Kasnija stvarna naplata (katedra_consume, katedra_mark_pending) i dalje
-- se broji preko retka naplate. Skup mora pripadati jednom korisniku i jednom projektu, inace
-- greska (zatvoreno), jer bi se naplate projekta inace tiho izgubile iz zbroja.
create or replace function public.katedra_pass_pool_spent(p_pass_ids uuid[])
returns bigint
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  n_users integer;
  n_projects integer;
  pool_user uuid;
  pool_project uuid;
  pool_since timestamptz;
  result bigint;
begin
  select count(distinct e.user_id), count(distinct e.academic_project_id),
         min(e.user_id::text)::uuid, min(e.academic_project_id::text)::uuid, min(e.created_at)
    into n_users, n_projects, pool_user, pool_project, pool_since
  from public.entitlements e
  where e.id = any(p_pass_ids);
  if n_users <> 1 or n_projects > 1 then
    raise exception 'Pass pool must belong to exactly one user and one project' using errcode = '22023';
  end if;

  select coalesce(sum(cost), 0)::bigint into result
  from (
    select case
      when b.status in ('settled', 'pending_reconciliation') then b.charged
      when r.status = 'reserved' and r.created_at >= now() - interval '24 hours'
        then r.estimated_charge
      else 0
    end::bigint as cost
    from public.katedra_request_reservations r
    left join public.katedra_billing_attempts b
      on b.request_id = r.request_id and b.user_id = r.user_id
    where r.pass_entitlement_id = any(p_pass_ids) and r.user_id = pool_user

    union all

    select b.charged::bigint as cost
    from public.katedra_billing_attempts b
    where b.project_id = pool_project and b.user_id = pool_user
      and b.created_at >= pool_since
      and b.status in ('settled', 'pending_reconciliation')
      and not exists (
        select 1
        from public.katedra_request_reservations r
        where r.request_id = b.request_id and r.pass_entitlement_id is not null
      )
  ) costs;
  return result;
end $$;

-- Potrosnja jednog Passa: skup od jednog clana. Sluzi za izbor Passa uz koji se veze rezervacija.
create or replace function public.katedra_pass_spent(p_pass_entitlement_id uuid)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.katedra_pass_pool_spent(array[p_pass_entitlement_id])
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
  pass_ids uuid[];
  pass_id uuid;
  pass_work_type text;
  pass_budget bigint;
  spent bigint;
  daily_charge bigint;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may reserve AI requests' using errcode = '42501';
  end if;
  if p_user is null or p_project_id is null or nullif(trim(p_request_id), '') is null
     or length(p_request_id) > 100 or p_estimated_charge is null or p_estimated_charge < 0 then
    raise exception 'Invalid AI request reservation' using errcode = '22023';
  end if;

  -- Isti kljuc kao stari ugovor: stari i novi poziv istog korisnika ne mogu se preklopiti.
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  perform public.katedra_close_stale_pending(p_user);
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

  -- Aktivni Katedra Passovi ovog projekta (isti filtar kao Katedrin lookupActiveProjectPass).
  -- Odluka vlasnika 2026-12-12: proracun je zbroj proracuna SVIH aktivnih Passova projekta, pa
  -- neutroseni ostatak starijeg Passa prelazi na noviji. Istekli ili refundirani Pass ne donosi
  -- ni proracun ni potrosnju.
  select array_agg(e.id order by e.created_at, e.id) into pass_ids
  from public.entitlements e
  where e.user_id = p_user
    and e.academic_project_id = p_project_id
    and e.provider = 'stripe'
    and e.status = 'active'
    and e.purchase_expires_at > now()
    and (
      e.product_id in ('katedra_pass_seminarski', 'katedra_pass_zavrsni', 'katedra_pass_diplomski',
        'katedra_pass_specijalisticki', 'katedra_pass_doktorski')
      or (e.product_id is null and e.work_type in ('seminarski', 'zavrsni', 'diplomski'))
    );

  if pass_ids is null then
    -- Projekt bez Passa: starter ostaje pod dnevnim sigurnosnim stropom. Jedna otvorena rezervacija
    -- po projektu: ostatak startera (katedra_authorize_project_ai, 0220) racuna se iz naplate, pa
    -- dva istodobna zahtjeva ne smiju oba procitati isti ostatak. Srusen proces blokira najvise 5 min.
    if exists (
      select 1 from public.katedra_request_reservations r
      where r.user_id = p_user and r.project_id = p_project_id
        and r.status = 'reserved' and r.created_at >= now() - interval '5 minutes'
    ) then
      return jsonb_build_object('status', 'concurrency');
    end if;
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

  select case when count(*) filter (where b.budget_units is null) > 0 then null
              else sum(b.budget_units) end::bigint
    into pass_budget
  from public.entitlements e
  left join public.katedra_pass_budgets b on b.work_type = e.work_type
  where e.id = any(pass_ids);
  if pass_budget is null then
    -- Pass bez proracuna je greska konfiguracije: zatvoreno, nikad neograniceno.
    raise exception 'Pass budget is not configured for project %', p_project_id using errcode = 'P0001';
  end if;

  -- Rezervacija se veze uz najstariji Pass kojem jos ostaje vlastiti proracun (ostatak starijeg
  -- trosi se prvi, pa njegovim istekom nestaje samo njegova potrosnja), inace uz najnoviji.
  select e.id, e.work_type into pass_id, pass_work_type
  from public.entitlements e
  join public.katedra_pass_budgets b on b.work_type = e.work_type
  cross join lateral (select public.katedra_pass_spent(e.id) < b.budget_units as has_room) x
  where e.id = any(pass_ids)
  order by x.has_room desc,
           case when x.has_room then e.created_at end asc,
           e.created_at desc, e.id
  limit 1;

  select public.katedra_pass_pool_spent(pass_ids) into spent;
  if spent + p_estimated_charge > pass_budget then
    return jsonb_build_object(
      'status', 'budget', 'scope', 'pass', 'workType', pass_work_type,
      'budget', pass_budget, 'spent', spent, 'passes', cardinality(pass_ids),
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
    'budget', pass_budget, 'spent', spent + p_estimated_charge, 'passes', cardinality(pass_ids),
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
revoke all on function public.katedra_pass_pool_spent(uuid[])
  from public, anon, authenticated;
grant execute on function public.katedra_pass_pool_spent(uuid[])
  to service_role;
revoke all on function public.katedra_pass_spent(uuid)
  from public, anon, authenticated;
grant execute on function public.katedra_pass_spent(uuid)
  to service_role;
