-- Tvrdnje za 0218 do 0225. Pokrece ih katedra-rpc-smoke.sql (goli postgres), a nad SVJEZOM lokalnom
-- Supabase bazom: psql "$DB_URL" -v ON_ERROR_STOP=1 -c 'begin' ... -f ovo -c 'rollback' (jedna sesija).
-- Uloga se glumi oblikom koji daje noviji PostgREST: SET ROLE i request.jwt.claims.

create function pg_temp.kao(uloga text, sub text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('role', uloga, 'sub', sub))::text, true);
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
    'katedra_has_exact_pass', 'guard_material_payload_custody', 'guard_material_payload_delete', 'lock_paid_project',
    'academic_account_deletion_finalize', 'academic_account_manual_review', 'academic_account_unreconciled_billing'];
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
  foreach r in array array['list_active_agent_payloads(uuid,uuid)', 'list_material_payload_privacy(uuid,uuid,uuid)', 'withdraw_material_payload_consent(uuid,uuid,text)'] loop
    if has_function_privilege('anon', 'public.' || r, 'execute') then raise exception 'FAIL prava: anon smije izvrsiti %', r; end if;
  end loop;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
             and p.proname <> 'katedra_request_role' and p.prosrc like '%request.jwt.claim.role%') then
    raise exception 'FAIL uloga: stari izvor uloge jos postoji';
  end if;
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
select public.record_katedra_pass_refund('cs_dup', (select t from najam), 're_smoke1', 'succeeded', null);
select pg_temp.eq(public.claim_katedra_pass_refund('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'cs_dup', 'pi_dup', 2990, 'eur') ->> 'refund_id', 're_smoke1', 'povrat: uspjeh je konacan, bez novog povrata');
select pg_temp.eq(public.read_katedra_pass_refund('cs_dup') ->> 'status', 'succeeded', 'povrat: webhook vidi ishod');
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
select pg_temp.pada($$delete from public.agent_payload_manifests where manifest_id = (select manifest_id from mat)$$, '40901', 'materijal: redak ostaje dok objekt postoji');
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

-- ---------------------------------------------------------------- 0225: red za brisanje
-- Istekla (kontekst runa, bez pristanka na materijal), povucena s neuspjelim brisanjem i ziva kopija.
reset role;
insert into public.agent_runs (run_id, user_id, project_id, mode, source_policy) values
  ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'guided', 'uploaded_only');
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
reset role; delete from storage.objects where name in (select put || '.json' from red); select pg_temp.kao('service_role');

-- ---------------------------------------------------------------- 0223: brisanje racuna s novim tablicama
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'reason', 'manual_review_required', 'brisanje racuna: nerijesen raskid zaustavlja');
update public.withdrawal_requests set status = 'processed' where user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.eq(public.academic_account_deletion_begin('a0000000-0000-4000-8000-000000000001') ->> 'status', 'storage_pending', 'brisanje racuna: pocetak');
select pg_temp.eq(public.academic_account_deletion_finalize('a0000000-0000-4000-8000-000000000001') ->> 'status', 'ready_for_identity_deletion', 'brisanje racuna: dovrseno uz povrat i raskid');
reset role;
select pg_temp.eq((select string_agg(source_table, ',' order by source_table) from public.billing_retention_archive where source_table in ('katedra_pass_refunds', 'withdrawal_requests')), 'katedra_pass_refunds,withdrawal_requests', 'brisanje racuna: arhiva povrata i raskida');
select pg_temp.eq((select count(*)::text from public.billing_retention_archive where payload::text ~ '(smoke-a|ref-1|a0000000)'), '0', 'brisanje racuna: arhiva bez osobnih podataka');
select pg_temp.eq((select count(*)::text from public.katedra_withdrawal_reservations where user_id = 'a0000000-0000-4000-8000-000000000001'), '0', 'brisanje racuna: rezervacije obrisane');
