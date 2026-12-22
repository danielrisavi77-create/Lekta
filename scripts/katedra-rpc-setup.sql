-- Postavka za katedra-rpc-smoke.sql na golom postgres:16: glumi se samo ono sto daje Supabase (auth,
-- storage, uloge) i osnovne tablice s istim FK akcijama; sve ostalo su STVARNE migracije.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
-- Kao Supabase: sve novo u public dobiva prava za sve tri uloge, pa revoke u migraciji mora stvarno raditi.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create schema auth;
create table auth.users (id uuid primary key, email text, is_anonymous boolean not null default false);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz not null default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on all tables in schema storage to authenticated, service_role;

create table public.academic_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_client_project_id text,
  work_type text not null, topic text, deleted_at timestamptz, purge_after timestamptz, updated_at timestamptz not null default now()
);
create table public.products (
  id text primary key, kind text, audience text, work_type text, slots_total int, slot_window_days int,
  purchase_window_days int, price_eur numeric, sort int
);
create table public.pricing_changelog (product_id text, change_type text, new_value text, note text);
create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  work_type text not null, slots_total int not null, status text not null default 'active',
  order_id text not null, provider text not null, created_at timestamptz not null default now(),
  purchase_expires_at timestamptz not null, product_id text references public.products(id),
  academic_project_id uuid references public.academic_projects(id) on delete set null,
  unique (provider, order_id)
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
create table public.katedra_projects (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, project_id text
);
-- Tijelo iz 0035 (ta migracija trazi cijelu osnovnu shemu, pa se ovdje ne ucitava cijela).
create function public.katedra_grant(p_user uuid, p_tokens bigint, p_session text, p_amount numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_balance bigint;
begin
  insert into public.katedra_topups(user_id, stripe_session_id, tokens, amount_eur)
  values (p_user, p_session, p_tokens, p_amount) on conflict (stripe_session_id) do nothing;
  if not found then
    select balance into v_balance from public.katedra_wallets where user_id = p_user;
    return coalesce(v_balance, 0);
  end if;
  insert into public.katedra_wallets(user_id, balance) values (p_user, p_tokens)
  on conflict (user_id) do update set balance = public.katedra_wallets.balance + excluded.balance, updated_at = now()
  returning balance into v_balance;
  return v_balance;
end $$;
revoke all on function public.katedra_grant(uuid, bigint, text, numeric) from public, anon, authenticated;
create table public.katedra_manuscript_sync (user_id uuid, project_key text);
-- Tablice koje cita arhiva u finalize (0212).
create table public.manual_orders (id uuid primary key default gen_random_uuid(), user_id uuid);
create table public.checkout_consents (id uuid primary key default gen_random_uuid(), user_id uuid);
create table public.guarantee_claims (id uuid primary key default gen_random_uuid(), user_id uuid, status text);

\i supabase/migrations/0067_agentic_run_contract.sql
\i supabase/migrations/0068_katedra_billing_v2.sql
\i supabase/migrations/0069_attach_agent_payloads.sql
\i supabase/migrations/0070_attach_agent_payloads_reuse_terminal.sql
\i supabase/migrations/0071_katedra_pass_products.sql
\i supabase/migrations/0072_harden_katedra_agent_scope.sql
\i supabase/migrations/0073_harden_katedra_agent_resume_scope.sql
\i supabase/migrations/0074_atomic_project_lock_idempotency.sql
\i supabase/migrations/0075_agent_run_initialization_readiness.sql
\i supabase/migrations/0076_stale_agent_run_recovery.sql
\i supabase/migrations/0077_agent_payload_tombstone.sql
\i supabase/migrations/0078_harden_agent_run_lifecycle.sql
\i supabase/migrations/0079_fix_billing_daily_ceiling.sql
\i supabase/migrations/0080_list_active_agent_payloads.sql
\i supabase/migrations/0081_harden_create_and_register_scope.sql
\i supabase/migrations/0082_replace_agent_payloads_for_run.sql
\i supabase/migrations/0083_billing_pending_marker.sql
\i supabase/migrations/0084_revoke_legacy_agent_payload_attach.sql
\i supabase/migrations/0085_guard_locked_project_mutations.sql
\i supabase/migrations/0212_academic_account_deletion.sql
\i supabase/migrations/0216_katedra_pass_specijalisticki_doktorski.sql

-- Zateceno stanje (golden): uz oblik postavki koji daje noviji PostgREST service_role je odbijen.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$ begin
  perform public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'golden', 1);
  raise exception 'GOLDEN: prije 0218 poziv je morao pasti';
exception when insufficient_privilege then raise notice 'ok: golden, prije 0218 service_role dobije 42501';
end $$;
