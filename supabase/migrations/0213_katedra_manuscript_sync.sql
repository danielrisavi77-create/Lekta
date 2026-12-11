-- Katedra: sinkronizacija rukopisa medu uredajima (opt-in).
--
-- Rukopis je do sada zivio samo u pregledniku (IndexedDB). Ova tablica cuva JEDNU zadnju
-- kopiju rukopisa po (korisnik, projekt) samo za trajni racun koji je izricito ukljucio
-- sinkronizaciju (consent_version = 'manuscript-sync-v1'). Gost i anonimni racun ne sinkroniziraju.
--
-- Konkurentnost: optimisticna, po broju revizije. Klijent salje base_revision; ako se ne
-- poklapa s trenutnom, RPC vraca 'conflict' i zadnju kopiju, nista ne prepisuje.
-- Brisanje racuna: FK on delete cascade prema auth.users. Iskljucenje sinkronizacije ili
-- brisanje kopija ide kroz RLS delete vlasnika (Katedra API), a brisanje racuna kroz
-- academic_account_deletion_finalize (0212), koju ova migracija prosiruje tablicom ispod.
--
-- Idempotentno: create ... if not exists, create or replace, drop policy if exists.

create table if not exists public.katedra_manuscript_sync (
  user_id uuid not null references auth.users(id) on delete cascade,
  project_key text not null check (project_key ~ '^[A-Za-z0-9_-]{1,100}$'),
  revision bigint not null check (revision > 0),
  manuscript jsonb not null check (jsonb_typeof(manuscript) = 'object'),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  content_bytes integer not null check (content_bytes between 2 and 5242880),
  title text not null default '' check (length(title) <= 300),
  device_id text check (device_id is null or device_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  consent_version text not null check (consent_version = 'manuscript-sync-v1'),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, project_key)
);

create index if not exists katedra_manuscript_sync_user_updated_idx
  on public.katedra_manuscript_sync (user_id, updated_at desc);

alter table public.katedra_manuscript_sync enable row level security;
revoke all on table public.katedra_manuscript_sync from public, anon, authenticated;
grant select, delete on table public.katedra_manuscript_sync to authenticated;
grant select, delete on table public.katedra_manuscript_sync to service_role;

drop policy if exists katedra_manuscript_sync_owner_select on public.katedra_manuscript_sync;
create policy katedra_manuscript_sync_owner_select on public.katedra_manuscript_sync
  for select to authenticated
  using (user_id = (select auth.uid()) and public.academic_suite_is_permanent_user());

drop policy if exists katedra_manuscript_sync_owner_delete on public.katedra_manuscript_sync;
create policy katedra_manuscript_sync_owner_delete on public.katedra_manuscript_sync
  for delete to authenticated
  using (user_id = (select auth.uid()) and public.academic_suite_is_permanent_user());

-- Odjava sa sinkronizacije na razini racuna ("iskljuci i obrisi s racuna"). Uredaj koji je dao
-- pristanak prije tog trenutka vise ne smije vratiti kopije; novi pristanak (kasniji consent_at) smije.
create table if not exists public.katedra_manuscript_sync_optout (
  user_id uuid primary key references auth.users(id) on delete cascade,
  opted_out_at timestamptz not null default now()
);
alter table public.katedra_manuscript_sync_optout enable row level security;
revoke all on table public.katedra_manuscript_sync_optout from public, anon, authenticated;
grant select on table public.katedra_manuscript_sync_optout to service_role;

comment on table public.katedra_manuscript_sync is
  'Katedra: zadnja sinkronizirana kopija rukopisa po (korisnik, projekt). Samo opt-in, samo trajni racun. Upis iskljucivo kroz katedra_put_manuscript.';

