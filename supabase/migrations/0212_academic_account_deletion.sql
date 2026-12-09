-- 0212: ugovor brisanja Academic Suite racuna i ciscenja podataka (Katedra #24).
--
-- ZASTO. Katedrin `POST /api/account/delete` namjerno pada zatvoreno dok kanonska baza (Lekta) ne
-- ponudi brisanje s dokazom. Brisanje auth racuna samo po sebi nije dovoljno ni sigurno:
--   1. Storage objekti (privremeni materijali, datoteke projekta) ne nestaju kaskadom iz baze;
--      SQL ih ne moze obrisati, to radi Storage API, pa baza mora ODBITI uspjeh dok ih ima.
--   2. Gotovo sve tablice naplate (entitlements, manual_orders, katedra_topups, ...) imaju
--      `references auth.users on delete cascade`. Brisanje identiteta bi tiho izbrisalo i zapise
--      koje zakon trazi da cuvamo. Zato se prije brisanja kopiraju u arhivu BEZ user_id-a.
--
-- TOK (sve tri funkcije su idempotentne i smije ih zvati samo service_role):
--   a) academic_account_deletion_begin(uid): otkazuje aktivne agentske runove, tombstonea sve
--      manifeste, meko brise projekte (RLS ih odmah skriva) i vraca popis Storage objekata koje
--      pozivatelj mora obrisati. Ponovljeni poziv vraca isti deletion_id i svjez popis.
--   b) pozivatelj brise te objekte kroz Storage API.
--   c) academic_account_deletion_finalize(uid): ako u storage.objects jos postoji ijedan objekt
--      korisnika vraca storage_pending i NE brise nista. Inace arhivira zapise naplate, brise
--      Academic Suite podatke (kaskada iz academic_projects i korisnicke katedra_* tablice) i
--      provjerava iz kataloga da nijedna academic_/katedra_/agent_/completion_ tablica vise nema
--      redak korisnika. Status postaje ready_for_identity_deletion.
--   d) pozivatelj brise identitet (auth.admin.deleteUser, ukida i sesije).
--   e) academic_account_deletion_complete(uid): uspjeh samo ako auth.users vise nema redak,
--      Storage je prazan i nijedna public tablica (katalog: stupac user_id i svi FK na auth.users)
--      ne drzi korisnika. Tek tada status completed.
--
-- REVIZIJA. academic_account_deletions cuva samo subject_ref = sha256(user_id), statuse, vremena i
-- brojeve. Nema FK na auth.users, pa zapis prezivi brisanje identiteta i ponovljeni poziv nakon
-- toga vraca pohranjeni ishod umjesto greske.
--
-- Idempotentno: `create table/index if not exists`, `create or replace function`, a revoke, grant,
-- comment i enable row level security mogu se ponoviti.
--
-- SIGURNOST. Sve funkcije imaju `set search_path = ''`: svaki objekt je potpuno kvalificiran
-- (public.*, auth.*, storage.*), a ugradene funkcije dolaze iz pg_catalog.

-- ---------------------------------------------------------------------------
-- 1. Revizijski zapis brisanja (bez osobnih podataka)
-- ---------------------------------------------------------------------------

create table if not exists public.academic_account_deletions (
  deletion_id        uuid primary key default gen_random_uuid(),
  subject_ref        text not null unique check (subject_ref ~ '^[0-9a-f]{64}$'),
  status             text not null check (status in (
    'storage_pending', 'ready_for_identity_deletion', 'completed'
  )),
  requested_at       timestamptz not null default now(),
  data_deleted_at    timestamptz,
  completed_at       timestamptz,
  attempts           integer not null default 1 check (attempts >= 1),
  evidence           jsonb not null default '{}'::jsonb,
  updated_at         timestamptz not null default now()
);

alter table public.academic_account_deletions enable row level security;
revoke all on table public.academic_account_deletions from public, anon, authenticated;
grant select on table public.academic_account_deletions to service_role;

