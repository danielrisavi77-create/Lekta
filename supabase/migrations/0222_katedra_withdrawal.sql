-- Katedra: jednostrani raskid ugovora (ZZP cl. 81.a, NN 59/2026) i rezervacija zahtjeva.
-- Ugovor: KATEDRA_WITHDRAWAL_RESERVATION_CONTRACT.md. Tablica: PR #29 (nespojen), uz dvije izmjene:
-- klijent ne upisuje izravno (upis ide kroz posluzitelj, nakon rezervacije) i referenca je jedinstvena.
--
-- Rezervacija: jedan zahtjev po (korisnik, referenca); najvise 3 u 10 minuta po korisniku (isti iznosi kao
-- Katedrin lib/security/withdrawal-limit.js); najam 5 minuta, pa srusen zahtjev ne blokira korisnika trajno.

set local lock_timeout = '5s';

create table if not exists public.withdrawal_requests (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  app             text not null check (app in ('katedra', 'lekta')),
  reference_id    text check (length(reference_id) between 1 and 200),
  reason          text check (length(reason) <= 2000),
  contact_email   text not null,
  requested_at    timestamptz not null default now(),
  confirmed_at    timestamptz,
  status          text not null default 'received' check (status in (
    'received', 'confirmed', 'processed', 'rejected'
  )),
  created_at      timestamptz not null default now()
);

create index if not exists withdrawal_requests_user_idx
  on public.withdrawal_requests (user_id, requested_at desc);
create unique index if not exists withdrawal_requests_reference_uidx
  on public.withdrawal_requests (user_id, app, reference_id)
  where reference_id is not null;

alter table public.withdrawal_requests enable row level security;
revoke all on table public.withdrawal_requests from public, anon, authenticated, service_role;
grant select on table public.withdrawal_requests to authenticated;
grant select, insert, update on table public.withdrawal_requests to service_role;

drop policy if exists withdrawal_requests_insert_own on public.withdrawal_requests;
drop policy if exists withdrawal_requests_select_own on public.withdrawal_requests;
create policy withdrawal_requests_select_own on public.withdrawal_requests
  for select to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.katedra_withdrawal_reservations (
  reservation_id  uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  reference_id    text,
  status          text not null default 'reserved' check (status in ('reserved', 'released', 'committed')),
  lease_until     timestamptz not null,
  request_id      uuid unique references public.withdrawal_requests(id) on delete cascade,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((status = 'committed') = (request_id is not null))
);

create unique index if not exists katedra_withdrawal_reservations_reference_uidx
  on public.katedra_withdrawal_reservations (user_id, reference_id)
  where reference_id is not null;
create index if not exists katedra_withdrawal_reservations_user_time_idx
  on public.katedra_withdrawal_reservations (user_id, created_at desc);

alter table public.katedra_withdrawal_reservations enable row level security;
revoke all on table public.katedra_withdrawal_reservations from public, anon, authenticated, service_role;
grant select on table public.katedra_withdrawal_reservations to service_role;

create or replace function public.katedra_reserve_withdrawal(p_user uuid, p_reference_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := nullif(btrim(p_reference_id), '');
  v_row public.katedra_withdrawal_reservations%rowtype;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may reserve a withdrawal' using errcode = '42501';
  end if;
  if p_user is null or length(v_ref) > 200 then
    raise exception 'Invalid withdrawal reservation' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('katedra-withdrawal:' || p_user::text, 0));

  if v_ref is not null then
    -- Zaprimljen zahtjev vrijedi i kad potvrda rezervacije nije stigla (commit nakon prekida).
    if exists (
      select 1 from public.withdrawal_requests w
      where w.user_id = p_user and w.app = 'katedra' and w.reference_id = v_ref
    ) then
      return jsonb_build_object('status', 'duplicate');
    end if;
    select * into v_row from public.katedra_withdrawal_reservations r
    where r.user_id = p_user and r.reference_id = v_ref
    for update;
    if v_row.status = 'committed' or (v_row.status = 'reserved' and v_row.lease_until > now()) then
      return jsonb_build_object('status', 'duplicate');
    end if;
  end if;

  if (
    select count(*) from public.katedra_withdrawal_reservations r
    where r.user_id = p_user and r.status <> 'released' and r.created_at > now() - interval '10 minutes'
  ) >= 3 then
    return jsonb_build_object('status', 'rate');
  end if;

  if v_row.reservation_id is not null then
    update public.katedra_withdrawal_reservations r
    set status = 'reserved', lease_until = now() + interval '5 minutes', created_at = now(), updated_at = now()
    where r.reservation_id = v_row.reservation_id;
  else
    insert into public.katedra_withdrawal_reservations (user_id, reference_id, lease_until)
    values (p_user, v_ref, now() + interval '5 minutes');
  end if;
  return jsonb_build_object('status', 'reserved');
end $$;

-- Bez reference otpusta najnoviju otvorenu rezervaciju korisnika (Katedra je ne moze imenovati).
create or replace function public.katedra_release_withdrawal(p_user uuid, p_reference_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := nullif(btrim(p_reference_id), '');
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may release a withdrawal' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception 'Invalid withdrawal release' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('katedra-withdrawal:' || p_user::text, 0));

  if v_ref is not null and exists (
    select 1 from public.katedra_withdrawal_reservations r
    where r.user_id = p_user and r.reference_id = v_ref and r.status = 'committed'
  ) then
    return jsonb_build_object('status', 'committed');
  end if;
  update public.katedra_withdrawal_reservations r
  set status = 'released', updated_at = now()
  where r.reservation_id = (
    select o.reservation_id from public.katedra_withdrawal_reservations o
    where o.user_id = p_user and o.status = 'reserved' and o.reference_id is not distinct from v_ref
    order by o.created_at desc, o.reservation_id
    limit 1
  );
  return jsonb_build_object('status', 'released');
end $$;

create or replace function public.katedra_commit_withdrawal(
  p_user uuid,
  p_reference_id text,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := nullif(btrim(p_reference_id), '');
  v_id uuid;
begin
  if public.katedra_request_role() <> 'service_role' then
    raise exception 'Only service role may commit a withdrawal' using errcode = '42501';
  end if;
  if p_user is null or p_request_id is null then
    raise exception 'Invalid withdrawal commit' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('katedra-withdrawal:' || p_user::text, 0));

  if not exists (
    select 1 from public.withdrawal_requests w
    where w.id = p_request_id and w.user_id = p_user and w.app = 'katedra'
      and w.reference_id is not distinct from v_ref
  ) then
    raise exception 'Withdrawal request does not belong to this user and reference' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.katedra_withdrawal_reservations r
    where r.request_id = p_request_id and r.user_id = p_user
  ) then
    return jsonb_build_object('status', 'already_committed');
  end if;

  -- Istek najma ne ponistava commit: zahtjev je vec trajno zapisan.
  select r.reservation_id into v_id
  from public.katedra_withdrawal_reservations r
  where r.user_id = p_user and r.status = 'reserved' and r.reference_id is not distinct from v_ref
  order by r.created_at, r.reservation_id
  limit 1
  for update;
  if v_id is null then
    raise exception 'Open withdrawal reservation is missing' using errcode = 'P0002';
  end if;
  update public.katedra_withdrawal_reservations r
  set status = 'committed', request_id = p_request_id, updated_at = now()
  where r.reservation_id = v_id;
  return jsonb_build_object('status', 'committed');
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'katedra_reserve_withdrawal(uuid, text)',
    'katedra_release_withdrawal(uuid, text)',
    'katedra_commit_withdrawal(uuid, text, uuid)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
