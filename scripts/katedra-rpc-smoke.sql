-- Smoke za 0218 do 0227: Katedra od Passa do pisanja, raskida i materijala.
-- Vrti se u transakciji koja se vraca. Tvrdnje su u katedra-rpc-assertions.sql i mogu se pokrenuti i nad
-- pravom lokalnom Supabase bazom sa svim migracijama (vidi zaglavlje te datoteke).
\set ON_ERROR_STOP on
begin;
\i scripts/katedra-rpc-setup.sql
\i supabase/migrations/0218_katedra_uloga_poziva.sql
\i supabase/migrations/0219_katedra_pass_budget.sql
\i supabase/migrations/0220_katedra_authorize_project_ai.sql
\i supabase/migrations/0221_katedra_pass_refunds.sql
\i supabase/migrations/0222_katedra_withdrawal.sql
\i supabase/migrations/0223_katedra_brisanje_racuna_dopuna.sql
\i supabase/migrations/0224_katedra_material_custody.sql
\i supabase/migrations/0225_katedra_payload_retention.sql
\i supabase/migrations/0226_katedra_naplata_poravnanje.sql
\i supabase/migrations/0227_katedra_pass_povrat_i_kupnja.sql
-- Vlasnikova izmjena proracuna mora prezivjeti drugi prolaz; drugi prolaz svih migracija je bez promjene.
update public.katedra_pass_budgets set budget_units = 1234567 where work_type = 'seminarski';
\i supabase/migrations/0218_katedra_uloga_poziva.sql
\i supabase/migrations/0219_katedra_pass_budget.sql
\i supabase/migrations/0220_katedra_authorize_project_ai.sql
\i supabase/migrations/0221_katedra_pass_refunds.sql
\i supabase/migrations/0222_katedra_withdrawal.sql
\i supabase/migrations/0223_katedra_brisanje_racuna_dopuna.sql
\i supabase/migrations/0224_katedra_material_custody.sql
\i supabase/migrations/0225_katedra_payload_retention.sql
\i supabase/migrations/0226_katedra_naplata_poravnanje.sql
\i supabase/migrations/0227_katedra_pass_povrat_i_kupnja.sql
do $$ begin
  if (select budget_units from public.katedra_pass_budgets where work_type = 'seminarski') <> 1234567 then
    raise exception 'FAIL idempotencija: drugi prolaz je pregazio vlasnikov proracun';
  end if;
end $$;
update public.katedra_pass_budgets set budget_units = 1000000 where work_type = 'seminarski';
\i scripts/katedra-rpc-assertions.sql
rollback;
