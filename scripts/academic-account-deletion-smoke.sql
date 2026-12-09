-- Smoke za 0212 (Katedra #24): brisanje Academic Suite racuna s dokazom.
--
-- Golim postgres:16 (bez Supabase sheme) glumimo samo ono sto migracija dira: auth.users,
-- storage.objects i minimalne kopije tablica s ISTIM FK akcijama kao produkcija. Zatim se ucitava
-- prava migracija i tvrdi ugovor: Storage dokaz, arhiva naplate bez user_id, idempotencija,
-- izolacija drugog korisnika, fail-closed na neporavnanoj naplati i na ostatku iz kataloga, prava.
-- Nakon toga ucitava 0213 (dvaput) i tvrdi zakonske rokove arhive, suzen payload isprava, ciscenje
-- isteklog i prava. Sve u transakciji koja se na kraju vraca.
\set ON_ERROR_STOP on
begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create or replace function pg_temp.assert_eq(actual text, expected text, what text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL %: dobiveno %, ocekivano %', what, coalesce(actual, 'NULL'), coalesce(expected, 'NULL');
  end if;
  raise notice 'ok: %', what;
end $$;

create schema if not exists auth;
create table auth.users (id uuid primary key);
create schema if not exists storage;
create table storage.objects (bucket_id text not null, name text not null, primary key (bucket_id, name));

create table public.academic_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text, topic text,
  deleted_at timestamptz, purge_after timestamptz,
  updated_at timestamptz not null default now()
);
create table public.katedra_project_state (
  project_id uuid primary key references public.academic_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  state jsonb
);
create table public.completion_lekta_handoff_tokens (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.academic_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade
);
create table public.katedra_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text
);
create table public.agent_runs (
  run_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.academic_projects(id) on delete cascade,
  status text not null, cancelled_at timestamptz, updated_at timestamptz not null default now()
);
create table public.agent_payload_manifests (
  manifest_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.academic_projects(id) on delete cascade,
  run_id uuid references public.agent_runs(run_id) on delete set null,
  storage_bucket text not null, storage_path text not null unique, manifest_path text not null unique,
  deleted_at timestamptz, updated_at timestamptz not null default now()
);
create table public.katedra_project_locks (
  lock_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null unique references public.academic_projects(id) on delete cascade,
  topic text, work_type text, product_key text, payment_id text unique,
  locked_at timestamptz not null default now(), status text not null default 'locked'
);
create table public.katedra_billing_attempts (
  request_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.academic_projects(id) on delete cascade,
  model text, input_tokens int, output_tokens int, charged bigint, status text not null,
  created_at timestamptz not null default now(), settled_at timestamptz
);
create table public.katedra_request_reservations (
  request_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null
);
create table public.katedra_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0, updated_at timestamptz not null default now()
);
create table public.katedra_topups (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_session_id text not null unique, tokens bigint not null, amount_eur numeric(8,2) not null,
  created_at timestamptz not null default now()
);
create table public.katedra_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  model text not null, input_tokens int not null default 0, output_tokens int not null default 0,
  charged bigint not null default 0, created_at timestamptz not null default now()
);
create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text, order_id text, provider text, status text, work_type text,
  paid_amount_cents int, created_at timestamptz not null default now(),
  academic_project_id uuid references public.academic_projects(id) on delete set null
);
create table public.manual_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text, order_id text, provider text, status text,
  created_at timestamptz not null default now()
);
create table public.checkout_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text, consent_text text, terms_version text,
  consented_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create table public.admin_users (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.partner_accounts (user_id uuid primary key references auth.users(id) on delete cascade, oib text);
create table public.guarantee_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  slot_id uuid, rule_key text, evidence_path text,
  status text not null default 'pending', resolution text,
  created_at timestamptz not null default now(), resolved_at timestamptz
);
-- Lektine tablice BEZ FK na auth.users (0094, 0209): kaskada ih ne bi obrisala.
create table public.repair_inflight (id uuid primary key default gen_random_uuid(), user_id uuid, started_at timestamptz not null default now());
create table public.repair_attempt_log (id uuid primary key default gen_random_uuid(), user_id uuid not null, outcome text not null default 'pending');
-- Lekta tablica izvan Academic Suitea s on delete set null: ne smije blokirati complete.
create table public.referral_signups (
  id uuid primary key default gen_random_uuid(),
  referred_user_id uuid references auth.users(id) on delete set null
);
-- Tablica bez FK (kao Katedrine iz 0104 do 0199): ulazi u provjeru samo preko kataloga.
create table public.academic_extra_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  note text
);

