-- Katedra: uloga pozivatelja na jednom mjestu.
--
-- Problem: SECURITY DEFINER funkcije iz 0067 do 0083 citaju ulogu iz
-- current_setting('request.jwt.claim.role'). Noviji PostgREST (izmjereno: 13.0.5 i 16.8) postavlja
-- samo JSON postavku request.jwt.claims, pa i pravi service_role dobije 42501 ("Only service role
-- may ..."): rezervacija, naplata, zakljucavanje projekta i materijali u Katedri ne rade.
-- 0200 do 0202 (lokalni popravak u Lekti) nisu pogodene: SECURITY INVOKER su i prvo gledaju current_user.
--
-- Rjesenje: jedna funkcija, public.katedra_request_role(), cita oba oblika. Kad postoji
-- request.jwt.claims, vrijedi samo on (nema uloge = prazno = odbijeno); stara postavka vrijedi samo bez njega.
-- Tijela postojecih funkcija se ne prepisuju: u zivoj definiciji mijenja se samo izvor uloge, pa
-- potpis, vlasnik, prava, search_path i logika ostaju kakvi jesu.
--
-- Idempotentno: drugi prolaz ne nalazi stari izraz i ne mijenja nista.

-- Baza koja vec ima siri agentni ugovor (0104 do 0113 iz PR-a #57, rucno primijenjen na stagingu) staje
-- OVDJE, prije ijedne promjene iz niza 0218 do 0227, da nijedna ne prode na pola.
do $$
begin
  if exists (
    select 1 from pg_attribute a
    where a.attrelid = to_regclass('public.agent_runs') and a.attname = 'snapshot_consent_version'
      and not a.attisdropped
  ) then
    raise exception 'KATEDRA_0218: baza vec ima agentni ugovor iz PR-a #57 (agent_runs.snapshot_consent_version); niz 0218 do 0227 bi ga suzio. Vidi opis PR-a #535.';
  end if;
end $$;

create or replace function public.katedra_request_role()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is not null
      then coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '')
    else coalesce(current_setting('request.jwt.claim.role', true), '')
  end
$$;

alter function public.katedra_request_role() owner to postgres;
revoke all on function public.katedra_request_role() from public, anon, authenticated;
grant execute on function public.katedra_request_role() to service_role;

comment on function public.katedra_request_role() is
  'Uloga iz JWT-a zahtjeva; jedini izvor uloge za Katedrine i agentske SECURITY DEFINER funkcije.';

do $$
declare
  stari constant text := 'current_setting\(\s*''request\.jwt\.claim\.role''\s*,\s*true\s*\)';
  f record;
  ostatak text;
begin
  for f in
    select p.oid, pg_get_functiondef(p.oid) as def
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prokind = 'f'
      and p.prosecdef
      and p.proname <> 'katedra_request_role'
      and p.prosrc ~ stari
  loop
    execute regexp_replace(f.def, stari, 'public.katedra_request_role()', 'g');
  end loop;

  -- Zatvoreno: ako je ijedna SECURITY DEFINER funkcija ostala na starom izrazu, migracija pada.
  select string_agg(p.oid::regprocedure::text, ', ') into ostatak
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.prosecdef
    and p.proname <> 'katedra_request_role'
    and p.prosrc like '%request.jwt.claim.role%';
  if ostatak is not null then
    raise exception 'KATEDRA_ULOGA: stari izvor uloge ostao je u: %', ostatak;
  end if;
end $$;

notify pgrst, 'reload schema';
