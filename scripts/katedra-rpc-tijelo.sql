-- Niz dvaput pa tvrdnje; isto za oba pocetna stanja (katedra-rpc-smoke.sql, katedra-rpc-smoke-produkcija.sql).
\i scripts/katedra-rpc-migracije.sql
-- Vlasnikova izmjena proracuna mora prezivjeti drugi prolaz; drugi prolaz svih migracija je bez promjene.
update public.katedra_pass_budgets set budget_units = 1234567 where work_type = 'seminarski';
\i scripts/katedra-rpc-migracije.sql
do $$ begin
  if (select budget_units from public.katedra_pass_budgets where work_type = 'seminarski') <> 1234567 then
    raise exception 'FAIL idempotencija: drugi prolaz je pregazio vlasnikov proracun';
  end if;
end $$;
update public.katedra_pass_budgets set budget_units = 1000000 where work_type = 'seminarski';
\i scripts/katedra-rpc-assertions.sql
