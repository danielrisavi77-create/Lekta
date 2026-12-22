-- Katedra: povrat ili spor gasi Pass, a zavrsen Pass moze se ponovno kupiti.
--
-- GASENJE. Katedra upisuje entitlements.order_id = Stripe Checkout sesija (cs_...), a dogadaji povrata i
-- spora nose PaymentIntent (pi_...), koji trazi Lektin webhook-mor. Zato povrat Katedrina Passa do sada
-- nije gasio nista.
--   katedra_bind_pass_payment(cs, pi)          Katedra zove nakon dodjele: veza dviju oznaka
--   katedra_revoke_pass(cs, pi, razlog)        gasi Pass po bilo kojoj od njih, idempotentno
-- Povrat koji stigne PRIJE dodjele se pamti, pa se Pass upise vec ugasen (okidac na entitlements).
-- Gasi se samo puni povrat ili spor; djelomican povrat pozivatelj ne smije slati.
-- DOBIVEN SPOR vraca vlasnik rucno, i to OBA koraka u jednoj transakciji. Bez brisanja zapisa o gasenju bi
-- ponovljen dogadaj uplate (katedra_bind_pass_payment) Pass opet ugasio:
--   delete from public.katedra_pass_revocations where payment_ref in ('<cs_...>', '<pi_...>');
--   update public.entitlements set status = 'active' where provider = 'stripe' and order_id = '<cs_...>';
--
-- PONOVNA KUPNJA. lock_paid_project (0074) odbijao je svaku drugu uplatu za isti projekt, i kad je Pass
-- istekao, vracen ili potrosen. Sada nova uplata preuzima zakljucavanje samo ako je Pass koji ga drzi
-- zavrsen; tema, vrsta rada i proizvod moraju ostati isti. Dok Pass prethodne uplate tek nastaje ili
-- vrijedi, druga uplata se i dalje odbija (i Katedra je vraca).
-- UPLATA BEZ PASSA. Ako uplata uzme bravu, a Pass se nikad ne upise, brava bi zauvijek odbijala svaku novu
-- kupnju. Zato je nova uplata smije preuzeti kad je ona vracena (0221) ili ugasena, ili nakon 4 dana: Stripe
-- dogadaj ponavlja najvise 3 dana. Takvu uplatu vlasnik mora i sam naci (upit u opisu PR-a), jer je novac uzet.
--
-- ROK CUVANJA: retain_until od jedne godine, isti kao billing_retention_archive (0212). Kao ni ondje, brisanje
-- po isteku jos ne provodi nitko; to je otvorena odluka vlasnika.

-- Okidac na entitlements trazi kratko zakljucavanje; ako ga nema u 5 sekundi, migracija pada bez promjene.
set local lock_timeout = '5s';

create table if not exists public.katedra_pass_payments (
  session_id        text primary key check (session_id ~ '^cs_[A-Za-z0-9_]{1,250}$'),
  payment_intent_id text not null unique check (payment_intent_id ~ '^pi_[A-Za-z0-9_]{1,250}$'),
  created_at        timestamptz not null default now(),
  retain_until      date not null default (now() + interval '1 year')::date
);
create table if not exists public.katedra_pass_revocations (
  payment_ref text primary key check (payment_ref ~ '^(cs|pi)_[A-Za-z0-9_]{1,250}$'),
  reason      text not null check (reason in ('refund', 'dispute')),
  revoked_at  timestamptz not null default now(),
  retain_until date not null default (now() + interval '1 year')::date
);
alter table public.katedra_pass_payments enable row level security;
alter table public.katedra_pass_revocations enable row level security;
revoke all on table public.katedra_pass_payments, public.katedra_pass_revocations from public, anon, authenticated, service_role;
grant select on table public.katedra_pass_payments, public.katedra_pass_revocations to service_role;