-- Upis s optimisticnom konkurentnoscu. Pise samo vlasnik (auth.uid()), samo trajni racun.
-- p_base_revision = 0 znaci "jos nemam udaljenu kopiju".
create or replace function public.katedra_put_manuscript(
  p_project_key text,
  p_base_revision bigint,
  p_manuscript jsonb,
  p_content_sha256 text,
  p_title text,
  p_device_id text,
  p_consent_version text,
  p_consent_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  current_row public.katedra_manuscript_sync;
  bytes integer;
begin
  if uid is null or not public.academic_suite_is_permanent_user() then
    raise exception 'Sinkronizacija je dostupna samo prijavljenom trajnom racunu' using errcode = '42501';
  end if;
  if p_consent_version is distinct from 'manuscript-sync-v1' or p_consent_at is null
     or p_consent_at > now() + interval '5 minutes' then
    raise exception 'Privola za sinkronizaciju nije valjana' using errcode = '22023';
  end if;
  -- Zakljucavanje po korisniku prije provjere odjave: upis i katedra_delete_all_manuscripts se
  -- serijaliziraju, pa upis ne moze proci provjeru i zatim vratiti kopiju nakon brisanja.
  perform pg_advisory_xact_lock(hashtextextended('katedra-manuscript-user:' || uid::text, 0));
  if exists (select 1 from public.katedra_manuscript_sync_optout o where o.user_id = uid and o.opted_out_at >= p_consent_at) then
    return jsonb_build_object('status', 'opted_out');
  end if;
  if p_project_key is null or p_project_key !~ '^[A-Za-z0-9_-]{1,100}$'
     or p_base_revision is null or p_base_revision < 0
     or p_manuscript is null or jsonb_typeof(p_manuscript) <> 'object'
     or p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-f]{64}$'
     or (p_device_id is not null and p_device_id !~ '^[A-Za-z0-9_-]{1,100}$') then
    raise exception 'Neispravan zahtjev za sinkronizaciju' using errcode = '22023';
  end if;
  bytes := octet_length(p_manuscript::text);
  if bytes > 5242880 then
    raise exception 'Rukopis je prevelik za sinkronizaciju' using errcode = '22023';
  end if;

  -- Serijaliziraj upise za isti projekt (i prvi upis kad redak jos ne postoji).
  perform pg_advisory_xact_lock(hashtextextended('katedra-manuscript:' || uid::text || ':' || p_project_key, 0));
  select * into current_row from public.katedra_manuscript_sync
    where user_id = uid and project_key = p_project_key for update;

  if found then
    if current_row.content_sha256 = p_content_sha256 then
      return jsonb_build_object('status', 'unchanged', 'revision', current_row.revision,
        'updatedAt', current_row.updated_at);
    end if;
    if current_row.revision <> p_base_revision then
      return jsonb_build_object('status', 'conflict', 'revision', current_row.revision,
        'updatedAt', current_row.updated_at, 'deviceId', current_row.device_id);
    end if;
    update public.katedra_manuscript_sync set
      revision = current_row.revision + 1,
      manuscript = p_manuscript,
      content_sha256 = p_content_sha256,
      content_bytes = bytes,
      title = left(coalesce(p_title, ''), 300),
      device_id = p_device_id,
      consent_version = p_consent_version,
      consent_at = p_consent_at,
      updated_at = now()
    where user_id = uid and project_key = p_project_key
    returning * into current_row;
  else
    if p_base_revision <> 0 then
      return jsonb_build_object('status', 'missing');
    end if;
    -- Gornja granica broja sinkroniziranih radova po racunu (RPC je dostupan i izravno kroz PostgREST).
    -- Zakljucavanje po korisniku: dva istodobna upisa razlicitih projekata ne mogu oba proci brojanje.
    perform pg_advisory_xact_lock(hashtextextended('katedra-manuscript-user:' || uid::text, 0));
    if (select count(*) from public.katedra_manuscript_sync s where s.user_id = uid) >= 50 then
      return jsonb_build_object('status', 'limit');
    end if;
    insert into public.katedra_manuscript_sync(user_id, project_key, revision, manuscript,
      content_sha256, content_bytes, title, device_id, consent_version, consent_at)
    -- Ponovno stvorena kopija (nakon brisanja) ne krece od 1: revizija je vremenska oznaka u ms,
    -- pa uredaj sa starom revizijom dobiva conflict umjesto da prepise novu kopiju.
    values (uid, p_project_key, (extract(epoch from clock_timestamp()) * 1000)::bigint, p_manuscript, p_content_sha256, bytes,
      left(coalesce(p_title, ''), 300), p_device_id, p_consent_version, p_consent_at)
    returning * into current_row;
  end if;

  return jsonb_build_object('status', 'saved', 'revision', current_row.revision,
    'updatedAt', current_row.updated_at);
end $$;

revoke all on function public.katedra_put_manuscript(text, bigint, jsonb, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.katedra_put_manuscript(text, bigint, jsonb, text, text, text, text, timestamptz) to authenticated;

-- "Iskljuci i obrisi s racuna": brise sve kopije korisnika i biljezi odjavu, atomski.
create or replace function public.katedra_delete_all_manuscripts()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  removed integer;
begin
  if uid is null or not public.academic_suite_is_permanent_user() then
    raise exception 'Brisanje kopija dostupno je samo prijavljenom trajnom racunu' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('katedra-manuscript-user:' || uid::text, 0));
  delete from public.katedra_manuscript_sync where user_id = uid;
  get diagnostics removed = row_count;
  insert into public.katedra_manuscript_sync_optout(user_id, opted_out_at) values (uid, now())
  on conflict (user_id) do update set opted_out_at = excluded.opted_out_at;
  return jsonb_build_object('status', 'deleted', 'removed', removed);
end $$;

revoke all on function public.katedra_delete_all_manuscripts() from public, anon;
grant execute on function public.katedra_delete_all_manuscripts() to authenticated;

-- Brisanje racuna (0212): finalize brise eksplicitan popis tablica, a zatim provjerava da nijedna
-- katedra_% tablica s user_id nije ostala. Bez ove dopune finalize bi pao (P0001) za svakog
-- korisnika sa sinkroniziranim rukopisom. Tijelo je preuzeto iz 0212 uz jedan dodan naziv tablice.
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
    'academic_demo_usage', 'repair_inflight', 'repair_attempt_log', 'katedra_manuscript_sync', 'katedra_manuscript_sync_optout'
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

revoke all on function public.academic_account_deletion_finalize(uuid) from public, anon, authenticated;
alter function public.academic_account_deletion_finalize(uuid) owner to postgres;
grant execute on function public.academic_account_deletion_finalize(uuid) to service_role;
