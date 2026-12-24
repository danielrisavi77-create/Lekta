-- Tvrdnje za 0218 do 0228. Pokrece ih katedra-rpc-smoke.sql (goli postgres), a nad SVJEZOM lokalnom
-- Supabase bazom: psql "$DB_URL" -v ON_ERROR_STOP=1 -c 'begin' ... -f ovo -c 'rollback' (jedna sesija).
-- Uloga se glumi oblikom koji daje noviji PostgREST: SET ROLE i request.jwt.claims.

create function pg_temp.kao(uloga text, sub text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('role', uloga, 'sub', sub))::text, true);
  perform set_config('storage.operation', 'storage.object.get_authenticated', true);
  perform set_config('role', uloga, true);
end $$;
create function pg_temp.eq(actual text, expected text, what text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL %: dobiveno %, ocekivano %', what, coalesce(actual, 'NULL'), coalesce(expected, 'NULL');
  end if;
  raise notice 'ok: %', what;
end $$;
create function pg_temp.pada(stmt text, state text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate = state then raise notice 'ok: %', what; return; end if;
    raise exception 'FAIL %: dobiveno % (%), ocekivano %', what, sqlstate, sqlerrm, state;
  end;
  raise exception 'FAIL %: naredba je prosla, ocekivano %', what, state;
end $$;

-- A: seminarski Pass na P1, starter na P2 i P5. B: tudi korisnik s projektom P3. C: anonimni racun (P4).
insert into auth.users (id, email, is_anonymous) values
  ('a0000000-0000-4000-8000-000000000001', 'smoke-a@example.test', false),
  ('b0000000-0000-4000-8000-000000000002', 'smoke-b@example.test', false),
  ('c0000000-0000-4000-8000-000000000003', null, true);
insert into public.academic_projects (id, user_id, work_type, topic) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'seminar', 'P1'),
  ('a2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'seminar', 'P2'),
  ('b3000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002', 'seminar', 'P3'),
  ('c4000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003', 'seminar', 'P4'),
  ('a5000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'seminar', 'P5');

-- ---------------------------------------------------------------- 0218: uloga i prava
do $$
declare
  f record; r text; n int := 0;
  samo_posluzitelj text[] := array['katedra_request_role', 'katedra_reserve_request', 'katedra_release_request',
    'katedra_consume', 'katedra_mark_pending', 'katedra_grant', 'katedra_daily_charge', 'katedra_pass_spent',
    'katedra_pass_pool_spent', 'katedra_authorize_project_ai', 'read_katedra_pass_refund',
    'claim_katedra_pass_refund', 'mark_katedra_refund_attempt', 'record_katedra_pass_refund',
    'list_pending_katedra_pass_refunds', 'katedra_reserve_withdrawal', 'katedra_release_withdrawal',
    'katedra_commit_withdrawal', 'reserve_material_payload', 'begin_agent_payload_upload',
    'finish_agent_payload_upload', 'complete_material_payload', 'agent_payload_deletion_ready',
    'finalize_agent_payload_deletions', 'cleanup_expired_agent_payloads', 'list_pending_agent_payload_deletions', 'katedra_payload_objects',
    'guard_material_payload_custody', 'katedra_payload_upload_in_progress', 'find_orphan_katedra_payload_objects',
    'katedra_close_stale_pending', 'katedra_billing_owner_ok', 'katedra_revoke_pass', 'katedra_bind_pass_payment',
    'katedra_pass_purchase_state', 'guard_revoked_katedra_pass', 'lock_paid_project',
    'academic_account_deletion_finalize', 'academic_account_manual_review', 'academic_account_unreconciled_billing',
    'enforce_agent_payload_storage_namespace', 'guard_agent_payload_retention', 'guard_agent_payload_run_consent',
    'record_material_run_lineage', 'guard_unresolved_agent_payload_delete', 'enforce_katedra_agent_scope',
    'claim_agent_payload_upload_reconciliation', 'confirm_agent_payload_upload', 'ack_agent_payload_storage_removal',
    'finalize_agent_run_payload_deletion', 'finalize_user_agent_payload_deletion', 'record_agent_payload_deletion_failure',
    'record_katedra_billing_usage', 'reconcile_katedra_billing', 'list_reconcilable_katedra_billing',
    'assert_agent_context_edit', 'assert_agent_execution_scope', 'reserve_agent_result_payload',
    'claim_agent_provider_execution', 'start_agent_provider_execution', 'record_agent_provider_response',
    'commit_agent_provider_response', 'settle_agent_provider_execution'];
begin
  foreach r in array samo_posluzitelj loop
    if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = r) then
      raise exception 'FAIL prava: funkcija % ne postoji', r;
    end if;
  end loop;
  for f in select p.oid, p.oid::regprocedure::text as ime, p.proconfig, p.prosecdef from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (samo_posluzitelj) loop
    n := n + 1;
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f.oid, 'execute') then raise exception 'FAIL prava: % smije izvrsiti %', r, f.ime; end if;
    end loop;
    if not exists (select 1 from unnest(f.proconfig) c where c like 'search_path=%') then
      raise exception 'FAIL prava: % nema search_path', f.ime;
    end if;
  end loop;
  foreach r in array array['list_active_agent_payloads(uuid,uuid)', 'list_material_payload_privacy(uuid,uuid,uuid)', 'withdraw_material_payload_consent(uuid,uuid,text)',
    'request_agent_run_payload_deletion(uuid,uuid,uuid,timestamptz)', 'revoke_agent_run_consent(uuid,uuid,uuid)', 'request_user_agent_payload_deletion(uuid,timestamptz)',
    'record_agent_run_snapshot_consent(uuid,uuid,uuid,text,timestamptz)', 'reserve_agent_run_context(uuid,uuid,uuid)', 'commit_agent_run_context(uuid,uuid,uuid,uuid,text[])',
    'approve_agent_run_context_plan(uuid,uuid,uuid,uuid,text,boolean)', 'replace_agent_payloads_for_run(uuid,uuid,uuid,text[])', 'can_read_agent_payload(text,text)'] loop
    if has_function_privilege('anon', 'public.' || r, 'execute') then raise exception 'FAIL prava: anon smije izvrsiti %', r; end if;
  end loop;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
             and p.proname <> 'katedra_request_role' and p.prosrc like '%request.jwt.claim.role%') then
    raise exception 'FAIL uloga: stari izvor uloge jos postoji';
  end if;
  if has_function_privilege('service_role', 'public.assert_agent_execution_scope(uuid,uuid,uuid,uuid)', 'execute') then raise exception 'FAIL prava: assert_agent_execution_scope je dostupna posluzitelju'; end if;
  foreach r in array array['agent_payload_upload_intents', 'agent_material_run_lineage', 'agent_provider_executions', 'katedra_pass_refunds'] loop
    if has_table_privilege('authenticated', 'public.' || r, 'select') or has_table_privilege('service_role', 'public.' || r, 'insert')
       or not (select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || r)) then
      raise exception 'FAIL prava: tablica % je otvorena', r;
    end if;
  end loop;
  raise notice 'ok: prava i search_path za % funkcija', n;
end $$;

