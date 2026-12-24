-- Brisanje racuna (0212) mora poznavati tablice iz 0221, 0222, 0224 i 0228.
--
-- Bez ovoga bi academic_account_deletion_finalize pao na vlastitom dokazu iz kataloga cim korisnik ima
-- redak u katedra_pass_refunds ili katedra_withdrawal_reservations. Tri funkcije prepisane su doslovno iz
-- ZADNJE definicije (finalize iz 0213, ostale dvije iz 0212); promijenjeno je samo:
--   1. unreconciled_billing: povrat koji nije 'succeeded' zaustavlja brisanje (novac jos nije vracen), a
--      rezervacija broji se samo mlada od 24 sata, kao u 0219: starija je trag srusenog procesa i bez ovoga
--      bi zauvijek blokirala brisanje;
--   2. manual_review: nerijesen zahtjev za raskid zaustavlja brisanje (isto kao otvorena garancija);
--   3. finalize: arhiva povrata i rijesenih raskida bez osobnih podataka, pa brisanje novih tablica;
--   4. finalize: kad je Storage dokazano prazan, privremene kopije dobivaju potvrdu brisanja. Bez nje cuvar
--      guard_unresolved_agent_payload_delete (0224; produkcija ga ima iz 0112) zabranjuje kaskadu, pa racun
--      s ijednom zivom kopijom ne bi mogao biti obrisan.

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
      where r.user_id = p_user_id and r.status = 'reserved'
        and r.created_at >= now() - interval '24 hours')
    + (select count(*) from public.katedra_pass_refunds f
      where f.user_id = p_user_id and f.status <> 'succeeded')
$$;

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
  -- Zaprimljen, a nerijesen jednostrani raskid (0222): moguc povrat novca, isto kao garancija.
  if exists (select 1 from public.withdrawal_requests t
             where t.user_id = p_user_id and t.status in ('received', 'confirmed')) then
    v_found := v_found || 'withdrawal_requests:pending'::text;
  end if;
  return v_found;
end $$;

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

  -- Povrati dvostruko placenog Passa (0221): samo zavrseni, otvoreni su zaustavljeni gore.
  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'katedra_pass_refunds', s.j->>'session_id', (s.j->>'created_at')::timestamptz,
         ((s.j->>'created_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'payment_intent_id', s.j->'payment_intent_id', 'refund_id', s.j->'refund_id',
           'previous_refund_ids', s.j->'previous_refund_ids',
           'amount', s.j->'amount', 'currency', s.j->'currency', 'status', s.j->'status',
           'created_at', s.j->'created_at', 'updated_at', s.j->'updated_at'))
  from (select to_jsonb(r) as j from public.katedra_pass_refunds r where r.user_id = p_user_id) s
  on conflict (source_table, source_key) do nothing;
  get diagnostics v_n = row_count; v_archived := v_archived + v_n;

  -- Rijeseni zahtjevi za raskid (0222): bez e-maila, razloga i reference (slobodan unos korisnika).
  insert into public.billing_retention_archive (deletion_id, source_table, source_key, occurred_at, retain_until, payload)
  select v_row.deletion_id, 'withdrawal_requests', s.j->>'id', (s.j->>'requested_at')::timestamptz,
         ((s.j->>'requested_at')::timestamptz + interval '1 year')::date,
         jsonb_strip_nulls(jsonb_build_object(
           'app', s.j->'app', 'status', s.j->'status', 'requested_at', s.j->'requested_at',
           'confirmed_at', s.j->'confirmed_at'))
  from (select to_jsonb(w) as j from public.withdrawal_requests w where w.user_id = p_user_id) s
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

  -- Storage je gore dokazano prazan: potvrdi i retke (runovi pa manifesti, isti red brava kao 0224).
  perform 1 from public.agent_runs r where r.user_id = p_user_id order by r.run_id for update;
  update public.agent_payload_manifests m
  set deleted_at = coalesce(m.deleted_at, v_now), content_deleted_at = v_now, updated_at = v_now
  where m.user_id = p_user_id and m.content_deleted_at is null;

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
    'academic_demo_usage', 'repair_inflight', 'repair_attempt_log', 'katedra_manuscript_sync', 'katedra_manuscript_sync_optout',
    'katedra_pass_refunds', 'katedra_withdrawal_reservations', 'withdrawal_requests',
    'agent_provider_executions'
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

do $$
declare f text;
begin
  foreach f in array array[
    'academic_account_unreconciled_billing(uuid)',
    'academic_account_manual_review(uuid)',
    'academic_account_deletion_finalize(uuid)'
  ] loop
    execute format('alter function public.%s owner to postgres', f);
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.academic_account_deletion_finalize(uuid) to service_role;