\i supabase/migrations/0212_academic_account_deletion.sql
-- Drugi prolaz migracije mora proci (idempotencija).
\i supabase/migrations/0212_academic_account_deletion.sql

-- ---------------------------------------------------------------------------
-- Podaci: A brise racun, B ima neporavnanu naplatu i mora ostati netaknut, C ima ostatak.
-- ---------------------------------------------------------------------------
insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000002'),
  ('cccccccc-0000-0000-0000-000000000003'),
  ('dddddddd-0000-0000-0000-000000000004');
insert into public.admin_users values ('dddddddd-0000-0000-0000-000000000004');

insert into public.academic_projects (id, user_id, title, topic) values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Tajni naslov A', 'Tajna tema A'),
  ('bbbbbbbb-1111-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Naslov B', 'Tema B'),
  ('cccccccc-1111-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003', 'Naslov C', 'Tema C');
insert into public.katedra_project_state values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '{"rukopis":"A"}'),
  ('bbbbbbbb-1111-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', '{"rukopis":"B"}');
insert into public.completion_lekta_handoff_tokens (project_id, user_id) values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.katedra_projects (user_id, project_id) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001');
insert into public.agent_runs (run_id, user_id, project_id, status) values
  ('aaaaaaaa-2222-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', 'running'),
  ('bbbbbbbb-2222-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-1111-0000-0000-000000000002', 'running');
insert into public.agent_payload_manifests (user_id, project_id, run_id, storage_bucket, storage_path, manifest_path, deleted_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-2222-0000-0000-000000000001',
   'katedra-temporary-materials', 'aaaaaaaa-0000-0000-0000-000000000001/p/ctx.json', 'aaaaaaaa-0000-0000-0000-000000000001/p/ctx.manifest.json', null),
  -- vec tombstoneani payload: ostaje obuhvacen dok objekt postoji
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', null,
   'katedra-temporary-materials', 'aaaaaaaa-0000-0000-0000-000000000001/p/old.json', 'aaaaaaaa-0000-0000-0000-000000000001/p/old.manifest.json', now() - interval '1 day');
insert into storage.objects values
  ('katedra-temporary-materials', 'aaaaaaaa-0000-0000-0000-000000000001/p/ctx.json'),
  ('katedra-temporary-materials', 'aaaaaaaa-0000-0000-0000-000000000001/p/ctx.manifest.json'),
  ('academic-project-files', 'aaaaaaaa-0000-0000-0000-000000000001/doc.docx'),
  ('academic-project-files', 'bbbbbbbb-0000-0000-0000-000000000002/doc.docx'),
  ('repair', 'aaaaaaaa-0000-0000-0000-000000000001/job/original.docx'),
  ('guarantee-evidence', 'aaaaaaaa-0000-0000-0000-000000000001/ev.png'),
  ('corpus', '2026-11/izvan-obuhvata.docx');
