-- Isti smoke nad pocetnim stanjem produkcije, koja vec ima 0104 do 0114 iz PR-a #57.
\set ON_ERROR_STOP on
begin;
\i scripts/katedra-rpc-setup-produkcija.sql
\i scripts/katedra-rpc-tijelo.sql
rollback;