comment on table public.academic_account_deletions is
  'Revizija brisanja Academic Suite racuna (Katedra #24). subject_ref = sha256(user_id); bez FK na auth.users, bez osobnih podataka.';

-- ---------------------------------------------------------------------------
-- 2. Arhiva zapisa naplate koje zakon trazi da cuvamo (pseudonimizirano)
-- ---------------------------------------------------------------------------
-- Nema user_id, emaila, naslova ni teme rada. Veza na osobu ostaje samo preko vanjskog
-- identifikatora placanja (order_id, stripe_session_id, payment_id) kod providera, sto je
-- pseudonimizacija, ne anonimizacija; to je svjesno, jer racun bez veze na uplatu nije dokaz.

create table if not exists public.billing_retention_archive (
  archive_id    uuid primary key default gen_random_uuid(),
  deletion_id   uuid not null references public.academic_account_deletions(deletion_id) on delete restrict,
  source_table  text not null,
  source_key    text not null,
  occurred_at   timestamptz,
  retain_until  date not null,
  payload       jsonb not null,
  archived_at   timestamptz not null default now(),
  unique (source_table, source_key)
);

create index if not exists billing_retention_archive_deletion_idx
  on public.billing_retention_archive (deletion_id);
create index if not exists billing_retention_archive_retain_idx
  on public.billing_retention_archive (retain_until);

alter table public.billing_retention_archive enable row level security;
revoke all on table public.billing_retention_archive from public, anon, authenticated;
grant select on table public.billing_retention_archive to service_role;

comment on table public.billing_retention_archive is
  'Zapisi naplate sacuvani pri brisanju racuna (Katedra #24). Bez user_id; retain_until = dogadaj + najvise 1 godina (odluka vlasnika 2026-12-09).';

-- ---------------------------------------------------------------------------
-- 3. Pomocne funkcije (interne, bez prava za klijente)
-- ---------------------------------------------------------------------------

create or replace function public.academic_account_subject_ref(p_user_id uuid)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select encode(sha256(convert_to(p_user_id::text, 'UTF8')), 'hex')
$$;

revoke all on function public.academic_account_subject_ref(uuid) from public, anon, authenticated;
alter function public.academic_account_subject_ref(uuid) owner to postgres;