insert into public.katedra_project_locks (user_id, project_id, topic, work_type, product_key, payment_id) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', 'Tajna tema A', 'zavrsni', 'zavrsni', 'pay_A');
insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status, settled_at) values
  ('req_A_settled', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', 'm', 10, 20, 30, 'settled', now()),
  ('req_A_released', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', 'm', 0, 0, 0, 'released', null),
  ('req_B_open', 'bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-1111-0000-0000-000000000002', 'm', 0, 0, 0, 'pending_reconciliation', null);
insert into public.katedra_request_reservations values ('res_A', 'aaaaaaaa-0000-0000-0000-000000000001', 'released');
insert into public.katedra_wallets (user_id, balance) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 500), ('bbbbbbbb-0000-0000-0000-000000000002', 7);
-- Datumi isprava su izricit dio ugovora 0213: topup u 23:30 UTC 31.12. je u Zagrebu vec nova godina.
insert into public.katedra_topups (user_id, stripe_session_id, tokens, amount_eur, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'cs_A', 1000, 9.99, '2026-12-31 23:30:00+00');
insert into public.katedra_usage (user_id, model, charged) values ('aaaaaaaa-0000-0000-0000-000000000001', 'm', 30);
insert into public.entitlements (user_id, product_id, order_id, provider, status, work_type, paid_amount_cents, academic_project_id, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'katedra_pass_zavrsni', 'ord_A', 'stripe', 'active', 'zavrsni', 4900, 'aaaaaaaa-1111-0000-0000-000000000001', '2026-03-15 10:00:00+00');
insert into public.manual_orders (user_id, product_id, order_id, provider, status, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'lekta_x', 'ord_A2', 'manual', 'paid', '2025-07-01 12:00:00+00');
insert into public.checkout_consents (user_id, product_id, consent_text, terms_version, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'katedra_pass_zavrsni', 'Pristajem', 'v3', '2026-03-15 10:00:00+00');
insert into public.guarantee_claims (user_id, rule_key, evidence_path, status, resolution, resolved_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'margine', 'aaaaaaaa-0000-0000-0000-000000000001/ev.png', 'approved', 'refund', now());
insert into public.repair_inflight (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.repair_attempt_log (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000002');
insert into public.referral_signups (referred_user_id) values ('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.academic_extra_notes (user_id, note) values ('cccccccc-0000-0000-0000-000000000003', 'ostatak');

-- ---------------------------------------------------------------------------
-- Prava
-- ---------------------------------------------------------------------------
select pg_temp.assert_eq(has_function_privilege('anon', 'public.academic_account_deletion_begin(uuid)', 'execute')::text, 'false', 'anon nema execute na begin');
select pg_temp.assert_eq(has_function_privilege('authenticated', 'public.academic_account_deletion_finalize(uuid)', 'execute')::text, 'false', 'authenticated nema execute na finalize');
select pg_temp.assert_eq(has_function_privilege('authenticated', 'public.academic_account_deletion_complete(uuid)', 'execute')::text, 'false', 'authenticated nema execute na complete');
select pg_temp.assert_eq(has_function_privilege('authenticated', 'public.academic_account_residual_tables(uuid, text)', 'execute')::text, 'false', 'authenticated nema execute na pomocnu funkciju');
select pg_temp.assert_eq(has_table_privilege('authenticated', 'public.billing_retention_archive', 'select')::text, 'false', 'authenticated ne cita arhivu naplate');
select pg_temp.assert_eq(
  (select string_agg(p.proname || '=' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text, ',' order by p.proname)
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'academic\_account\_deletion\_%'),
  'academic_account_deletion_begin=postgres:true,academic_account_deletion_complete=postgres:true,academic_account_deletion_finalize=postgres:true',
  'RPC-i su SECURITY DEFINER s vlasnikom postgres');
-- Svaka funkcija iz 0212 ima prazan search_path (objekti su potpuno kvalificirani).
select pg_temp.assert_eq(
  (select count(*)::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like 'academic\_account\_%'
       and p.proconfig is distinct from array['search_path=""']),
  '0', 'funkcije 0212 imaju prazan search_path');
select pg_temp.assert_eq(
  (select count(*)::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like 'academic\_account\_%' and p.prosecdef),
  '7', 'sedam SECURITY DEFINER funkcija 0212');

-- ---------------------------------------------------------------------------
-- B: neporavnana naplata blokira (fail-closed), nista se ne mijenja
-- ---------------------------------------------------------------------------
select pg_temp.assert_eq(public.academic_account_deletion_begin('bbbbbbbb-0000-0000-0000-000000000002')->>'reason', 'billing_unreconciled', 'neporavnana naplata blokira begin');
select pg_temp.assert_eq((select (j->>'status') || ':' || (j->>'reason') || ':' || (j->'tables')::text
    from (select public.academic_account_deletion_begin('dddddddd-0000-0000-0000-000000000004') as j) x),
  'blocked:manual_review_required:["admin_users"]', 'admin racun blokira begin');
select pg_temp.assert_eq((select count(*)::text from public.academic_account_deletions), '0', 'blokirani begin ne stvara zapis');
select pg_temp.assert_eq((select status from public.agent_runs where run_id = 'bbbbbbbb-2222-0000-0000-000000000002'), 'running', 'blokirani begin ne dira runove');

-- ---------------------------------------------------------------------------
-- A: begin kao service_role
-- ---------------------------------------------------------------------------
create temp table r (k text primary key, v jsonb);
grant all on r to service_role;
set local role service_role;
insert into r values ('begin1', public.academic_account_deletion_begin('aaaaaaaa-0000-0000-0000-000000000001'));
reset role;
select pg_temp.assert_eq((select v->>'status' from r where k = 'begin1'), 'storage_pending', 'service_role poziva begin');
select pg_temp.assert_eq((select jsonb_array_length(v->'storage_objects')::text from r where k = 'begin1'), '5', 'begin vraca tocno 5 objekata korisnika A (manifesti, projekt, repair, garancija; bez B i bez corpusa)');
select pg_temp.assert_eq((select status from public.agent_runs where run_id = 'aaaaaaaa-2222-0000-0000-000000000001'), 'cancelled', 'begin otkazuje aktivni run');
select pg_temp.assert_eq((select count(*)::text from public.agent_payload_manifests where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and deleted_at is null), '0', 'begin tombstonea manifeste');
select pg_temp.assert_eq((select (deleted_at is not null)::text from public.academic_projects where id = 'aaaaaaaa-1111-0000-0000-000000000001'), 'true', 'begin meko brise projekt');
select pg_temp.assert_eq((select status from public.agent_runs where run_id = 'bbbbbbbb-2222-0000-0000-000000000002'), 'running', 'run korisnika B netaknut');

insert into r values ('begin2', public.academic_account_deletion_begin('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'deletion_id' from r where k = 'begin2'), (select v->>'deletion_id' from r where k = 'begin1'), 'ponovljeni begin vraca isti deletion_id');
select pg_temp.assert_eq((select v->>'replayed' from r where k = 'begin2'), 'true', 'ponovljeni begin je replay');

-- ---------------------------------------------------------------------------
-- A: finalize odbija dok Storage nije prazan
-- ---------------------------------------------------------------------------
insert into r values ('fin1', public.academic_account_deletion_finalize('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'status' || '/' || (v->>'remaining_objects') from r where k = 'fin1'), 'storage_pending/5', 'finalize odbija dok ima objekata');
select pg_temp.assert_eq((select count(*)::text from public.academic_projects where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '1', 'odbijeni finalize ne brise nista');
select pg_temp.assert_eq((select count(*)::text from public.billing_retention_archive), '0', 'odbijeni finalize ne arhivira');

-- Djelomicno brisanje Storagea (pao jedan delete) i dalje nije uspjeh.
delete from storage.objects where name = 'aaaaaaaa-0000-0000-0000-000000000001/doc.docx';
insert into r values ('fin2', public.academic_account_deletion_finalize('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'remaining_objects' from r where k = 'fin2'), '4', 'djelomicno obrisan Storage i dalje odbijen');

-- Ostatak (Storage API) obrisan.
delete from storage.objects where name like 'aaaaaaaa-0000-0000-0000-000000000001/%';
insert into r values ('fin3', public.academic_account_deletion_finalize('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'status' from r where k = 'fin3'), 'ready_for_identity_deletion', 'finalize uspijeva kad je Storage prazan');
select pg_temp.assert_eq((select count(*)::text from public.academic_projects where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '0', 'projekti A obrisani');
select pg_temp.assert_eq((select count(*)::text from public.katedra_project_state where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  || (select count(*)::text from public.completion_lekta_handoff_tokens)
  || (select count(*)::text from public.katedra_projects)
  || (select count(*)::text from public.agent_payload_manifests)
  || (select count(*)::text from public.katedra_wallets where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '00000', 'stanje, predaje, katedra_projects, manifesti i novcanik A obrisani');
select pg_temp.assert_eq(
  (select string_agg(source_table, ',' order by source_table) from public.billing_retention_archive),
  'checkout_consents,entitlements,guarantee_claims,katedra_billing_attempts,katedra_project_locks,katedra_topups,katedra_usage,katedra_wallets,manual_orders',
  'arhiva ima 9 zapisa naplate (samo settled pokusaj)');
select pg_temp.assert_eq(
  (select count(*)::text from public.billing_retention_archive
    where payload::text like '%aaaaaaaa-0000-0000-0000-000000000001%' or payload::text like '%Tajn%'
       or source_key like '%aaaaaaaa-0000-0000-0000-000000000001%'),
  '0', 'arhiva nema user_id, naslov ni temu');
select pg_temp.assert_eq((select payload->>'order_id' from public.billing_retention_archive where source_table = 'entitlements'), 'ord_A', 'arhiva cuva vezu na uplatu');
-- Retencija pod SAMOM 0212 (prije 0213): dogadaj + 1 godina za svaki izvor. 0213 isprave nize
-- produljuje na zakonski rok, pa ova tvrdnja dokazuje i da 0213 ima sto popraviti.
select pg_temp.assert_eq(
  (select count(*)::text from public.billing_retention_archive
    where occurred_at is null or retain_until > (occurred_at + interval '1 year')::date),
  '0', 'arhiva naplate cuva najvise 1 godinu');
select pg_temp.assert_eq((select (academic_project_id is null)::text from public.entitlements where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'true', 'entitlement ostaje do brisanja identiteta, bez projekta');
select pg_temp.assert_eq((select count(*)::text from public.academic_projects where user_id = 'bbbbbbbb-0000-0000-0000-000000000002')
  || (select count(*)::text from storage.objects where name like 'bbbbbbbb%')
  || (select balance::text from public.katedra_wallets where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'),
  '117', 'podaci korisnika B netaknuti');

select pg_temp.assert_eq((select count(*)::text from public.repair_inflight where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  || (select count(*)::text from public.repair_attempt_log where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  || (select count(*)::text from public.repair_attempt_log), '001', 'repair_inflight i repair_attempt_log A obrisani (bez FK), B ostaje');
insert into r values ('fin4', public.academic_account_deletion_finalize('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'replayed' from r where k = 'fin4'), 'true', 'ponovljeni finalize je replay');
select pg_temp.assert_eq((select count(*)::text from public.billing_retention_archive), '9', 'ponovljeni finalize ne duplicira arhivu');

-- ---------------------------------------------------------------------------
-- A: complete tek nakon brisanja identiteta
-- ---------------------------------------------------------------------------
insert into r values ('c1', public.academic_account_deletion_complete('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'status' from r where k = 'c1'), 'identity_pending', 'complete ceka brisanje identiteta');

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';  -- auth.admin.deleteUser
insert into r values ('c2', public.academic_account_deletion_complete('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'status' from r where k = 'c2'), 'completed', 'complete nakon brisanja identiteta');
select pg_temp.assert_eq((select count(*)::text from public.billing_retention_archive), '9', 'arhiva prezivi brisanje identiteta');
select pg_temp.assert_eq((select status from public.academic_account_deletions), 'completed', 'revizijski zapis completed');
select pg_temp.assert_eq((select (to_jsonb(d)::text like '%aaaaaaaa-0000%')::text from public.academic_account_deletions d), 'false', 'revizijski zapis nema user_id');

insert into r values ('c3', public.academic_account_deletion_complete('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'replayed' from r where k = 'c3'), 'true', 'ponovljeni complete je replay');
insert into r values ('b3', public.academic_account_deletion_begin('aaaaaaaa-0000-0000-0000-000000000001'));
select pg_temp.assert_eq((select v->>'status' || '/' || (v->>'replayed') from r where k = 'b3'), 'completed/true', 'begin nakon zavrsetka vraca pohranjeni ishod');

-- ---------------------------------------------------------------------------
-- C: ostatak u tablici bez FK (katalog) rusi finalize i ne ostavlja polovicno stanje
-- ---------------------------------------------------------------------------
select public.academic_account_deletion_begin('cccccccc-0000-0000-0000-000000000003');
do $$
declare v_msg text := 'nije palo'; v_det text;
begin
  begin
    perform public.academic_account_deletion_finalize('cccccccc-0000-0000-0000-000000000003');
  exception when others then
    v_msg := sqlerrm;
    get stacked diagnostics v_det = pg_exception_detail;
  end;
  perform pg_temp.assert_eq(v_msg, 'Academic Suite podaci nisu u potpunosti obrisani', 'ostatak iz kataloga rusi finalize');
  -- Oblik popisa ostatka je dio ugovora prema Katedri: ime tablice bez sheme.
  perform pg_temp.assert_eq(v_det, 'academic_extra_notes.user_id', 'ostatak se javlja kao tablica.stupac bez sheme');
end $$;
select pg_temp.assert_eq((select count(*)::text from public.academic_projects where user_id = 'cccccccc-0000-0000-0000-000000000003'), '1', 'pali finalize vraca brisanje projekta');
select pg_temp.assert_eq((select status from public.academic_account_deletions d
  where d.subject_ref = public.academic_account_subject_ref('cccccccc-0000-0000-0000-000000000003')), 'storage_pending', 'pali finalize ne mijenja status');

-- ===========================================================================
-- 0213: rokovi arhive po zakonu (isprave o placanju 31.12. + 11 g., ostalo + 1 g.) i ciscenje
-- ===========================================================================
-- Redak koji je 0212 (ili rucni upis) ostavio s nedopustenim poljima u ispravi: 0213 ga mora popraviti.
insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
select d.deletion_id, 'entitlements', 'legacy-ent-1', '2020-05-01 08:00:00+00', '2021-05-01',
       '{"order_id":"ord_L","paid_amount_cents":1500,"consent_text":"Pristajem","user_email":"x@example.com","fingerprint":"abc"}'::jsonb
from public.academic_account_deletions d
where d.subject_ref = public.academic_account_subject_ref('aaaaaaaa-0000-0000-0000-000000000001');

-- Bez pg_crona 0213 mora pasti (55000), ne tiho proci bez ciscenja. Podtransakcija DO bloka ponistava ucinke.
\set mig0213 `cat supabase/migrations/0213_billing_retention_po_zakonu.sql`
select length(set_config('smoke.mig0213', :'mig0213', true)) > 0 as migracija_0213_ucitana;
do $$ begin
  execute current_setting('smoke.mig0213');
  raise exception 'FAIL 0213 je prosla bez pg_crona';
exception when sqlstate '55000' then
  raise notice 'ok: bez pg_crona 0213 pada';
end $$;

-- Stub pg_crona (isti kao repair-slot-per-user-smoke.sql): schedule uvijek daje novi jobid.
create schema cron;
create table cron.job (jobid bigserial primary key, schedule text not null, command text not null, jobname text unique);
create function cron.schedule(job_name text, schedule text, command text) returns bigint
language plpgsql as $$
declare v bigint;
begin
  delete from cron.job where jobname = job_name;
  insert into cron.job (schedule, command, jobname) values (schedule, command, job_name) returning jobid into v;
  return v;
end $$;
create function cron.unschedule(job_name text) returns boolean
language plpgsql as $$
begin
  delete from cron.job where jobname = job_name;
  if not found then raise exception 'could not find valid entry for job ''%''', job_name; end if;
  return true;
end $$;

\i supabase/migrations/0213_billing_retention_po_zakonu.sql
create temp table arhiva_prvi as select archive_id, ctid::text as c, retain_until, payload from public.billing_retention_archive;
create temp table cron_prvi as select jobid from cron.job where jobname = 'purge-billing-retention-archive';
-- Drugi prolaz: no-op (nijedan redak arhive se ne prepisuje, posao se ne dira).
\i supabase/migrations/0213_billing_retention_po_zakonu.sql
select pg_temp.assert_eq(
  (select count(*)::text from public.billing_retention_archive a join arhiva_prvi p using (archive_id)
    where a.ctid::text = p.c and a.retain_until = p.retain_until and a.payload = p.payload),
  (select count(*)::text from public.billing_retention_archive), 'drugi prolaz 0213 ne prepisuje nijedan redak arhive');
select pg_temp.assert_eq((select jobid::text from cron.job where jobname = 'purge-billing-retention-archive'),
  (select jobid::text from cron_prvi), 'drugi prolaz 0213 ne dira posao ciscenja');
select pg_temp.assert_eq((select schedule || ' | ' || command from cron.job where jobname = 'purge-billing-retention-archive'),
  '50 3 * * * | select public.billing_retention_purge_expired();', 'ciscenje arhive zakazano dnevno');

-- Rokovi postojecih redaka A (arhivirani pod 0212, popravljeni u 0213).
select pg_temp.assert_eq(
  (select string_agg(source_table || '=' || retain_until::text, ',' order by source_table, source_key)
     from public.billing_retention_archive where source_table in ('entitlements', 'manual_orders', 'katedra_topups')),
  'entitlements=2037-12-31,entitlements=2031-12-31,katedra_topups=2038-12-31,manual_orders=2036-12-31',
  'isprave o placanju: 31.12. godine dogadaja (Europe/Zagreb) + 11 godina');
select pg_temp.assert_eq(
  (select count(*)::text || '/' || count(*) filter (
      where retain_until = ((occurred_at at time zone 'UTC') + interval '1 year')::date)::text
     from public.billing_retention_archive where source_table not in ('entitlements', 'manual_orders', 'katedra_topups')),
  '6/6', 'ostali zapisi: dogadaj + 1 godina');
select pg_temp.assert_eq(
  (select count(*)::text from public.billing_retention_archive a, jsonb_object_keys(a.payload) k
    where k <> all (public.billing_retention_payment_fields(a.source_table))),
  '0', 'payload isprave nosi samo polja isprave');
select pg_temp.assert_eq((select payload::text from public.billing_retention_archive where source_key = 'legacy-ent-1'),
  '{"order_id": "ord_L", "paid_amount_cents": 1500}', 'postojeca isprava ocisceno od consent_text i ostalih polja');
select pg_temp.assert_eq((select payload->>'paid_amount_cents' || '/' || (payload->>'order_id') from public.billing_retention_archive where source_table = 'entitlements' and source_key <> 'legacy-ent-1'),
  '4900/ord_A', 'isprava cuva iznos i vezu na uplatu');
select pg_temp.assert_eq((select payload->>'consent_text' from public.billing_retention_archive where source_table = 'checkout_consents'),
  'Pristajem', 'pristanak (nije isprava) ostaje 1 godinu s tekstom');

-- Okidac vrijedi i za izmjenu: rok se ne moze rucno produljiti.
update public.billing_retention_archive set retain_until = '2099-01-01' where source_table = 'checkout_consents';
select pg_temp.assert_eq((select retain_until::text from public.billing_retention_archive where source_table = 'checkout_consents'),
  '2027-03-15', 'rucno produljenje roka se ponistava');

-- Novo brisanje NAKON 0213: finalize iz 0212 dobiva nova pravila kroz okidac.
insert into auth.users values ('eeeeeeee-0000-0000-0000-000000000005');
insert into public.entitlements (user_id, product_id, order_id, provider, status, work_type, paid_amount_cents, created_at) values
  ('eeeeeeee-0000-0000-0000-000000000005', 'repair', 'ord_E', 'stripe', 'refunded', 'seminarski', 1900, '2024-02-10 09:00:00+00');
insert into public.checkout_consents (user_id, product_id, consent_text, terms_version, created_at) values
  ('eeeeeeee-0000-0000-0000-000000000005', 'repair', 'Pristajem E', 'v3', '2024-02-10 09:00:00+00');
select pg_temp.assert_eq(public.academic_account_deletion_begin('eeeeeeee-0000-0000-0000-000000000005')->>'status', 'storage_pending', 'begin E');
select pg_temp.assert_eq(public.academic_account_deletion_finalize('eeeeeeee-0000-0000-0000-000000000005')->>'status', 'ready_for_identity_deletion', 'finalize E');
select pg_temp.assert_eq(
  (select string_agg(source_table || '=' || retain_until::text, ',' order by source_table)
     from public.billing_retention_archive where payload::text like '%E"%' or source_key in (
       select a.source_key from public.billing_retention_archive a where a.payload->>'order_id' = 'ord_E')),
  'checkout_consents=2025-02-10,entitlements=2035-12-31', 'finalize nakon 0213: isprava + 11 g., pristanak + 1 g.');

-- Ciscenje: tri strazara upisana mimo okidaca (kao da su zatecena): istekao jucer, istjece danas, sutra.
alter table public.billing_retention_archive disable trigger billing_retention_archive_policy;
insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
select d.deletion_id, 'checkout_consents', s.k, now(), s.r, '{}'::jsonb
from public.academic_account_deletions d
cross join (values ('strazar-jucer', current_date - 1), ('strazar-danas', current_date), ('strazar-sutra', current_date + 1)) s(k, r)
where d.subject_ref = public.academic_account_subject_ref('aaaaaaaa-0000-0000-0000-000000000001');
alter table public.billing_retention_archive enable trigger billing_retention_archive_policy;
create temp table prije_ciscenja as
  select (select count(*) from public.billing_retention_archive where retain_until < current_date) as istekli,
         (select count(*) from public.billing_retention_archive where retain_until >= current_date) as zivi;
grant select on prije_ciscenja to service_role;
set local role service_role;
insert into r values ('purge1', to_jsonb(public.billing_retention_purge_expired()));
reset role;
select pg_temp.assert_eq((select v::text from r where k = 'purge1'), (select istekli::text from prije_ciscenja), 'purge vraca broj obrisanih (samo istekli)');
select pg_temp.assert_eq((select count(*)::text from public.billing_retention_archive where retain_until < current_date)
  || '/' || (select (count(*) = (select zivi from prije_ciscenja))::text from public.billing_retention_archive)
  || '/' || (select string_agg(source_key, ',' order by source_key) from public.billing_retention_archive where source_key like 'strazar-%'),
  '0/true/strazar-danas,strazar-sutra', 'purge brise samo istekle (danas jos vrijedi)');
select pg_temp.assert_eq(public.billing_retention_purge_expired()::text, '0', 'drugi purge je no-op');

-- Prava i sigurnost 0213.
select pg_temp.assert_eq(has_function_privilege('authenticated', 'public.billing_retention_purge_expired()', 'execute')::text
  || has_function_privilege('anon', 'public.billing_retention_purge_expired()', 'execute')::text
  || has_function_privilege('service_role', 'public.billing_retention_purge_expired()', 'execute')::text,
  'falsefalsetrue', 'purge smije zvati samo service_role');
select pg_temp.assert_eq(
  (select string_agg(p.proname || '=' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text, ',' order by p.proname)
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'billing\_retention\_%'),
  'billing_retention_archive_policy=postgres:false,billing_retention_payload=postgres:false,billing_retention_payment_fields=postgres:false,billing_retention_purge_expired=postgres:true,billing_retention_retain_until=postgres:false',
  'funkcije 0213: vlasnik postgres, SECURITY DEFINER samo purge');
select pg_temp.assert_eq(
  (select count(*)::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like 'billing\_retention\_%'
       and p.proconfig is distinct from array['search_path=""']),
  '0', 'funkcije 0213 imaju prazan search_path');
select pg_temp.assert_eq(
  (select count(*)::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like 'billing\_retention\_%'
       and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  '0', 'klijentske uloge nemaju execute ni na jednu funkciju 0213');

rollback;
\echo 'academic-account-deletion-smoke: SVE TVRDNJE PROSLE'
