-- Pocetno stanje B: produkcija. Ona ima i 0104 do 0114 iz PR-a #57 (nespojen), kojih u supabase/migrations
-- nema jer su brojevi ispod 0200 rezervirani. Kopije u tests/fixtures/katedra-produkcija su doslovan tekst
-- iz grane tog PR-a; otisci su 2026-12-24 usporedeni sa supabase_migrations.schema_migrations produkcije.
\i scripts/katedra-rpc-setup-osnova.sql
\i tests/fixtures/katedra-produkcija/0104_agent_snapshot_privacy_and_cleanup.sql
\i tests/fixtures/katedra-produkcija/0105_agent_payload_deletion_authority.sql
\i tests/fixtures/katedra-produkcija/0106_atomic_agent_context.sql
\i tests/fixtures/katedra-produkcija/0107_agent_context_plan_approval.sql
\i tests/fixtures/katedra-produkcija/0108_katedra_refund_reconciliation.sql
\i tests/fixtures/katedra-produkcija/0109_katedra_billing_reconciliation.sql
\i tests/fixtures/katedra-produkcija/0110_katedra_billing_usage_evidence.sql
\i tests/fixtures/katedra-produkcija/0111_revoke_agent_run_consent.sql
\i tests/fixtures/katedra-produkcija/0112_agent_payload_upload_intents.sql
\i tests/fixtures/katedra-produkcija/0113_material_payload_custody.sql
\i tests/fixtures/katedra-produkcija/0114_agent_provider_execution_recovery.sql
\i supabase/migrations/0212_academic_account_deletion.sql
\i supabase/migrations/0216_katedra_pass_specijalisticki_doktorski.sql

-- Zateceno stanje (golden): uz oblik postavki koji daje noviji PostgREST service_role je odbijen.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$ begin
  perform public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'golden', 1);
  raise exception 'GOLDEN: prije 0218 poziv je morao pasti';
exception when insufficient_privilege then raise notice 'ok: golden, prije 0218 service_role dobije 42501';
end $$;