-- Istina o Storageu je storage.objects, ne tvrdnja pozivatelja. Obuhvat: sve pod prefiksom
-- korisnika (`<uid>/...`) u Academic Suite bucketima i u Lektinim bucketima `repair` i
-- `guarantee-evidence` (redci repair_jobs i guarantee_claims nestaju kaskadom iz auth.users, pa
-- bi njihovi objekti inace ostali bez vlasnika), plus svaka putanja iz korisnikovih manifesta.
create or replace function public.academic_account_storage_objects(p_user_id uuid)
returns table (bucket_id text, object_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id::text, o.name::text
  from storage.objects o
  where p_user_id is not null
    and (
      (o.bucket_id in ('katedra-temporary-materials', 'academic-project-files', 'repair', 'guarantee-evidence')
        and o.name like p_user_id::text || '/%')
      or exists (
        select 1 from public.agent_payload_manifests m
        where m.user_id = p_user_id
          and m.storage_bucket = o.bucket_id
          and o.name in (m.storage_path, m.manifest_path)
      )
    )
$$;

revoke all on function public.academic_account_storage_objects(uuid) from public, anon, authenticated;
alter function public.academic_account_storage_objects(uuid) owner to postgres;

-- Neporavnana naplata: rezervacija ili pokusaj bez konacnog ishoda. Brisanje tada staje,
-- jer bi arhiva inace sacuvala nedovrsen zapis kao da je konacan.
create or replace function public.academic_account_unreconciled_billing(p_user_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.katedra_billing_attempts a
      where a.user_id = p_user_id and a.status in ('reserved', 'pending_reconciliation'))
    + (select count(*) from public.katedra_request_reservations r
      where r.user_id = p_user_id and r.status = 'reserved')
$$;

revoke all on function public.academic_account_unreconciled_billing(uuid) from public, anon, authenticated;
alter function public.academic_account_unreconciled_billing(uuid) owner to postgres;

-- Racuni koje se ne smije brisati automatski (odluka vlasnika): administrator, partner (poslovni
-- subjekt s OIB-om) i otvoren garancijski zahtjev (moguc povrat novca). Brisanje tada staje s
-- razlogom manual_review_required. to_regclass: tablica koje nema u nekoj bazi ne rusi provjeru.
create or replace function public.academic_account_manual_review(p_user_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_found text[] := array[]::text[];
  v_hit boolean;
begin
  if to_regclass('public.admin_users') is not null then
    execute 'select exists (select 1 from public.admin_users t where t.user_id = $1)' into v_hit using p_user_id;
    if v_hit then v_found := v_found || 'admin_users'::text; end if;
  end if;
  if to_regclass('public.partner_accounts') is not null then
    execute 'select exists (select 1 from public.partner_accounts t where t.user_id = $1)' into v_hit using p_user_id;
    if v_hit then v_found := v_found || 'partner_accounts'::text; end if;
  end if;
  if to_regclass('public.guarantee_claims') is not null then
    execute 'select exists (select 1 from public.guarantee_claims t where t.user_id = $1 and t.status = ''pending'')'
      into v_hit using p_user_id;
    if v_hit then v_found := v_found || 'guarantee_claims:pending'::text; end if;
  end if;
  return v_found;
end $$;

revoke all on function public.academic_account_manual_review(uuid) from public, anon, authenticated;
alter function public.academic_account_manual_review(uuid) owner to postgres;

-- Popis "tablica.stupac" u kojima korisnik jos ima redak. Citano iz zivog kataloga pri svakom
-- pozivu (isti razlog kao 0099): nova tablica, ukljucujuci Katedrine iz raspona 0104 do 0199
-- koje ovaj repo ne vidi, automatski ulazi u provjeru.
--   p_scope = 'academic': tablice academic_%, katedra_%, agent_%, completion_% i lekta_checks
--                         sa stupcem user_id tipa uuid (prije brisanja identiteta).
--   p_scope = 'all':      sve public tablice sa stupcem user_id tipa uuid i svi stupci s FK
--                         na auth.users (nakon brisanja identiteta).
create or replace function public.academic_account_residual_tables(p_user_id uuid, p_scope text)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ref record;
  hit boolean;
  found_in text[] := array[]::text[];
begin
  if p_user_id is null or p_scope not in ('academic', 'all') then
    raise exception 'academic_account_residual_tables: neispravan ulaz' using errcode = '22023';
  end if;

  for ref in
    -- tbl je za upit (uz prazan search_path regclass::text je s shemom), tbl_ime za izvjestaj
    -- (ime bez sheme, isti oblik kao prije praznog search_patha).
    select distinct c.oid::regclass::text as tbl, quote_ident(c.relname) as tbl_ime,
           c.relname::text as relname, a.attname::text as col
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p')
      and (
        (a.attname = 'user_id' and a.atttypid = 'uuid'::regtype)
        or (p_scope = 'all' and exists (
          select 1 from pg_constraint k
          where k.contype = 'f'
            and k.conrelid = c.oid
            and k.confrelid = 'auth.users'::regclass
            and a.attnum = any (k.conkey)
        ))
      )
    order by 2, 4
  loop
    if p_scope = 'academic' and not (
      ref.relname like 'academic\_%' or ref.relname like 'katedra\_%'
      or ref.relname like 'agent\_%' or ref.relname like 'completion\_%'
      or ref.relname = 'lekta_checks'
    ) then
      continue;
    end if;
    execute format('select exists (select 1 from %s t where t.%I = $1)', ref.tbl, ref.col)
      into hit using p_user_id;
    if hit then
      found_in := found_in || (ref.tbl_ime || '.' || ref.col);
    end if;
  end loop;

  return found_in;
end $$;

revoke all on function public.academic_account_residual_tables(uuid, text) from public, anon, authenticated;
alter function public.academic_account_residual_tables(uuid, text) owner to postgres;

-- ---------------------------------------------------------------------------
-- 4. a) begin
-- ---------------------------------------------------------------------------

create or replace function public.academic_account_deletion_begin(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text;
  v_row public.academic_account_deletions%rowtype;
  v_existing boolean;
  v_unreconciled bigint;
  v_runs bigint;
  v_manifests bigint;
  v_projects bigint;
  v_objects jsonb;
  v_review text[];
  v_now timestamptz := now();
begin
  if p_user_id is null then
    raise exception 'p_user_id je obavezan' using errcode = '22004';
  end if;
  v_ref := public.academic_account_subject_ref(p_user_id);
  perform pg_advisory_xact_lock(hashtextextended('academic_account_deletion:' || v_ref, 0));

  select * into v_row from public.academic_account_deletions d
  where d.subject_ref = v_ref for update;
  v_existing := found;

  if v_existing and v_row.status <> 'storage_pending' then
    return jsonb_build_object(
      'deletion_id', v_row.deletion_id, 'status', v_row.status,
      'storage_objects', '[]'::jsonb, 'replayed', true);
  end if;

  if not v_existing and not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'Racun ne postoji' using errcode = 'P0002';
  end if;

  v_unreconciled := public.academic_account_unreconciled_billing(p_user_id);
  if v_unreconciled > 0 then
    return jsonb_build_object(
      'deletion_id', v_row.deletion_id, 'status', 'blocked',
      'reason', 'billing_unreconciled', 'unreconciled', v_unreconciled);
  end if;

  v_review := public.academic_account_manual_review(p_user_id);
  if cardinality(v_review) > 0 then
    return jsonb_build_object(
      'deletion_id', v_row.deletion_id, 'status', 'blocked',
      'reason', 'manual_review_required', 'tables', to_jsonb(v_review));
  end if;

  update public.agent_runs r
  set status = 'cancelled', cancelled_at = coalesce(r.cancelled_at, v_now), updated_at = v_now
  where r.user_id = p_user_id and r.status in ('initializing', 'pending', 'running', 'paused');
  get diagnostics v_runs = row_count;

  update public.agent_payload_manifests m
  set deleted_at = v_now, updated_at = v_now
  where m.user_id = p_user_id and m.deleted_at is null;
  get diagnostics v_manifests = row_count;

  update public.academic_projects p
  set deleted_at = v_now, purge_after = v_now, updated_at = v_now
  where p.user_id = p_user_id and p.deleted_at is null;
  get diagnostics v_projects = row_count;

  if v_existing then
    update public.academic_account_deletions d
    set attempts = d.attempts + 1, updated_at = v_now
    where d.deletion_id = v_row.deletion_id
    returning * into v_row;
  else
    insert into public.academic_account_deletions (subject_ref, status, requested_at, evidence)
    values (v_ref, 'storage_pending', v_now, jsonb_build_object('begin', jsonb_build_object(
      'cancelled_runs', v_runs, 'tombstoned_manifests', v_manifests,
      'soft_deleted_projects', v_projects)))
    returning * into v_row;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('bucket', s.bucket_id, 'path', s.object_name)
                            order by s.bucket_id, s.object_name), '[]'::jsonb)
  into v_objects
  from public.academic_account_storage_objects(p_user_id) s;

  return jsonb_build_object(
    'deletion_id', v_row.deletion_id, 'status', 'storage_pending',
    'storage_objects', v_objects, 'replayed', v_existing);
