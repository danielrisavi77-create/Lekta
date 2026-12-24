-- Pocetno stanje A: cista baza iz mastera, bez 0104 do 0114. Osnova i zatim migracije koje niz mijenja.
\i scripts/katedra-rpc-setup-osnova.sql
\i supabase/migrations/0212_academic_account_deletion.sql
\i supabase/migrations/0216_katedra_pass_specijalisticki_doktorski.sql

-- Zateceno stanje (golden): uz oblik postavki koji daje noviji PostgREST service_role je odbijen.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$ begin
  perform public.katedra_reserve_request('11111111-1111-4111-8111-111111111111', 'golden', 1);
  raise exception 'GOLDEN: prije 0218 poziv je morao pasti';
exception when insufficient_privilege then raise notice 'ok: golden, prije 0218 service_role dobije 42501';
end $$;