create or replace function public.katedra_revoke_pass(p_session_id text, p_payment_intent_id text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refs text[];
  v_new integer;
  v_known integer;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may revoke a Pass' using errcode = '42501';
  end if;
  if (p_session_id is null and p_payment_intent_id is null)
     or p_session_id !~ '^cs_[A-Za-z0-9_]{1,250}$' or p_payment_intent_id !~ '^pi_[A-Za-z0-9_]{1,250}$'
     or p_reason is null or p_reason not in ('refund', 'dispute') then
    raise exception 'Invalid Pass revocation' using errcode = '22023';
  end if;
  -- Jedna brava za gasenje, vezanje i dodjelu: povrat i dodjela ne mogu se mimoici.
  perform pg_advisory_xact_lock(hashtextextended('katedra-pass-revocation', 0));
  select array_agg(distinct x.ref) into v_refs from (
    select unnest(array[p_session_id, p_payment_intent_id]) as ref
    union all
    select unnest(array[p.session_id, p.payment_intent_id]) from public.katedra_pass_payments p
    where p.session_id = p_session_id or p.payment_intent_id = p_payment_intent_id
  ) x where x.ref is not null;

  insert into public.katedra_pass_revocations (payment_ref, reason)
  select ref, p_reason from unnest(v_refs) ref
  on conflict (payment_ref) do nothing;

  select count(*) into v_known from public.entitlements e
  where e.provider = 'stripe' and e.order_id = any (v_refs)
    and (e.product_id like 'katedra\_pass\_%' or (e.product_id is null and e.academic_project_id is not null));
  update public.entitlements e
  set status = 'refunded'
  where e.provider = 'stripe' and e.order_id = any (v_refs) and e.status = 'active'
    and (e.product_id like 'katedra\_pass\_%' or (e.product_id is null and e.academic_project_id is not null));
  get diagnostics v_new = row_count;
  return jsonb_build_object('status', case
    when v_new > 0 then 'revoked' when v_known > 0 then 'already_revoked' else 'recorded' end);
end $$;

create or replace function public.katedra_bind_pass_payment(p_session_id text, p_payment_intent_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may bind a Pass payment' using errcode = '42501';
  end if;
  if p_session_id is null or p_payment_intent_id is null then
    raise exception 'Invalid Pass payment' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('katedra-pass-revocation', 0));
  insert into public.katedra_pass_payments (session_id, payment_intent_id)
  values (p_session_id, p_payment_intent_id)
  on conflict do nothing;
  if not exists (
    select 1 from public.katedra_pass_payments p
    where p.session_id = p_session_id and p.payment_intent_id = p_payment_intent_id
  ) then
    raise exception 'Pass payment identity is immutable' using errcode = '23505';
  end if;
  select r.reason into v_reason from public.katedra_pass_revocations r
  where r.payment_ref in (p_session_id, p_payment_intent_id) limit 1;
  if v_reason is null then
    return jsonb_build_object('status', 'bound');
  end if;
  return public.katedra_revoke_pass(p_session_id, p_payment_intent_id, v_reason);
end $$;

create or replace function public.guard_revoked_katedra_pass()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.provider = 'stripe' and new.status = 'active' and new.order_id like 'cs\_%' then
    perform pg_advisory_xact_lock(hashtextextended('katedra-pass-revocation', 0));
    if exists (
      select 1 from public.katedra_pass_revocations r
      where r.payment_ref = new.order_id
         or r.payment_ref = (select p.payment_intent_id from public.katedra_pass_payments p where p.session_id = new.order_id)
    ) then
      new.status := 'refunded';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists katedra_pass_revoked_guard on public.entitlements;
create trigger katedra_pass_revoked_guard
before insert on public.entitlements
for each row execute function public.guard_revoked_katedra_pass();

-- Stanje Passa projekta za kupnju: 'none' (nema aktivnog), 'active' ili 'spent'. Potrosen je kad u
-- zajednickom proracunu ne stane ni jedan najveci zahtjev (100000 jedinica, granica procjene u Katedri),
-- a kod malog proracuna kad ostane manje od desetine.
-- Pass bez upisanog proracuna nije potrosen, nego nepodesen: 'active'.
create or replace function public.katedra_pass_purchase_state(p_user_id uuid, p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_budget bigint;
  v_left bigint;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may read the Pass purchase state' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.academic_projects p where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the user' using errcode = '42501';
  end if;
  select array_agg(e.id),
         case when count(*) filter (where b.budget_units is null) > 0 then null else sum(b.budget_units) end::bigint
    into v_ids, v_budget
  from public.entitlements e
  left join public.katedra_pass_budgets b on b.work_type = e.work_type
  where e.user_id = p_user_id and e.academic_project_id = p_project_id
    and e.provider = 'stripe' and e.status = 'active' and e.purchase_expires_at > now()
    and (e.product_id like 'katedra\_pass\_%'
      or (e.product_id is null and e.work_type in ('seminarski', 'zavrsni', 'diplomski')));
  if v_ids is null then
    return jsonb_build_object('status', 'none');
  end if;
  if v_budget is null then
    return jsonb_build_object('status', 'active');
  end if;
  v_left := greatest(v_budget - public.katedra_pass_pool_spent(v_ids), 0);
  return jsonb_build_object('status', case when v_left < least(100000, v_budget / 10) then 'spent' else 'active' end, 'remaining', v_left);
end $$;

create or replace function public.lock_paid_project(
  p_user_id uuid,
  p_project_id uuid,
  p_topic text,
  p_work_type text,
  p_product_key text,
  p_payment_id text,
  p_locked_at timestamptz default now()
) returns table (
  lock_id uuid,
  project_id uuid,
  user_id uuid,
  topic text,
  work_type text,
  product_key text,
  payment_id text,
  locked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.katedra_project_locks%rowtype;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may lock a paid project' using errcode = '42501';
  end if;
  if nullif(btrim(p_topic), '') is null or nullif(btrim(p_work_type), '') is null
     or nullif(btrim(p_product_key), '') is null or nullif(btrim(p_payment_id), '') is null then
    raise exception 'Paid project lock snapshot is incomplete' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.academic_projects p
    where p.id = p_project_id and p.user_id = p_user_id and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the payment user' using errcode = '42501';
  end if;

  -- Unos je sam zahtjev za bravu: istodobni sukob ceka ishod prvog (0074).
  insert into public.katedra_project_locks (user_id, project_id, topic, work_type, product_key, payment_id, locked_at)
  values (p_user_id, p_project_id, p_topic, p_work_type, p_product_key, p_payment_id, coalesce(p_locked_at, now()))
  on conflict do nothing
  returning * into l;

  if l.lock_id is null then
    if exists (
      select 1 from public.katedra_project_locks k where k.payment_id = p_payment_id and k.project_id <> p_project_id
    ) then
      raise exception 'Payment or project is already bound to a different project' using errcode = '23505';
    end if;
    select * into l from public.katedra_project_locks k where k.project_id = p_project_id for update;
    if l.lock_id is null then
      raise exception 'Paid project lock claim could not be reconciled' using errcode = '40001';
    end if;
    if l.user_id <> p_user_id or l.topic <> p_topic or l.work_type <> p_work_type or l.product_key <> p_product_key then
      raise exception 'Paid project lock snapshot does not match' using errcode = '23514';
    end if;
    if l.payment_id <> p_payment_id then
      -- Preuzimanje samo kad je Pass prethodne uplate POSTOJAO i zavrsio (ili ta uplata vise ne moze
      -- dobiti Pass), a nova uplata jos nije iskoristena
      -- (ponovljen stari dogadaj ne smije vratiti bravu na staru uplatu).
      if not (exists (
             select 1 from public.entitlements e
             where e.provider = 'stripe' and e.user_id = p_user_id and e.order_id = l.payment_id)
           or l.updated_at < now() - interval '4 days'
           or exists (
             select 1 from public.katedra_pass_refunds f where f.session_id = l.payment_id and f.status = 'succeeded')
           or exists (
             select 1 from public.katedra_pass_revocations r where r.payment_ref = l.payment_id))
         or exists (select 1 from public.entitlements e where e.provider = 'stripe' and e.order_id = p_payment_id)
         or public.katedra_pass_purchase_state(p_user_id, p_project_id) ->> 'status' = 'active' then
        raise exception 'Paid project lock snapshot does not match' using errcode = '23514';
      end if;
      update public.katedra_project_locks k
      set payment_id = p_payment_id, locked_at = coalesce(p_locked_at, now()), updated_at = now()
      where k.lock_id = l.lock_id
      returning * into l;
    end if;
  end if;
  return query select l.lock_id, l.project_id, l.user_id, l.topic, l.work_type, l.product_key, l.payment_id, l.locked_at;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'katedra_revoke_pass(text, text, text)',
    'katedra_bind_pass_payment(text, text)',
    'katedra_pass_purchase_state(uuid, uuid)',
    'lock_paid_project(uuid, uuid, text, text, text, text, timestamptz)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
alter function public.guard_revoked_katedra_pass() owner to postgres;
revoke all on function public.guard_revoked_katedra_pass() from public, anon, authenticated;

notify pgrst, 'reload schema';