end $$;

-- ---------------------------------------------------------------------------
-- 5. c) finalize
-- ---------------------------------------------------------------------------

create or replace function public.academic_account_deletion_finalize(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text;
  v_row public.academic_account_deletions%rowtype;
  v_remaining bigint;
  v_unreconciled bigint;
  v_archived bigint := 0;
  v_n bigint;
  v_projects bigint;
  v_residual text[];
  v_review text[];
  v_tbl text;
  v_now timestamptz := now();
begin
  if p_user_id is null then
    raise exception 'p_user_id je obavezan' using errcode = '22004';
  end if;
  v_ref := public.academic_account_subject_ref(p_user_id);
  perform pg_advisory_xact_lock(hashtextextended('academic_account_deletion:' || v_ref, 0));

  select * into v_row from public.academic_account_deletions d
  where d.subject_ref = v_ref for update;
  if not found then
    raise exception 'Brisanje nije zapoceto (prvo academic_account_deletion_begin)' using errcode = 'P0002';
  end if;
  if v_row.status <> 'storage_pending' then
    return jsonb_build_object('deletion_id', v_row.deletion_id, 'status', v_row.status, 'replayed', true);
  end if;

  -- DOKAZ STORAGEA: bez ovoga nema uspjeha (Katedra #24).
  select count(*) into v_remaining from public.academic_account_storage_objects(p_user_id);
  if v_remaining > 0 then
    update public.academic_account_deletions d
    set attempts = d.attempts + 1, updated_at = v_now
    where d.deletion_id = v_row.deletion_id;
    return jsonb_build_object(
      'deletion_id', v_row.deletion_id, 'status', 'storage_pending',
      'remaining_objects', v_remaining);
  end if;

  v_unreconciled := public.academic_account_unreconciled_billing(p_user_id);
  if v_unreconciled > 0 then
    return jsonb_build_object(
      'deletion_id', v_row.deletion_id, 'status', 'blocked',
      'reason', 'billing_unreconciled', 'unreconciled', v_unreconciled);
  end if;

  v_review := public.academic_account_manual_review(p_user_id);
  if cardinality(v_review) > 0 then
    return jsonb_build_object(
      'deletion_id', v_row.deletion_id, 'status', 'blocked',
      'reason', 'manual_review_required', 'tables', to_jsonb(v_review));
  end if;

  -- ARHIVA NAPLATE. to_jsonb(redak) i izricit popis kljuceva: stupac koji ne postoji daje NULL
  -- (jsonb_strip_nulls ga mice), a osobni stupci (user_id, tema, naslov) nikad ne ulaze.
  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'entitlements', s.j->>'id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'provider', s.j->'provider', 'order_id', s.j->'order_id', 'product_id', s.j->'product_id',
           'work_type', s.j->'work_type', 'status', s.j->'status',
           'paid_amount_cents', s.j->'paid_amount_cents', 'refunded_cents', s.j->'refunded_cents',
           'upgrade_order_id', s.j->'upgrade_order_id', 'upgrade_paid_cents', s.j->'upgrade_paid_cents',
           'upgraded_at', s.j->'upgraded_at', 'offer_code', s.j->'offer_code',
           'created_at', s.j->'created_at'))
  from (select to_jsonb(e) as j from public.entitlements e where e.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'manual_orders', s.j->>'id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'provider', s.j->'provider', 'order_id', s.j->'order_id', 'product_id', s.j->'product_id',
           'status', s.j->'status', 'created_at', s.j->'created_at'))
  from (select to_jsonb(o) as j from public.manual_orders o where o.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'checkout_consents', s.j->>'id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'product_id', s.j->'product_id', 'immediate_delivery', s.j->'immediate_delivery',
           'withdrawal_waived', s.j->'withdrawal_waived', 'consent_text', s.j->'consent_text',
           'terms_version', s.j->'terms_version', 'consented_at', s.j->'consented_at',
           'created_at', s.j->'created_at'))
  from (select to_jsonb(c) as j from public.checkout_consents c where c.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'katedra_topups', s.j->>'id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'stripe_session_id', s.j->'stripe_session_id', 'tokens', s.j->'tokens',
           'amount_eur', s.j->'amount_eur', 'created_at', s.j->'created_at'))
  from (select to_jsonb(t) as j from public.katedra_topups t where t.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'katedra_project_locks', s.j->>'lock_id', (s.j->>'locked_at')::timestamptz,
         ((s.j->>'locked_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'payment_id', s.j->'payment_id', 'product_key', s.j->'product_key',
           'work_type', s.j->'work_type', 'status', s.j->'status', 'locked_at', s.j->'locked_at'))
  from (select to_jsonb(l) as j from public.katedra_project_locks l where l.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'katedra_billing_attempts', s.j->>'request_id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'model', s.j->'model', 'input_tokens', s.j->'input_tokens', 'output_tokens', s.j->'output_tokens',
           'charged', s.j->'charged', 'status', s.j->'status', 'settled_at', s.j->'settled_at',
           'created_at', s.j->'created_at'))
  from (select to_jsonb(a) as j from public.katedra_billing_attempts a
        where a.user_id = p_user_id and a.status = 'settled') s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'katedra_usage', s.j->>'id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'model', s.j->'model', 'input_tokens', s.j->'input_tokens', 'output_tokens', s.j->'output_tokens',
           'charged', s.j->'charged', 'created_at', s.j->'created_at'))
  from (select to_jsonb(u) as j from public.katedra_usage u where u.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  -- Garancijski zahtjevi s ishodom (povrat novca): bez evidence_path i slobodnog teksta.
  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'guarantee_claims', s.j->>'id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'slot_id', s.j->'slot_id', 'rule_key', s.j->'rule_key', 'status', s.j->'status',
           'resolution', s.j->'resolution', 'created_at', s.j->'created_at', 'resolved_at', s.j->'resolved_at'))
  from (select to_jsonb(g) as j from public.guarantee_claims g where g.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  -- Novcanik: kljuc je user_id, pa source_key ide po brisanju (nikad po korisniku).
  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'katedra_wallets', v_row.deletion_id::text, v_now,
         (v_now + interval '1 year')::date,
         jsonb_build_object('balance_at_deletion', w.balance, 'updated_at', w.updated_at)
  from public.katedra_wallets w where w.user_id = p_user_id
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  -- BRISANJE. Kaskada iz academic_projects nosi stanje, rukopis, izvore, revizije, predaje
  -- (completion_lekta_handoff_tokens, lekta_checks), runove, manifeste, lockove i pokusaje
  -- naplate; entitlements i document_slots dobivaju academic_project_id = null.
  delete from public.katedra_projects k where k.user_id = p_user_id;
  delete from public.academic_projects p where p.user_id = p_user_id;
  get diagnostics v_projects = row_count;
  -- Sigurnosna mreza: svaka Academic Suite tablica s user_id brise se i izravno (redak bez projekta
  -- ili s projektom drugog vlasnika ne smije ostati). Roditelji prije djece; to_regclass preskace
  -- tablicu koje u nekoj bazi nema. repair_inflight i repair_attempt_log NEMAJU FK na auth.users,
  -- pa ih kaskada u koraku d) ne bi obrisala.
  foreach v_tbl in array array[
    'agent_payload_manifests', 'agent_runs', 'katedra_project_locks', 'katedra_billing_attempts',
    'katedra_request_reservations', 'katedra_usage', 'katedra_topups', 'katedra_wallets',
    'lekta_checks', 'completion_ai_usage', 'completion_lekta_handoff_tokens',
    'academic_documents', 'academic_document_sections', 'academic_section_revisions',
    'academic_sources', 'academic_source_chunks', 'academic_section_sources',
    'academic_ruleset_snapshots', 'academic_generation_runs', 'academic_audit_findings',
    'academic_audit_runs', 'academic_policy_attestations', 'academic_deletion_queue',
    'academic_demo_usage', 'repair_inflight', 'repair_attempt_log'
  ] loop
    if to_regclass('public.' || v_tbl) is not null then
      execute format('delete from public.%I where user_id = $1', v_tbl) using p_user_id;
    end if;
  end loop;

  -- DOKAZ IZ KATALOGA: ostatak u bilo kojoj Academic Suite tablici rusi cijelu transakciju.
  v_residual := public.academic_account_residual_tables(p_user_id, 'academic');
  if cardinality(v_residual) > 0 then
    raise exception 'Academic Suite podaci nisu u potpunosti obrisani'
      using errcode = 'P0001', detail = array_to_string(v_residual, ', ');
  end if;

  update public.academic_account_deletions d
  set status = 'ready_for_identity_deletion', data_deleted_at = v_now,
      attempts = d.attempts + 1, updated_at = v_now,
      evidence = d.evidence || jsonb_build_object('finalize', jsonb_build_object(
        'deleted_projects', v_projects, 'archived_billing_records', v_archived,
        'storage_objects_remaining', 0))
  where d.deletion_id = v_row.deletion_id
  returning * into v_row;

  return jsonb_build_object(
    'deletion_id', v_row.deletion_id, 'status', v_row.status,
    'deleted_projects', v_projects, 'archived_billing_records', v_archived);
