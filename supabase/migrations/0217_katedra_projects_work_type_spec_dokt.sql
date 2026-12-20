-- Katedra v1 tablica katedra_projects: naslijedeni kod vrste rada prihvaca i
-- 'p' (specijalisticki) i 'r' (doktorski) (odluka vlasnika 2026-12-20, uz 0216).
-- 0035 je dopustala samo s/z/d, pa bi PUT /api/state za te projekte pao na CHECK-u.
-- work_type_canonical vec dopusta 'specialist' i 'doctoral'; Katedra ga uvijek salje.
-- Idempotentno: stari CHECK (automatsko ime iz 0035) se mijenja istim imenom.

alter table public.katedra_projects
  drop constraint if exists katedra_projects_work_type_check;

alter table public.katedra_projects
  add constraint katedra_projects_work_type_check
  check (work_type in ('s', 'z', 'd', 'p', 'r'));
