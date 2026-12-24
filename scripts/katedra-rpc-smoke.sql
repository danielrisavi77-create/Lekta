-- Smoke za 0218 do 0228: Katedra od Passa do pisanja, raskida, materijala i agentnog radnika.
-- Vrti se u transakciji koja se vraca. Tvrdnje su u katedra-rpc-assertions.sql i mogu se pokrenuti i nad
-- pravom lokalnom Supabase bazom sa svim migracijama (vidi zaglavlje te datoteke).
\set ON_ERROR_STOP on
begin;
\i scripts/katedra-rpc-setup.sql
\i scripts/katedra-rpc-tijelo.sql
rollback;