end $$;

-- ---------------------------------------------------------------------------
-- 6. e) complete
-- ---------------------------------------------------------------------------

create or replace function public.academic_account_deletion_complete(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text;
  v_row public.academic_account_deletions%rowtype;
  v_remaining bigint;
  v_residual text[];
  v_now timestamptz := now();
begin
  if p_user_id is null then
    raise exception 'p_user_id je obavezan' using errcode = '22004';
  end if;
  v_ref := public.academic_account_subject_ref(p_user_id);
  perform pg_advisory_xact_lock(hashtextextended('academic_account_deletion:' || v_ref, 0));

  select * into v_row from public.academic_account_deletions d
  where d.subject_ref = v_ref for update;
  if not found then
    raise exception 'Brisanje nije zapoceto' using errcode = 'P0002';
  end if;
  if v_row.status = 'completed' then
    return jsonb_build_object('deletion_id', v_row.deletion_id, 'status', 'completed',
      'completed_at', v_row.completed_at, 'replayed', true);
  end if;
  if v_row.status <> 'ready_for_identity_deletion' then
    raise exception 'Prvo academic_account_deletion_finalize' using errcode = '55000';
  end if;

  if exists (select 1 from auth.users u where u.id = p_user_id) then
    return jsonb_build_object('deletion_id', v_row.deletion_id, 'status', 'identity_pending');
  end if;

  select count(*) into v_remaining from public.academic_account_storage_objects(p_user_id);
  if v_remaining > 0 then
    return jsonb_build_object('deletion_id', v_row.deletion_id, 'status', 'storage_pending',
      'remaining_objects', v_remaining);
  end if;

  v_residual := public.academic_account_residual_tables(p_user_id, 'all');
  if cardinality(v_residual) > 0 then
    return jsonb_build_object('deletion_id', v_row.deletion_id, 'status', 'residual_data',
      'tables', to_jsonb(v_residual));
  end if;

  update public.academic_account_deletions d
  set status = 'completed', completed_at = v_now, updated_at = v_now,
      evidence = d.evidence || jsonb_build_object('complete', jsonb_build_object(
        'identity_absent', true, 'storage_objects_remaining', 0, 'residual_tables', 0))
  where d.deletion_id = v_row.deletion_id
  returning * into v_row;

  return jsonb_build_object('deletion_id', v_row.deletion_id, 'status', 'completed',
    'completed_at', v_row.completed_at, 'replayed', false);
end $$;

-- ---------------------------------------------------------------------------
-- 7. Prava: samo service_role (Katedrin server), izricit vlasnik
-- ---------------------------------------------------------------------------

revoke all on function public.academic_account_deletion_begin(uuid) from public, anon, authenticated;
revoke all on function public.academic_account_deletion_finalize(uuid) from public, anon, authenticated;
revoke all on function public.academic_account_deletion_complete(uuid) from public, anon, authenticated;
alter function public.academic_account_deletion_begin(uuid) owner to postgres;
alter function public.academic_account_deletion_finalize(uuid) owner to postgres;
alter function public.academic_account_deletion_complete(uuid) owner to postgres;
grant execute on function public.academic_account_deletion_begin(uuid) to service_role;
grant execute on function public.academic_account_deletion_finalize(uuid) to service_role;
grant execute on function public.academic_account_deletion_complete(uuid) to service_role;