-- Uloga u tijelu vrijedi i kad bi netko dobio EXECUTE: postgres s claimom korisnika je odbijen.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
select pg_temp.pada($$select public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'x', 1)$$, '42501', 'uloga: claims presuduje nad starom postavkom');
select pg_temp.pada($$select public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')$$, '42501', 'uloga: authorize odbija korisnicki claim');
select set_config('request.jwt.claim.role', '', true);
select set_config('request.jwt.claims', '{}', true);
select pg_temp.pada($$select public.katedra_consume('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'x', 1, 'm', 1, 1)$$, '42501', 'uloga: bez uloge odbijeno');
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    perform pg_temp.kao(r, 'a0000000-0000-4000-8000-000000000001');
    perform pg_temp.pada($q$select public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')$q$, '42501', r || ' ne smije authorize');
    perform pg_temp.pada($q$select public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'x', 1, 'a1000000-0000-4000-8000-000000000001')$q$, '42501', r || ' ne smije reserve v3');
    perform pg_temp.pada($q$select public.read_katedra_pass_refund('cs_x')$q$, '42501', r || ' ne smije citati povrat');
    perform pg_temp.pada($q$select public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', null)$q$, '42501', r || ' ne smije rezervirati raskid');
    perform pg_temp.pada($q$insert into public.withdrawal_requests (user_id, app, contact_email) values ('a0000000-0000-4000-8000-000000000001', 'katedra', 'x')$q$, '42501', r || ' ne upisuje raskid izravno');
    perform pg_temp.pada($q$select public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd1000000-0000-4000-8000-000000000001', 'material-storage-v1')$q$, '42501', r || ' ne smije rezervirati materijal');
    perform pg_temp.pada($q$select * from public.katedra_pass_budgets$q$, '42501', r || ' ne cita proracune');
    perform pg_temp.pada($q$select * from public.katedra_pass_refunds$q$, '42501', r || ' ne cita knjigu povrata');
    reset role;
  end loop;
end $$;

-- ---------------------------------------------------------------- 0220: starter projekta bez Passa
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002')::text, '{"status": "allowed", "balance": 5000}', 'starter: prvi poziv');
select pg_temp.eq(public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002')::text, '{"status": "allowed", "balance": 5000}', 'starter: ponovljen poziv ne dodaje');
select pg_temp.eq((select balance::text from public.katedra_wallets where user_id = 'a0000000-0000-4000-8000-000000000001'), '5000', 'starter: novcanik dodijeljen jednom');
select pg_temp.pada($$select public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000003')$$, '42501', 'starter: tudi projekt');
select pg_temp.pada($$select public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000009')$$, '42501', 'starter: nepostojeci projekt');
select pg_temp.eq(public.katedra_authorize_project_ai('c0000000-0000-4000-8000-000000000003', 'c4000000-0000-4000-8000-000000000004') ->> 'status', 'no_grant', 'starter: anonimni racun');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'st-1', 6000, 'a2000000-0000-4000-8000-000000000002') ->> 'status', 'reserved', 'starter: prva rezervacija');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'st-2', 6000, 'a2000000-0000-4000-8000-000000000002') ->> 'status', 'concurrency', 'starter: drugi istodobni zahtjev istog projekta');
select pg_temp.eq(public.katedra_consume('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'st-1', 4000, 'm', 1000, 600) ->> 'status', 'settled', 'starter: naplata');
select pg_temp.eq(public.katedra_consume('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'st-1', 4000, 'm', 1000, 600) ->> 'status', 'already_settled', 'starter: ponovljena naplata');
select pg_temp.eq((select balance::text from public.katedra_wallets where user_id = 'a0000000-0000-4000-8000-000000000001'), '1000', 'starter: novcanik tereti se jednom');
select public.katedra_release_request('a0000000-0000-4000-8000-000000000001', 'st-1');
select pg_temp.eq(public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002')::text, '{"status": "allowed", "balance": 1000}', 'starter: ostatak projekta');

-- Placeni novcanik (Pass na P1) ne smije odobriti potroseni projekt P2.
reset role;
insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id)
values ('a0000000-0000-4000-8000-000000000001', 'seminarski', 1, 'katedra_pass_seminarski', 'cs_smoke_p1', 'stripe', now() + interval '100 days', 'a1000000-0000-4000-8000-000000000001');
select pg_temp.kao('service_role');
select pg_temp.eq((select count(*)::text from public.lock_paid_project('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'P1', 'seminarski', 'seminarski', 'cs_smoke_p1', now())), '1', 'Pass: zakljucavanje projekta radi uz novi oblik uloge');
select pg_temp.pada($$select public.lock_paid_project('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'P1', 'seminarski', 'seminarski', 'cs_smoke_drugi', now())$$, '23514', 'Pass: druga uplata za isti projekt ne zakljucava');
select public.katedra_grant('a0000000-0000-4000-8000-000000000001', 1500000, 'cs_smoke_p1', 29.90);
select public.katedra_grant('a0000000-0000-4000-8000-000000000001', 1500000, 'cs_smoke_p1', 29.90);
select pg_temp.eq((select balance::text from public.katedra_wallets where user_id = 'a0000000-0000-4000-8000-000000000001'), '1501000', 'Pass: ponovljen webhook dodjeljuje jednom');
select public.katedra_consume('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'st-3', 1000, 'm', 100, 100);
select pg_temp.eq(public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002')::text, '{"status": "insufficient_balance", "balance": 0}', 'starter: novac drugog projekta ne odobrava');
select pg_temp.eq(public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001') ->> 'status', 'allowed', 'Pass: projekt s Passom dopusten');

-- ---------------------------------------------------------------- 0219: proracun po Passu
reset role;
update public.katedra_request_reservations set created_at = now() - interval '2 minutes' where user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.kao('service_role');
select pg_temp.eq((select (x ->> 'status') || '/' || (x ->> 'scope') || '/' || (x ->> 'budget') || '/' || (x ->> 'remaining') from public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'p-1', 77000, 'a1000000-0000-4000-8000-000000000001') x), 'reserved/pass/1000000/923000', 'Pass: prvo poglavlje');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'p-2', 77000, 'a1000000-0000-4000-8000-000000000001') ->> 'status', 'reserved', 'Pass: drugo poglavlje istog dana preko 100000');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'p-3', 1, 'a1000000-0000-4000-8000-000000000001') ->> 'status', 'concurrency', 'Pass: najvise dva otvorena');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'p-1', 77000, 'a1000000-0000-4000-8000-000000000001') ->> 'status', 'reserved', 'Pass: ponovljena rezervacija je ista');
select pg_temp.eq((select count(*)::text from public.katedra_request_reservations where request_id = 'p-1'), '1', 'Pass: ponovljena rezervacija nema drugi redak');
select pg_temp.pada($$select public.katedra_reserve_request('b0000000-0000-4000-8000-000000000002', 'p-1', 1, 'b3000000-0000-4000-8000-000000000003')$$, '42501', 'Pass: tudi request_id');
select pg_temp.pada($$select public.katedra_reserve_request('b0000000-0000-4000-8000-000000000002', 'q-1', 1, 'a1000000-0000-4000-8000-000000000001')$$, '42501', 'Pass: tudi projekt');
select pg_temp.pada($$select public.katedra_consume('b0000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'p-9', 1, 'm', 1, 1)$$, '42501', 'naplata: tudi projekt');
select public.katedra_consume('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'p-1', 50000, 'm', 10000, 8000);
select pg_temp.pada($$select public.katedra_consume('a0000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000005', 'p-1', 50000, 'm', 1, 1)$$, '23505', 'naplata: isti request_id na drugom projektu');
select public.katedra_release_request('a0000000-0000-4000-8000-000000000001', 'p-1');
select public.katedra_release_request('a0000000-0000-4000-8000-000000000001', 'p-2');
select pg_temp.eq((select (x ->> 'status') || '/' || (x ->> 'spent') || '/' || (x ->> 'remaining') from public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'p-4', 960000, 'a1000000-0000-4000-8000-000000000001') x), 'budget/50000/950000', 'Pass: iscrpljen proracun je budget; otpustena procjena ne trosi');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'v2-1', 90000) ->> 'status', 'reserved', 'v2: potrosnja Passa ne ulazi u dnevni strop');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'v2-2', 90000) ->> 'status', 'rate', 'v2: dnevni strop ostaje');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'dc-1', 90000, 'a5000000-0000-4000-8000-000000000005') ->> 'status', 'daily_ceiling', 'bez Passa: dnevni strop');
-- Povrat Passa: proracun nestaje. Pass bez iznosa (specijalisticki) je zatvoren, ne neogranicen.
reset role;
update public.entitlements set status = 'refunded' where order_id = 'cs_smoke_p1';
insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id)
values ('a0000000-0000-4000-8000-000000000001', 'specijalisticki', 1, 'katedra_pass_specijalisticki', 'cs_smoke_p5', 'stripe', now() + interval '100 days', 'a5000000-0000-4000-8000-000000000005');
update public.katedra_request_reservations set created_at = now() - interval '2 minutes', status = 'released' where user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'rf-1', 77000, 'a1000000-0000-4000-8000-000000000001') ->> 'scope', 'daily', 'povrat: Pass vise nema proracun');
select pg_temp.eq(public.katedra_authorize_project_ai('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001') ->> 'status', 'insufficient_balance', 'povrat: projekt gubi AI iako novcanik ima stanje');
select pg_temp.pada($$select public.katedra_reserve_request('a0000000-0000-4000-8000-000000000001', 'sp-1', 1, 'a5000000-0000-4000-8000-000000000005')$$, 'P0001', 'Pass bez iznosa proracuna je zatvoren');
reset role;
update public.entitlements set status = 'active' where order_id = 'cs_smoke_p1';

-- ---------------------------------------------------------------- 0221: povrat druge uplate
select pg_temp.kao('service_role');
select pg_temp.eq(public.read_katedra_pass_refund('cs_dup')::text, null, 'povrat: nema zapisa');
select pg_temp.pada($$select public.claim_katedra_pass_refund('b0000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur')$$, '42501', 'povrat: tudi projekt');
create temp table najam on commit drop as
  select (public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur') ->> 'lease_token')::uuid as t;
select pg_temp.eq(public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur')::text, null, 'povrat: drugi radnik ne dobiva najam');
select pg_temp.pada($$select public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_drugi', 2990, 'eur')$$, '23505', 'povrat: identitet uplate je nepromjenjiv');
select pg_temp.pada($$select public.record_katedra_pass_refund('cs_dup', gen_random_uuid(), 're_smoke1', 'succeeded', null)$$, '40901', 'povrat: krivi najam');
select public.mark_katedra_refund_attempt('cs_dup', (select t from najam));
select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke1', 'pending', null);
select pg_temp.eq((select count(*)::text from public.list_pending_katedra_pass_refunds()), '0', 'povrat: nije jos dospio');
-- Otvorene rezervacije se otpustaju da brisanje racuna nize zaustavi SAMO povrat.
reset role; update public.katedra_request_reservations set status = 'released' where user_id = 'a0000000-0000-4000-8000-000000000001';
update public.katedra_pass_refunds set next_check_at = now() where session_id = 'cs_dup'; select pg_temp.kao('service_role');
select pg_temp.eq((select count(*)::text from public.list_pending_katedra_pass_refunds()), '1', 'povrat: dospjeli je u redu');
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'reason', 'billing_unreconciled', 'brisanje racuna: otvoren povrat zaustavlja');
update najam set t = (public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur') ->> 'lease_token')::uuid;
select pg_temp.pada($$select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke2', 'pending', null)$$, '40901', 'povrat: otvoreni povrat se ne zamjenjuje');
select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke1', 'failed', null);
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'reason', 'billing_unreconciled', 'brisanje racuna: propao povrat zaustavlja dok ga ne zamijeni novi');
-- Propao povrat zamjenjuje novi; stari ostaje u tragu i ne moze se vratiti.
create function pg_temp.obnovi() returns uuid language sql as $$ select (public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur') ->> 'lease_token')::uuid $$;
update najam set t = pg_temp.obnovi();
select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke2', 'canceled', null);
select pg_temp.eq(public.read_katedra_pass_refund('cs_dup') ->> 'refund_id' || (public.read_katedra_pass_refund('cs_dup') ->> 'previous_refund_ids'), 're_smoke2["re_smoke1"]', 'povrat: zamjena propalog uz trag');
update najam set t = pg_temp.obnovi();
select pg_temp.pada($$select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke1', 'pending', null)$$, '40901', 'povrat: zamijenjeni se ne vraca');
select public.record_katedra_pass_refund('cs_dup', (select t from najam), null, 'canceled', null);
select pg_temp.eq(public.read_katedra_pass_refund('cs_dup') ->> 'refund_id' || (public.read_katedra_pass_refund('cs_dup') ->> 'previous_refund_ids'), 're_smoke2["re_smoke1"]', 'povrat: zapis bez oznake ne dira trag');
update najam set t = pg_temp.obnovi();
select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke3', 'succeeded', null);
select pg_temp.eq(public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur') ->> 'refund_id', 're_smoke3', 'povrat: uspjeh je konacan, bez novog povrata');
select pg_temp.eq(public.read_katedra_pass_refund('cs_dup') ->> 'status', 'succeeded', 'povrat: webhook vidi ishod');
select pg_temp.eq(public.claim_katedra_pass_refund('b0000000-0000-4000-8000-000000000002', 'ffffffff-0000-4000-8000-000000000009', 'cs_obrisan', 'pi_obrisan', 2990, 'eur') ->> 'status', 'requested', 'povrat: obrisan projekt ne sprjecava povrat');
select pg_temp.pada($$update public.katedra_pass_refunds set amount = 1$$, '42501', 'povrat: ni service_role ne pise izravno');

-- ---------------------------------------------------------------- 0222: raskid
select pg_temp.eq(public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-1') ->> 'status', 'reserved', 'raskid: rezervacija');
select pg_temp.eq(public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-1') ->> 'status', 'duplicate', 'raskid: ista referenca');
select pg_temp.eq(public.katedra_reserve_withdrawal('b0000000-0000-4000-8000-000000000002', 'ref-1') ->> 'status', 'reserved', 'raskid: referenca vrijedi po korisniku');
insert into public.withdrawal_requests (id, user_id, app, reference_id, contact_email) values
  ('e1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'katedra', 'ref-1', 'smoke-a@example.test');
select pg_temp.pada($$select public.katedra_commit_withdrawal('b0000000-0000-4000-8000-000000000002', 'ref-1', 'e1000000-0000-4000-8000-000000000001')$$, '42501', 'raskid: tudi zahtjev');
select pg_temp.eq(public.katedra_commit_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-1', 'e1000000-0000-4000-8000-000000000001') ->> 'status', 'committed', 'raskid: commit');
select pg_temp.eq(public.katedra_commit_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-1', 'e1000000-0000-4000-8000-000000000001') ->> 'status', 'already_committed', 'raskid: ponovljen commit');
select pg_temp.eq(public.katedra_release_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-1') ->> 'status', 'committed', 'raskid: dovrsen se ne otpusta');
select pg_temp.eq(public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-1') ->> 'status', 'duplicate', 'raskid: dovrsena referenca');
select pg_temp.pada($$insert into public.withdrawal_requests (user_id, app, reference_id, contact_email) values ('a0000000-0000-4000-8000-000000000001', 'katedra', 'ref-1', 'x')$$, '23505', 'raskid: referenca je jedinstvena u tablici');
select pg_temp.eq(public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', null) ->> 'status', 'reserved', 'raskid: bez reference');
select pg_temp.eq(public.katedra_release_withdrawal('a0000000-0000-4000-8000-000000000001', null) ->> 'status', 'released', 'raskid: otpustanje');
select pg_temp.eq(public.katedra_release_withdrawal('a0000000-0000-4000-8000-000000000001', null) ->> 'status', 'released', 'raskid: ponovljeno otpustanje');
select public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-2');
select public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-3');
select pg_temp.eq(public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-4') ->> 'status', 'rate', 'raskid: najvise 3 u 10 minuta');
reset role;
update public.katedra_withdrawal_reservations set lease_until = now() - interval '1 second', created_at = now() - interval '11 minutes' where reference_id = 'ref-2';
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_reserve_withdrawal('a0000000-0000-4000-8000-000000000001', 'ref-2') ->> 'status', 'reserved', 'raskid: istekli najam ne blokira');
-- Vlasnik vidi samo svoj zahtjev.
select pg_temp.kao('authenticated', 'b0000000-0000-4000-8000-000000000002');
select pg_temp.eq((select count(*)::text from public.withdrawal_requests), '0', 'raskid: tudi zahtjev nije vidljiv');

-- ---------------------------------------------------------------- 0224: materijali
select pg_temp.kao('service_role');
select pg_temp.pada($$select public.reserve_material_payload('b0000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', null, 'd1000000-0000-4000-8000-000000000001', 'material-storage-v1')$$, '42501', 'materijal: tudi projekt');
select pg_temp.pada($$select public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', null, 'd1000000-0000-4000-8000-000000000001', 'material-storage-v1')$$, '42501', 'materijal: projekt bez Passa');
select pg_temp.pada($$select public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd1000000-0000-4000-8000-000000000001', 'v0')$$, '22023', 'materijal: bez pristanka');
create temp table mat on commit drop as select * from public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd1000000-0000-4000-8000-000000000001', 'material-storage-v1');
grant select on mat to authenticated;
select pg_temp.eq((select (storage_path = 'a0000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000001/d1000000-0000-4000-8000-000000000001-body' and consent_at = created_at and expires_at = created_at + interval '71 hours')::text from mat), 'true', 'materijal: mjesto, pristanak i rok ispod 72 sata');
select pg_temp.eq((select r.manifest_id::text from public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd1000000-0000-4000-8000-000000000001', 'material-storage-v1') r), (select manifest_id::text from mat), 'materijal: ponovljena rezervacija je ista');
select pg_temp.eq(public.begin_agent_payload_upload((select manifest_id from mat), 'body', 'f1000000-0000-4000-8000-000000000001', repeat('a', 64), 3), 'upload', 'materijal: pocetak');
select pg_temp.eq(public.begin_agent_payload_upload((select manifest_id from mat), 'body', 'f1000000-0000-4000-8000-000000000001', repeat('a', 64), 3), 'uncertain', 'materijal: drugi pocetak ne odobrava upload');
select pg_temp.pada($$select public.finish_agent_payload_upload((select manifest_id from mat), 'body', 'f1000000-0000-4000-8000-000000000001', true)$$, '40901', 'materijal: uspjeh bez objekta');
select pg_temp.pada($$select public.complete_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', (select manifest_id from mat))$$, '40901', 'materijal: objava bez uploada');
select pg_temp.pada($$update public.agent_payload_manifests set material_upload_complete = true where manifest_id = (select manifest_id from mat)$$, '40901', 'materijal: objava mimo RPC-a bez uploada');
insert into storage.objects (bucket_id, name) select 'katedra-temporary-materials', storage_path from mat;
select pg_temp.eq(public.finish_agent_payload_upload((select manifest_id from mat), 'body', 'f1000000-0000-4000-8000-000000000001', true), 'uploaded', 'materijal: tijelo');
select public.begin_agent_payload_upload((select manifest_id from mat), 'manifest', 'f2000000-0000-4000-8000-000000000002', repeat('b', 64), 3);
select pg_temp.kao('authenticated', 'a0000000-0000-4000-8000-000000000001');
select pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '0', 'materijal: neobjavljen se ne cita');
select pg_temp.eq((select count(*)::text from public.list_active_agent_payloads('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')), '0', 'materijal: neobjavljen nije na popisu');
select pg_temp.kao('service_role');
insert into storage.objects (bucket_id, name) select 'katedra-temporary-materials', manifest_path from mat;
select public.finish_agent_payload_upload((select manifest_id from mat), 'manifest', 'f2000000-0000-4000-8000-000000000002', true);
select pg_temp.eq(public.complete_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', (select manifest_id from mat))::text, (select manifest_id::text from mat), 'materijal: objava');
select pg_temp.pada($$update public.agent_payload_manifests set expires_at = expires_at + interval '1 hour' where manifest_id = (select manifest_id from mat)$$, '40901', 'materijal: rok se ne produljuje');
-- Vlasnik, i bez Passa.
select pg_temp.kao('authenticated', 'a0000000-0000-4000-8000-000000000001');
select pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '2', 'materijal: vlasnik cita objavljeno');
select set_config('storage.operation', 'storage.object.sign', true);
select pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '0', 'materijal: potpisana adresa se ne moze izdati');
select set_config('storage.operation', 'storage.object.get_authenticated', true);
select pg_temp.eq((select count(*)::text from public.list_active_agent_payloads('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')), '1', 'materijal: na popisu');
select pg_temp.pada($$insert into storage.objects (bucket_id, name) values ('katedra-temporary-materials', 'a0000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000001/x')$$, '42501', 'materijal: klijent ne salje izravno u bucket');
select pg_temp.kao('authenticated', 'b0000000-0000-4000-8000-000000000002');
select pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '0', 'materijal: tudi korisnik ne cita');
select pg_temp.pada($$select * from public.list_material_payload_privacy('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')$$, '42501', 'materijal: tudi popis');
select pg_temp.pada($$select * from public.withdraw_material_payload_consent('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001')$$, '42501', 'materijal: tude povlacenje');
select pg_temp.pada($$select * from public.withdraw_material_payload_consent('b0000000-0000-4000-8000-000000000002', 'b3000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000001')$$, 'P0002', 'materijal: tudi id na vlastitom projektu');
reset role;
update public.entitlements set status = 'refunded' where order_id = 'cs_smoke_p1';
select pg_temp.kao('authenticated', 'a0000000-0000-4000-8000-000000000001');
select pg_temp.pada($$select * from public.list_active_agent_payloads('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')$$, '42501', 'materijal: popis za rad trazi aktivan Pass');
select pg_temp.eq((select cleanup from public.list_material_payload_privacy('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')), 'retained', 'materijal: popis radi i bez Passa');
select pg_temp.eq((select (deleted_at is not null and revoked_run_ids = '{}')::text from public.withdraw_material_payload_consent('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001')), 'true', 'materijal: povlacenje radi i bez Passa');
select pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '0', 'materijal: povucen se vise ne cita');
select pg_temp.eq((select cleanup from public.list_material_payload_privacy('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001')), 'pending', 'materijal: ceka brisanje');
select pg_temp.kao('service_role');
select pg_temp.eq((select count(*)::text from public.agent_payload_deletion_ready(array[(select manifest_id from mat)])), '1', 'materijal: spreman za brisanje');
select pg_temp.eq((select deleted::text from public.finalize_agent_payload_deletions(array[(select manifest_id from mat)])), '0', 'materijal: potvrda bez stvarnog brisanja ne prolazi');
select pg_temp.pada($$update public.agent_payload_manifests set deleted_at = null where manifest_id = (select manifest_id from mat)$$, '40901', 'materijal: povucen se ne otvara');
reset role;
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'katedra-temporary-materials' and name in (select storage_path from mat union select manifest_path from mat);
select pg_temp.kao('service_role');
select pg_temp.eq((select deleted::text from public.finalize_agent_payload_deletions(array[(select manifest_id from mat)])), '1', 'materijal: potvrda nakon brisanja');
select pg_temp.eq((select deleted::text from public.finalize_agent_payload_deletions(array[(select manifest_id from mat)])), '0', 'materijal: ponovljena potvrda');
-- Nedovrsen upload: tek nakon 15 minuta spreman za brisanje; istek ga pomete.
reset role; update public.entitlements set status = 'active' where order_id = 'cs_smoke_p1'; select pg_temp.kao('service_role');
create temp table mat2 on commit drop as select * from public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd2000000-0000-4000-8000-000000000002', 'material-storage-v1');
select public.begin_agent_payload_upload((select manifest_id from mat2), 'body', 'f3000000-0000-4000-8000-000000000003', repeat('c', 64), 3);
select * from public.withdraw_material_payload_consent('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000002');
select pg_temp.eq((select count(*)::text from public.agent_payload_deletion_ready(array[(select manifest_id from mat2)])), '0', 'materijal: upload u tijeku nije spreman');
reset role; update public.agent_payload_upload_intents set started_at = now() - interval '16 minutes'; select pg_temp.kao('service_role');
select pg_temp.eq((select count(*)::text from public.agent_payload_deletion_ready(array[(select manifest_id from mat2)])), '1', 'materijal: srusen upload spreman nakon 15 minuta');
select public.finalize_agent_payload_deletions(array[(select manifest_id from mat2)]);
create temp table mat3 on commit drop as select * from public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd3000000-0000-4000-8000-000000000003', 'material-storage-v1');
select pg_temp.eq((select count(*)::text from public.cleanup_expired_agent_payloads(now() + interval '73 hours')), '1', 'materijal: istek');
select pg_temp.eq((select (content_deleted_at is not null)::text from public.agent_payload_manifests where manifest_id = (select manifest_id from mat3)), 'true', 'materijal: istekli bez objekta je potvrden');

create temp table mat4 on commit drop as select * from public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd4000000-0000-4000-8000-000000000004', 'material-storage-v1');
select public.begin_agent_payload_upload((select manifest_id from mat4), 'body', 'f4000000-0000-4000-8000-000000000004', repeat('d', 64), 3);
select public.cleanup_expired_agent_payloads(now() + interval '73 hours');
select pg_temp.eq((select (deleted_at is not null)::text || (content_deleted_at is null)::text from public.agent_payload_manifests where manifest_id = (select manifest_id from mat4)), 'truetrue', 'materijal: istek dok upload traje ne potvrduje brisanje');
reset role; update public.agent_payload_upload_intents set started_at = now() - interval '16 minutes'; select pg_temp.kao('service_role');
select public.finalize_agent_payload_deletions(array[(select manifest_id from mat4)]);

-- ---------------------------------------------------------------- 0225: red za brisanje
-- Istekla (kontekst runa, bez pristanka na materijal), povucena s neuspjelim brisanjem i ziva kopija.
reset role;
insert into public.agent_runs (run_id, user_id, project_id, mode, source_policy, snapshot_consent_version, snapshot_consent_at) values
  ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'guided', 'uploaded_only', 'agentic-snapshot-v1', now());
create temp table red on commit drop as
  select n, 'a0000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000001/91000000-0000-4000-8000-000000000001/' ||
    case n when 1 then 'manuscript-context' else 'results/r' || n end as put from generate_series(1, 3) n;
insert into public.agent_payload_manifests (manifest_id, user_id, project_id, run_id, material_id, storage_bucket, storage_path, manifest_path, created_at, expires_at, deleted_at)
select ('90000000-0000-4000-8000-00000000000' || n)::uuid, 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
  '91000000-0000-4000-8000-000000000001', case n when 1 then 'run-context' else 'agent-result:r' || n || ':1' end,
  'katedra-temporary-materials', put || '.json', put || '.manifest.json', now() - interval '3 days',
  case n when 1 then now() - interval '1 minute' else now() + interval '1 day' end, case n when 2 then now() end
from red;
insert into storage.objects (bucket_id, name) select 'katedra-temporary-materials', put || '.json' from red;
select pg_temp.kao('service_role');
select pg_temp.eq((select string_agg(right(manifest_id::text, 1), ',' order by manifest_id) from public.list_pending_agent_payload_deletions()), '1,2', 'red brisanja: istekla i povucena, ne i ziva');
select pg_temp.eq((select deleted::text from public.finalize_agent_payload_deletions(array['90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002']::uuid[])), '0', 'red brisanja: bez stvarnog brisanja nema potvrde');
select pg_temp.eq((select count(*)::text from public.list_pending_agent_payload_deletions()), '2', 'red brisanja: neuspjeh ostaje u redu');
reset role;
delete from storage.objects where name in (select put || '.json' from red where n < 3);
select pg_temp.kao('service_role');
select public.finalize_agent_payload_deletions(array['90000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002']::uuid[]);
select pg_temp.eq((select count(*)::text from public.list_pending_agent_payload_deletions()), '0', 'red brisanja: potvrdeno izlazi iz reda');
select pg_temp.eq((select (deleted_at is null)::text from public.agent_payload_manifests where manifest_id = '90000000-0000-4000-8000-000000000003'), 'true', 'red brisanja: ziva kopija netaknuta');
-- Datoteke bez zivog retka: stara bez manifesta, zaostala nakon potvrde, svjeza bez manifesta i ziva.
reset role;
insert into storage.objects (bucket_id, name, created_at) values
  ('katedra-temporary-materials', 'siroce/bez-manifesta', now() - interval '10 days'),
  ('katedra-temporary-materials', 'siroce/svjeze', now() - interval '10 minutes'),
  ('repair', 'siroce/tudi-bucket', now() - interval '10 days');
insert into storage.objects (bucket_id, name, created_at) select 'katedra-temporary-materials', storage_path, now() - interval '2 hours' from mat;
update storage.objects set created_at = now() - interval '3 days' where name in (select put || '.json' from red where n = 3);
select pg_temp.kao('service_role');
select pg_temp.eq((select string_agg(object_name, ',' order by object_name) from public.find_orphan_katedra_payload_objects()), (select storage_path || ',siroce/bez-manifesta' from mat), 'sirocad: bez zivog retka da; svjeza, ziva i tudi bucket ne');
-- Projekt sa zivom kopijom: redak je dokaz o datoteci, pa brisanje ceka potvrdu fizickog brisanja.
create temp table mat5 on commit drop as select * from public.reserve_material_payload('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', null, 'd5000000-0000-4000-8000-000000000005', 'material-storage-v1');
select public.begin_agent_payload_upload((select manifest_id from mat5), 'body', 'f5000000-0000-4000-8000-000000000005', repeat('e', 64), 3);
reset role;
select pg_temp.pada($$delete from public.academic_projects where id = 'a1000000-0000-4000-8000-000000000001'$$, '40901', 'brisanje projekta: ziva kopija ga zaustavlja');
delete from storage.objects where name like 'siroce/%' or name like '%/z.json' or name in (select storage_path from mat);

reset role; delete from storage.objects where name in (select put || '.json' from red); select pg_temp.kao('service_role');
-- Kopija mat5 namjerno ostaje ziva: brisanje racuna (0223, na kraju) mora proci i s njom.

-- ---------------------------------------------------------------- 0219, 0220, 0226: brisanje projekta i poravnanje
reset role;
insert into auth.users (id, email, is_anonymous) values ('e0000000-0000-4000-8000-000000000005', 'smoke-e@example.test', false);
select pg_temp.kao('service_role');
do $$
declare p uuid; s text; v_potroseno bigint := 0; v_dodijeljeno int := 0; e constant uuid := 'e0000000-0000-4000-8000-000000000005';
begin
  for i in 1..30 loop
    -- Svaki drugi krug isti id projekta: ni ponovno stvaranje istog id-a ne smije dati novi starter.
    p := case when i % 2 = 0 then 'e9000000-0000-4000-8000-000000000009'::uuid else gen_random_uuid() end;
    perform set_config('role', 'none', true);
    insert into public.academic_projects (id, user_id, work_type) values (p, e, 'seminar');
    perform set_config('role', 'service_role', true);
    if public.katedra_authorize_project_ai(e, p) ->> 'status' = 'allowed' then
      v_dodijeljeno := v_dodijeljeno + 1;
      if public.katedra_reserve_request(e, 'krug-' || i, 5000, p) ->> 'status' = 'reserved' then
        s := public.katedra_consume(e, p, 'krug-' || i, 5000, 'm', 10, 10) ->> 'status';
        if s = 'settled' then v_potroseno := v_potroseno + 5000; end if;
        perform public.katedra_release_request(e, 'krug-' || i);
      end if;
    end if;
    perform set_config('role', 'none', true);
    delete from public.academic_projects where id = p;
    update public.katedra_request_reservations set created_at = created_at - interval '2 minutes' where user_id = e;
    perform set_config('role', 'service_role', true);
  end loop;
  perform pg_temp.eq(v_potroseno::text, '15000', 'besplatni AI: 30 krugova stvori i obrisi daje najvise 3 startera');
  perform pg_temp.eq(v_dodijeljeno::text, '3', 'besplatni AI: broj startera po racunu');
  perform pg_temp.eq(public.katedra_daily_charge(e)::text, '15000', 'besplatni AI: naplata prezivi brisanje projekta');
end $$;
-- Projekt obrisan dok odgovor tece: naplata prolazi; bez rezervacije ne.
reset role;
insert into public.academic_projects (id, user_id, work_type) values
  ('e1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000005', 'seminar'),
  ('e2000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000005', 'seminar');
update public.katedra_wallets set balance = 500000 where user_id = 'e0000000-0000-4000-8000-000000000005';
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_reserve_request('e0000000-0000-4000-8000-000000000005', 'usred', 5000, 'e2000000-0000-4000-8000-000000000002') ->> 'status', 'reserved', 'usred odgovora: rezervacija');
reset role; delete from public.academic_projects where id = 'e2000000-0000-4000-8000-000000000002'; select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000002', 'usred', 3000, 'm', 10, 10) ->> 'status', 'settled', 'usred odgovora: obrisan projekt ne ponistava naplatu');
select pg_temp.pada($$select public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000002', 'bez-rez', 3000, 'm', 10, 10)$$, '42501', 'usred odgovora: bez rezervacije nema naplate');
select public.katedra_release_request('e0000000-0000-4000-8000-000000000005', 'usred');

-- Poravnanje: Pass od 1000000 na E1.
reset role;
insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id)
values ('e0000000-0000-4000-8000-000000000005', 'seminarski', 1, 'katedra_pass_seminarski', 'cs_smoke_e1', 'stripe', now() + interval '100 days', 'e1000000-0000-4000-8000-000000000001');
create function pg_temp.potroseno() returns text language sql as $$ select public.katedra_pass_spent(id)::text from public.entitlements where order_id = 'cs_smoke_e1' $$;
create function pg_temp.novcanik() returns text language sql as $$ select balance::text from public.katedra_wallets where user_id = 'e0000000-0000-4000-8000-000000000005' $$;
select pg_temp.kao('service_role');
select public.katedra_reserve_request('e0000000-0000-4000-8000-000000000005', 'n1', 77000, 'e1000000-0000-4000-8000-000000000001');
select public.katedra_mark_pending('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n1', 77000, 'm');
select pg_temp.eq(pg_temp.potroseno(), '77000', 'poravnanje: dok se ne zna, vrijedi procjena');
select pg_temp.eq(public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n1', 10, 'm', 5, 1) ->> 'status', 'settled', 'poravnanje: stvarna potrosnja stigla');
select pg_temp.eq(pg_temp.potroseno(), '10', 'poravnanje: vrijedi stvarni iznos');
select pg_temp.eq(pg_temp.novcanik(), '496990', 'poravnanje: novcanik tereti stvarni iznos jednom');
select pg_temp.eq(public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n1', 900, 'm', 5, 1) ->> 'status', 'already_settled', 'poravnanje: dokazana potrosnja se ne mijenja');
-- Potrosnja nikad ne stigne: nakon 24 sata cetvrtina procjene, ni puna ni nula.
select public.katedra_reserve_request('e0000000-0000-4000-8000-000000000005', 'n2', 77000, 'e1000000-0000-4000-8000-000000000001');
select public.katedra_mark_pending('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n2', 77000, 'm');
reset role; select public.katedra_close_stale_pending();
select pg_temp.eq(pg_temp.potroseno(), '77010', 'poravnanje: svjeza procjena se ne zatvara');
update public.katedra_billing_attempts set created_at = now() - interval '25 hours' where request_id = 'n2';
update public.entitlements set created_at = now() - interval '9 days' where order_id = 'cs_smoke_e1';
update public.katedra_request_reservations set created_at = now() - interval '25 hours' where user_id = 'e0000000-0000-4000-8000-000000000005';
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_reserve_request('e0000000-0000-4000-8000-000000000005', 'n3', 1, 'e1000000-0000-4000-8000-000000000001') ->> 'spent', '19261', 'poravnanje: sljedeca rezervacija zatvara staru na cetvrtinu');
select pg_temp.eq(pg_temp.novcanik(), '477740', 'poravnanje: nedokazana potrosnja nije besplatna');
select pg_temp.eq(public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n2', 60000, 'm', 5, 1) ->> 'status', 'settled', 'poravnanje: kasna stvarna potrosnja ispravlja');
select pg_temp.eq(pg_temp.novcanik(), '436990', 'poravnanje: tereti se samo razlika');
select pg_temp.eq(public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n2', 60000, 'm', 5, 1) ->> 'status', 'already_settled', 'poravnanje: ispravak samo jednom');

-- Zapis pa naplata dokazane potrosnje (0109, 0110): isti novcanik (436990), iste zastite.
select public.katedra_reserve_request('e0000000-0000-4000-8000-000000000005', 'n6', 5000, 'e1000000-0000-4000-8000-000000000001');
select public.katedra_mark_pending('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n6', 5000, 'm');
select pg_temp.eq(public.reconcile_katedra_billing('n6') ->> 'reason', 'usage_evidence_required', 'zapis potrosnje: procjena se ne naplacuje');
select pg_temp.pada($$select public.record_katedra_billing_usage('b0000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'n6', 100, 'm', 5, 1)$$, '23505', 'zapis potrosnje: tudi korisnik');
select pg_temp.eq(public.record_katedra_billing_usage('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n6', 100, 'm', 5, 1) ->> 'status', 'pending_reconciliation', 'zapis potrosnje: ne tereti');
select pg_temp.eq((select estimated_charge || '/' || charged || '/' || settlement_basis from public.katedra_billing_attempts where request_id = 'n6'), '5000/100/usage', 'zapis potrosnje: procjena ostaje zapisana');
select pg_temp.pada($$select public.record_katedra_billing_usage('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n6', 101, 'm', 5, 1)$$, '23505', 'zapis potrosnje: dokaz se ne mijenja');
select pg_temp.eq((select string_agg(request_id, ',') from public.list_reconcilable_katedra_billing()), 'n6', 'zapis potrosnje: na popisu za naplatu');
select pg_temp.eq(public.reconcile_katedra_billing('n6') ->> 'status' || pg_temp.novcanik(), 'settled436890', 'zapis potrosnje: naplata');
select pg_temp.eq(public.reconcile_katedra_billing('n6') ->> 'status' || pg_temp.novcanik(), 'already_settled436890', 'zapis potrosnje: naplata samo jednom');
-- Vec zatvoreno na cetvrtinu procjene (10000), a dokaz stigne kasnije: tereti se razlika.
reset role;
insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, estimated_charge, status, settlement_basis, settled_at)
values ('n7', 'e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'm', 0, 0, 10000, 40000, 'settled', 'unproven', now());
select pg_temp.kao('service_role');
select pg_temp.eq(public.record_katedra_billing_usage('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n7', 12000, 'm', 5, 1) ->> 'status' || pg_temp.novcanik(), 'already_settled434890', 'zapis potrosnje: kasni dokaz tereti samo razliku');
-- Novcanik manji od naplate: razlika se racuna od stvarno skinutog. Procjena 77000, u novcaniku 100.
create temp table prije on commit drop as select balance from public.katedra_wallets where user_id = 'e0000000-0000-4000-8000-000000000005';
create function pg_temp.zatvori(p_id text) returns void language plpgsql as $$ begin
  perform pg_temp.kao('service_role');
  perform public.katedra_mark_pending('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', p_id, 77000, 'm');
  perform set_config('role', 'postgres', true);
  update public.katedra_wallets set balance = 100 where user_id = 'e0000000-0000-4000-8000-000000000005';
  update public.katedra_billing_attempts set created_at = now() - interval '25 hours' where request_id = p_id;
  perform public.katedra_close_stale_pending();
end $$;
reset role; select pg_temp.zatvori('n10');
select pg_temp.eq((select charged || '/' || wallet_charged || '/' from public.katedra_billing_attempts where request_id = 'n10') || pg_temp.novcanik(), '19250/100/0', 'mali novcanik: pamti se stvarno skinuto');
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n10', 10, 'm', 5, 1) ->> 'balance', '90', 'mali novcanik: vraca se samo stvarno skinuto');
reset role; select pg_temp.eq((select charged || '/' || wallet_charged from public.katedra_billing_attempts where request_id = 'n10'), '10/10', 'mali novcanik: zapis nakon povrata');
select pg_temp.zatvori('n11'); update public.katedra_wallets set balance = 300 where user_id = 'e0000000-0000-4000-8000-000000000005';
select pg_temp.kao('service_role');
select public.katedra_consume('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'n11', 1000, 'm', 5, 1);
reset role; select pg_temp.eq((select charged || '/' || wallet_charged || '/' from public.katedra_billing_attempts where request_id = 'n11') || pg_temp.novcanik(), '1000/400/0', 'mali novcanik: veca stvarna potrosnja uzima najvise ono cega ima');
delete from public.katedra_billing_attempts where request_id in ('n10', 'n11');
update public.katedra_wallets set balance = (select balance from prije) where user_id = 'e0000000-0000-4000-8000-000000000005';
-- Projekt obrisan nakon rezervacije: naplata se svejedno zatvara; bez rezervacije nema zapisa.
reset role; insert into public.academic_projects (id, user_id, work_type) values ('e3000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000005', 'seminar');
insert into public.katedra_request_reservations (request_id, user_id, project_id, estimated_charge, status) values ('n8', 'e0000000-0000-4000-8000-000000000005', 'e3000000-0000-4000-8000-000000000003', 5000, 'released');
delete from public.academic_projects where id = 'e3000000-0000-4000-8000-000000000003'; select pg_temp.kao('service_role');
select public.record_katedra_billing_usage('e0000000-0000-4000-8000-000000000005', 'e3000000-0000-4000-8000-000000000003', 'n8', 90, 'm', 5, 1);
select pg_temp.eq(public.reconcile_katedra_billing('n8') ->> 'status' || pg_temp.novcanik(), 'settled434800', 'zapis potrosnje: obrisan projekt ne ostavlja naplatu otvorenom');
select pg_temp.pada($$select public.record_katedra_billing_usage('e0000000-0000-4000-8000-000000000005', 'e3000000-0000-4000-8000-000000000003', 'n9', 90, 'm', 5, 1)$$, '42501', 'zapis potrosnje: bez rezervacije nema zapisa');

-- ---------------------------------------------------------------- 0227: ponovna kupnja i gasenje
create function pg_temp.brava(uplata text) returns text language sql as $$
  select payment_id from public.lock_paid_project('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'T', 'seminarski', 'seminarski', uplata, now()) $$;
create function pg_temp.pass_e1(uplata text) returns text language sql as $$
  insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id)
  values ('e0000000-0000-4000-8000-000000000005', 'seminarski', 1, 'katedra_pass_seminarski', uplata, 'stripe', now() + interval '100 days', 'e1000000-0000-4000-8000-000000000001') returning status $$;
select pg_temp.eq(pg_temp.brava('cs_smoke_e1'), 'cs_smoke_e1', 'ponovna kupnja: prva uplata');
select pg_temp.eq(public.katedra_pass_purchase_state('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001') ->> 'status', 'active', 'ponovna kupnja: aktivan');
select pg_temp.pada($$select pg_temp.brava('cs_smoke_e2')$$, '23514', 'ponovna kupnja: dok Pass vrijedi, druga uplata se odbija');
reset role; update public.entitlements set purchase_expires_at = now() - interval '1 day' where order_id = 'cs_smoke_e1'; select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_pass_purchase_state('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001') ->> 'status', 'none', 'ponovna kupnja: istekao');
select pg_temp.eq(pg_temp.brava('cs_smoke_e2'), 'cs_smoke_e2', 'ponovna kupnja: istekao Pass prepusta projekt');
select pg_temp.pada($$select pg_temp.brava('cs_smoke_e3')$$, '23514', 'ponovna kupnja: dok dodjela traje, treca uplata se odbija');
select pg_temp.eq(pg_temp.pass_e1('cs_smoke_e2'), 'active', 'ponovna kupnja: novi Pass');
select pg_temp.pada($$select pg_temp.brava('cs_smoke_e1')$$, '23514', 'ponovna kupnja: stari dogadaj uz aktivan Pass');
reset role;
insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status)
values ('n9', 'e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'm', 1, 1, 950000, 'settled');
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_pass_purchase_state('e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001') ->> 'status', 'spent', 'ponovna kupnja: potrosen');
-- Brava je sad slobodna za NOVU uplatu, ali ne za vec iskoristenu: samo je taj uvjet moze zaustaviti.
select pg_temp.pada($$select pg_temp.brava('cs_smoke_e1')$$, '23514', 'ponovna kupnja: ponovljen stari dogadaj ne vraca bravu');
select pg_temp.eq(pg_temp.brava('cs_smoke_e4'), 'cs_smoke_e4', 'ponovna kupnja: potrosen Pass prepusta projekt');
select pg_temp.eq(pg_temp.pass_e1('cs_smoke_e4'), 'active', 'ponovna kupnja: dodatni Pass');
-- Uplata koja drzi bravu, a Pass nikad ne nastane: svjeza drzi, vracena ili starija od 4 dana ne.
reset role; savepoint bez_passa;
delete from public.entitlements where order_id = 'cs_smoke_e4'; select pg_temp.kao('service_role');
select pg_temp.pada($$select pg_temp.brava('cs_smoke_e7')$$, '23514', 'uplata bez Passa: svjeza drzi bravu');
reset role; savepoint vracena;
insert into public.katedra_pass_refunds (session_id, user_id, project_id, payment_intent_id, amount, currency, refund_id, status) values ('cs_smoke_e4', 'e0000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000001', 'pi_smoke_e4', 2990, 'eur', 're_smoke_e4', 'pending');
select pg_temp.kao('service_role');
select pg_temp.pada($$select pg_temp.brava('cs_smoke_e7')$$, '23514', 'uplata bez Passa: povrat u tijeku jos drzi bravu');
reset role; update public.katedra_pass_refunds set status = 'succeeded' where session_id = 'cs_smoke_e4'; select pg_temp.kao('service_role');
select pg_temp.eq(pg_temp.brava('cs_smoke_e7'), 'cs_smoke_e7', 'uplata bez Passa: vracena otpusta bravu');
reset role; rollback to savepoint vracena;
update public.katedra_project_locks set updated_at = now() - interval '4 days 1 minute' where payment_id = 'cs_smoke_e4'; select pg_temp.kao('service_role');
select pg_temp.eq(pg_temp.brava('cs_smoke_e7'), 'cs_smoke_e7', 'uplata bez Passa: nakon 4 dana otpusta bravu');
reset role; rollback to savepoint bez_passa; select pg_temp.kao('service_role');
-- Gasenje: po pi, po cs, ponovljeno, prije dodjele.
select pg_temp.eq(public.katedra_bind_pass_payment('cs_smoke_e4', 'pi_smoke_e4') ->> 'status', 'bound', 'gasenje: veza oznaka');
select pg_temp.eq(public.katedra_bind_pass_payment('cs_smoke_e4', 'pi_smoke_e4') ->> 'status', 'bound', 'gasenje: ponovljena veza');
select pg_temp.pada($$select public.katedra_bind_pass_payment('cs_smoke_e4', 'pi_smoke_drugi')$$, '23505', 'gasenje: veza je nepromjenjiva');
select pg_temp.eq(public.katedra_revoke_pass(null, 'pi_smoke_e4', 'refund') ->> 'status', 'revoked', 'gasenje: po PaymentIntentu');
select pg_temp.eq(public.katedra_revoke_pass(null, 'pi_smoke_e4', 'refund') ->> 'status', 'already_revoked', 'gasenje: ponovljeno');
select pg_temp.eq((select status from public.entitlements where order_id = 'cs_smoke_e2'), 'active', 'gasenje: drugi Pass netaknut');
select pg_temp.eq(public.katedra_revoke_pass('cs_smoke_e2', null, 'dispute') ->> 'status', 'revoked', 'gasenje: po Checkout sesiji');
select pg_temp.eq(pg_temp.brava('cs_smoke_e5'), 'cs_smoke_e5', 'ponovna kupnja: vracen Pass prepusta projekt');
select pg_temp.eq(public.katedra_revoke_pass(null, 'pi_smoke_e5', 'refund') ->> 'status', 'recorded', 'gasenje: povrat prije dodjele se pamti');
select pg_temp.eq(pg_temp.pass_e1('cs_smoke_e5'), 'active', 'gasenje: veza jos nije poznata');
select pg_temp.eq(public.katedra_bind_pass_payment('cs_smoke_e5', 'pi_smoke_e5') ->> 'status', 'revoked', 'gasenje: vezanje dovrsava raniji povrat');
select pg_temp.eq(public.katedra_revoke_pass('cs_smoke_e6', null, 'refund') ->> 'status', 'recorded', 'gasenje: sesija bez Passa');
select pg_temp.eq(pg_temp.pass_e1('cs_smoke_e6'), 'refunded', 'gasenje: kasna dodjela nastaje ugasena');
-- Dobiven spor: rucni postupak iz zaglavlja 0227 prezivi ponovljen dogadaj; samo status ga ne prezivi.
reset role; update public.entitlements set status = 'active' where order_id = 'cs_smoke_e4'; select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_bind_pass_payment('cs_smoke_e4', 'pi_smoke_e4') ->> 'status', 'revoked', 'dobiven spor: samo status nije dovoljan');
reset role;
delete from public.katedra_pass_revocations where payment_ref in ('cs_smoke_e4', 'pi_smoke_e4');
update public.entitlements set status = 'active' where provider = 'stripe' and order_id = 'cs_smoke_e4';
select pg_temp.kao('service_role');
select pg_temp.eq(public.katedra_bind_pass_payment('cs_smoke_e4', 'pi_smoke_e4') ->> 'status', 'bound', 'dobiven spor: oba koraka vracaju Pass trajno');
select pg_temp.pada($$select public.katedra_revoke_pass(null, null, 'refund')$$, '22023', 'gasenje: bez oznake');
select pg_temp.pada($$select public.katedra_revoke_pass('cs_x', null, 'zelja')$$, '22023', 'gasenje: nepoznat razlog');

-- ---------------------------------------------------------------- 0224, 0228: agentni radnik
-- F: seminarski Pass na F1, jedan objavljen materijal i jedan run od pristanka do opoziva.
reset role;
insert into auth.users (id, email, is_anonymous) values ('f0000000-0000-4000-8000-000000000006', 'smoke-f@example.test', false);
insert into public.academic_projects (id, user_id, work_type) values ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000006', 'seminar');
insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id)
values ('f0000000-0000-4000-8000-000000000006', 'seminarski', 1, 'katedra_pass_seminarski', 'cs_smoke_f1', 'stripe', now() + interval '100 days', 'f1000000-0000-4000-8000-000000000001');
insert into public.katedra_project_locks (user_id, project_id, topic, work_type, product_key, payment_id)
values ('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'F1', 'seminarski', 'seminarski', 'cs_smoke_f1');
insert into public.katedra_wallets (user_id, balance) values ('f0000000-0000-4000-8000-000000000006', 1000) on conflict (user_id) do update set balance = 1000;
-- Oba objekta kopije: najava, datoteka u Storageu, potvrda (kao Katedrin tracked-upload).
create function pg_temp.posalji(p_manifest uuid, p_body text default repeat('a', 64), p_opis text default repeat('b', 64)) returns void language plpgsql as $$
declare v record; m record;
begin
  select * into m from public.agent_payload_manifests where manifest_id = p_manifest;
  for v in select * from (values ('body', p_body, m.storage_path), ('manifest', p_opis, m.manifest_path)) x(vrsta, otisak, put) loop
    perform public.begin_agent_payload_upload(p_manifest, v.vrsta, md5(p_manifest || v.vrsta)::uuid, v.otisak, 3);
    insert into storage.objects (bucket_id, name, version) values ('katedra-temporary-materials', v.put, 'v1');
    perform public.finish_agent_payload_upload(p_manifest, v.vrsta, md5(p_manifest || v.vrsta)::uuid, true);
  end loop;
end $$;
select pg_temp.kao('service_role');
create temp table f_mat on commit drop as select * from public.reserve_material_payload('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', null, 'd6000000-0000-4000-8000-000000000006', 'material-storage-v1');
select pg_temp.posalji((select manifest_id from f_mat));
select public.complete_material_payload('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select manifest_id from f_mat));
select pg_temp.kao('authenticated', 'f0000000-0000-4000-8000-000000000006');
create temp table f_run on commit drop as select * from public.create_agent_run('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'guided', 'uploaded_only', array['uvod']);
grant select on f_run to service_role;
select pg_temp.pada($$select * from public.reserve_agent_run_context('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run))$$, '40901', 'radnik: kontekst trazi pristanak na snimku');
select pg_temp.pada($$select * from public.register_agent_payload('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), 'run-context', 'katedra-temporary-materials',
  'f0000000-0000-4000-8000-000000000006/f1000000-0000-4000-8000-000000000001/' || (select run_id from f_run) || '/manuscript-context.json', 'f0000000-0000-4000-8000-000000000006/f1000000-0000-4000-8000-000000000001/' || (select run_id from f_run) || '/manuscript-context.manifest.json', now() + interval '1 day')$$, '40901', 'radnik: kopija uz run trazi pristanak');
select pg_temp.pada($$select public.record_agent_run_snapshot_consent('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), 'v0', now())$$, '22023', 'radnik: nepoznata verzija pristanka');
select public.record_agent_run_snapshot_consent('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), 'agentic-snapshot-v1', now());
select pg_temp.kao('authenticated', 'b0000000-0000-4000-8000-000000000002');
select pg_temp.pada($$select * from public.reserve_agent_run_context('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run))$$, '42501', 'radnik: tudi run');
select pg_temp.pada($$select * from public.revoke_agent_run_consent('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run))$$, '42501', 'radnik: tudi opoziv');
select pg_temp.kao('authenticated', 'f0000000-0000-4000-8000-000000000006');
create temp table f_ctx on commit drop as select * from public.reserve_agent_run_context('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run));
grant select on f_ctx to service_role;
select pg_temp.pada($$select public.commit_agent_run_context('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), (select manifest_id from f_ctx), array['d6000000-0000-4000-8000-000000000006'])$$, '40901', 'radnik: kontekst bez objekata se ne objavljuje');
select pg_temp.kao('service_role');
select pg_temp.posalji((select manifest_id from f_ctx));
select pg_temp.kao('authenticated', 'f0000000-0000-4000-8000-000000000006');
select pg_temp.eq(public.commit_agent_run_context('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), (select manifest_id from f_ctx), array['d6000000-0000-4000-8000-000000000006'])::text, (select manifest_id::text from f_ctx), 'radnik: kontekst objavljen');
select pg_temp.pada($$select public.approve_agent_run_context_plan('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), gen_random_uuid(), repeat('c', 64), true)$$, '40901', 'radnik: plan druge revizije');
select pg_temp.eq(public.approve_agent_run_context_plan('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), (select context_revision from f_ctx), repeat('c', 64), true) ->> 'planRevision', repeat('c', 64), 'radnik: plan odobren');
select pg_temp.eq((select status from public.activate_agent_run('f0000000-0000-4000-8000-000000000006', (select run_id from f_run))), 'pending', 'radnik: run aktivan');
select pg_temp.kao('service_role');
select pg_temp.eq((select count(*)::text from public.agent_material_run_lineage where run_id = (select run_id from f_run)), '1', 'radnik: trag veze materijala i runa');
create temp table f_step on commit drop as select * from public.claim_agent_step((select run_id from f_run), 'radnik-1');
create function pg_temp.f_id(p_model text default 'm') returns jsonb language sql as $$
  select jsonb_build_object('userId', 'f0000000-0000-4000-8000-000000000006', 'projectId', 'f1000000-0000-4000-8000-000000000001', 'runId', (select run_id from f_run),
    'contextRevision', (select context_revision from f_ctx), 'stepId', (select step_id from f_step), 'attempt', 1, 'operation', 'provider', 'provider', 'p', 'model', p_model,
    'inputSha256', repeat('d', 64), 'requestId', 'f-zahtjev') $$;
create temp table f_ex on commit drop as select public.claim_agent_provider_execution(pg_temp.f_id(), '0e000000-0000-4000-8000-000000000001') as j;
select pg_temp.eq((select j ->> 'status' from f_ex), 'claimed', 'izvrsenje: preuzeto');
select pg_temp.eq(public.claim_agent_provider_execution(pg_temp.f_id(), '0e000000-0000-4000-8000-000000000002') ->> 'status', 'busy', 'izvrsenje: drugi radnik ceka');
select pg_temp.pada($$select public.claim_agent_provider_execution(pg_temp.f_id('drugi'), '0e000000-0000-4000-8000-000000000001')$$, '23505', 'izvrsenje: isti zahtjev, drugi sadrzaj');
create temp table f_st on commit drop as select public.start_agent_provider_execution((select (j ->> 'executionId')::uuid from f_ex), '0e000000-0000-4000-8000-000000000001', 'radnik-1', (select claimed_at from f_step)) as j;
select pg_temp.eq((select j ->> 'status' from f_st), 'start', 'izvrsenje: poziv provideru dopusten');
select pg_temp.eq(public.start_agent_provider_execution((select (j ->> 'executionId')::uuid from f_ex), '0e000000-0000-4000-8000-000000000001', 'radnik-1', (select claimed_at from f_step)) ->> 'status', 'unresolved', 'izvrsenje: drugi poziv provideru nije dopusten');
create function pg_temp.f_dokaz() returns jsonb language sql as $$ select jsonb_build_object('responseSha256', repeat('1', 64), 'responseBytes', 3, 'descriptorSha256', repeat('2', 64),
  'descriptorBytes', 3, 'inputTokens', 5, 'outputTokens', 5, 'charged', 300, 'pricingVersion', 'v1') $$;
select pg_temp.pada($$select public.record_agent_provider_response((select (j ->> 'executionId')::uuid from f_ex), gen_random_uuid(), pg_temp.f_dokaz())$$, '42501', 'izvrsenje: tudi token');
select public.record_agent_provider_response((select (j ->> 'executionId')::uuid from f_ex), (select (j ->> 'startToken')::uuid from f_st), pg_temp.f_dokaz());
select pg_temp.pada($$select public.commit_agent_provider_response((select (j ->> 'executionId')::uuid from f_ex))$$, '40901', 'izvrsenje: objava bez uploada');
select pg_temp.posalji((select (j ->> 'manifestId')::uuid from f_st), repeat('1', 64), repeat('2', 64));
select pg_temp.eq(public.commit_agent_provider_response((select (j ->> 'executionId')::uuid from f_ex)) ->> 'status', 'response_ready', 'izvrsenje: odgovor objavljen');
select pg_temp.eq(public.settle_agent_provider_execution((select (j ->> 'executionId')::uuid from f_ex)) ->> 'status', 'settled', 'izvrsenje: naplaceno');
select pg_temp.eq(public.settle_agent_provider_execution((select (j ->> 'executionId')::uuid from f_ex)) ->> 'status', 'already_settled', 'izvrsenje: naplaceno jednom');
select pg_temp.eq((select balance::text from public.katedra_wallets where user_id = 'f0000000-0000-4000-8000-000000000006'), '700', 'izvrsenje: tereti se zapisani iznos');
create temp table f_rez on commit drop as select * from public.reserve_agent_result_payload('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), (select step_id from f_step), 1);
-- Upload s nejasnim ishodom: radnik ga nade, potvrdi samo uz tocnu verziju objekta.
select public.begin_agent_payload_upload((select manifest_id from f_rez), 'body', 'f6000000-0000-4000-8000-000000000006', repeat('3', 64), 3);
select public.finish_agent_payload_upload((select manifest_id from f_rez), 'body', 'f6000000-0000-4000-8000-000000000006', false);
insert into storage.objects (bucket_id, name, version) select 'katedra-temporary-materials', storage_path, 'v7' from f_rez;
select pg_temp.eq((select storage_version from public.claim_agent_payload_upload_reconciliation() where manifest_id = (select manifest_id from f_rez)), 'v7', 'oporavak: nejasan upload na popisu');
select pg_temp.pada($$select public.confirm_agent_payload_upload((select manifest_id from f_rez), 'body', 'f6000000-0000-4000-8000-000000000006', repeat('3', 64), 3, 'v6')$$, '40901', 'oporavak: druga verzija objekta');
select pg_temp.eq(public.confirm_agent_payload_upload((select manifest_id from f_rez), 'body', 'f6000000-0000-4000-8000-000000000006', repeat('3', 64), 3, 'v7'), 'uploaded', 'oporavak: potvrden');
select pg_temp.pada($$insert into public.agent_payload_manifests (user_id, project_id, material_id, storage_bucket, storage_path, manifest_path, expires_at, material_consent_version, material_consent_at)
  values ('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'd7000000-0000-4000-8000-000000000007', 'katedra-temporary-materials', 'f0000000-0000-4000-8000-000000000006/f1000000-0000-4000-8000-000000000001/d7000000-0000-4000-8000-000000000007-body', 'f0000000-0000-4000-8000-000000000006/f1000000-0000-4000-8000-000000000001/d7000000-0000-4000-8000-000000000007.manifest.json', now() + interval '73 hours', 'material-storage-v1', now())$$, '22023', 'cuvar: rok iznad 72 sata');
-- Vlasnik cita materijal i kontekst, ne sirovi odgovor providera.
select pg_temp.kao('authenticated', 'f0000000-0000-4000-8000-000000000006');
select pg_temp.eq((select count(*)::text || '/' || (count(*) filter (where name like '%/executions/%'))::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '5/0', 'radnik: sirovi odgovor nije citljiv vlasniku');
-- Povlacenje materijala opoziva i run koji ga je koristio, sa svim izvedenim kopijama.
select pg_temp.eq((select revoked_run_ids::text from public.withdraw_material_payload_consent('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000006')), (select '{' || run_id || '}' from f_run), 'opoziv: materijal povlaci run');
select pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'katedra-temporary-materials'), '0', 'opoziv: nista vise nije citljivo');
select pg_temp.kao('service_role');
select pg_temp.eq((select status || '/' || payload_cleanup_status || '/' || (snapshot_consent_at is null)::text from public.agent_runs where run_id = (select run_id from f_run)), 'cancelled/deletion_scheduled/true', 'opoziv: run zaustavljen, brisanje zakazano');
select pg_temp.pada($$select public.begin_agent_payload_upload((select manifest_id from f_rez), 'manifest', gen_random_uuid(), repeat('3', 64), 3)$$, '40901', 'opoziv: novi upload odbijen');
select pg_temp.eq((select count(*)::text from public.list_pending_agent_payload_deletions()), '4', 'opoziv: sve cetiri kopije u redu za brisanje');
select pg_temp.eq((select deleted::text from public.finalize_agent_run_payload_deletion('f0000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', (select run_id from f_run), (select array_agg(manifest_id) from public.agent_payload_manifests where run_id = (select run_id from f_run)))), '0', 'opoziv: potvrda bez stvarnog brisanja ne prolazi');
reset role; select pg_temp.pada($$delete from public.agent_payload_manifests where manifest_id = (select manifest_id from f_mat)$$, '40901', 'cuvar: dokaz o datoteci se ne brise prije potvrde');
delete from storage.objects where bucket_id = 'katedra-temporary-materials' and name like 'f0000000-0000-4000-8000-000000000006/%'; select pg_temp.kao('service_role');
select pg_temp.eq((select deleted::text from public.finalize_user_agent_payload_deletion('f0000000-0000-4000-8000-000000000006', (select array_agg(manifest_id) from public.agent_payload_manifests where user_id = 'f0000000-0000-4000-8000-000000000006'))), '4', 'opoziv: potvrda nakon brisanja');
select pg_temp.eq((select payload_cleanup_status from public.agent_runs where run_id = (select run_id from f_run)), 'deleted', 'opoziv: run zabiljezen kao ociscen');

-- ---------------------------------------------------------------- 0223: brisanje racuna s novim tablicama
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'reason', 'manual_review_required', 'brisanje racuna: nerijesen raskid zaustavlja');
update public.withdrawal_requests set status = 'processed' where user_id = 'a0000000-0000-4000-8000-000000000001';
reset role;
insert into public.katedra_request_reservations (request_id, user_id, estimated_charge, status, created_at) values ('smoke-svjeza', 'a0000000-0000-4000-8000-000000000001', 1, 'reserved', now());
select pg_temp.kao('service_role');
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'reason', 'billing_unreconciled', 'brisanje racuna: otvorena rezervacija zaustavlja');
reset role;
update public.katedra_request_reservations set created_at = now() - interval '200 days' where request_id = 'smoke-svjeza';
select pg_temp.kao('service_role');
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'status', 'storage_pending', 'brisanje racuna: pocetak');
select pg_temp.eq((select (prosrc like '%katedra_manuscript_sync%')::text from pg_proc where oid = 'public.academic_account_deletion_finalize(uuid)'::regprocedure), 'true', 'brisanje racuna: 0213 (sinkronizirani rukopis) nije izgubljen');
select pg_temp.eq(public.academic_account_deletion_finalize('a0000000-0000-4000-8000-000000000001') ->> 'status', 'ready_for_identity_deletion', 'brisanje racuna: dovrseno uz povrat, raskid i zivu kopiju');
reset role;
select pg_temp.eq((select count(*)::text from public.agent_payload_manifests where user_id = 'a0000000-0000-4000-8000-000000000001'), '0', 'brisanje racuna: nema redaka privremenih kopija');
select pg_temp.eq((select string_agg(source_table, ',' order by source_table) from public.billing_retention_archive where source_table in ('katedra_pass_refunds', 'withdrawal_requests')), 'katedra_pass_refunds,withdrawal_requests', 'brisanje racuna: arhiva povrata i raskida');
select pg_temp.eq((select count(*)::text from public.billing_retention_archive where payload::text ~ '(smoke-a|ref-1|a0000000)'), '0', 'brisanje racuna: arhiva bez osobnih podataka');
select pg_temp.eq((select count(*)::text from public.katedra_withdrawal_reservations where user_id = 'a0000000-0000-4000-8000-000000000001'), '0', 'brisanje racuna: rezervacije obrisane');
-- Radnik: racun F ima izvrsenja, trag runa i potvrdene kopije; brisanje racuna ih sve mora pokupiti.
select pg_temp.kao('service_role');
select public.academic_account_deletion_begin('f0000000-0000-4000-8000-000000000006');
select pg_temp.eq(public.academic_account_deletion_finalize('f0000000-0000-4000-8000-000000000006') ->> 'status', 'ready_for_identity_deletion', 'brisanje racuna: dovrseno uz izvrsenja radnika');
reset role;
select pg_temp.eq((select count(*)::text from public.agent_provider_executions), '0', 'brisanje racuna: izvrsenja radnika obrisana');
delete from auth.users where id = 'f0000000-0000-4000-8000-000000000006';
