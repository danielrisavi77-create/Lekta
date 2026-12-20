-- Katedra Pass za specijalisticki i doktorski rad (odluka vlasnika 2026-12-20:
-- specijalisticki 200 EUR, doktorski 500 EUR).
--
-- Lekta ostaje kanonski autoritet proizvoda i entitlementa (vidi 0071). Vrste rada
-- 'specijalisticki' i 'doktorski' vec su dopustene u products/entitlements CHECK-ovima (0207).
-- Ova migracija dodaje dva stabilna kataloska id-a i dopusta autonomni nacin rada agenta i za
-- te Passove (0072 ga je dopustao samo za zavrsni i diplomski). Idempotentno.

insert into public.products (
  id, kind, audience, work_type, slots_total, slot_window_days,
  purchase_window_days, price_eur, sort
) values
  ('katedra_pass_specijalisticki', 'pass', 'retail', 'specijalisticki', 1, 30, 365, 200.00, 203),
  ('katedra_pass_doktorski', 'pass', 'retail', 'doktorski', 1, 60, 730, 500.00, 204)
on conflict (id) do nothing;

insert into public.pricing_changelog (product_id, change_type, new_value, note)
select v.id, 'packaging', v.opis, 'Katedra Pass za specijalisticki i doktorski rad (odluka vlasnika 2026-12-20): novi proizvod.'
  from (values
    ('katedra_pass_specijalisticki', 'katedra pass, 365d prozor, 200.00'),
    ('katedra_pass_doktorski', 'katedra pass, 730d prozor, 500.00')
  ) as v(id, opis)
 where not exists (
   select 1 from public.pricing_changelog c
    where c.product_id = v.id and c.change_type = 'packaging' and c.new_value = v.opis
 );


create or replace function public.enforce_katedra_agent_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  locked_product text;
begin
  select l.product_key
  into locked_product
  from public.katedra_project_locks l
  where l.project_id = new.project_id
    and l.user_id = new.user_id
    and l.status = 'locked';

  if locked_product is null then
    raise exception 'An active locked Katedra project is required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.entitlements e
    where e.user_id = new.user_id
      and e.academic_project_id = new.project_id
      and e.product_id = ('katedra_pass_' || locked_product)
      and e.status = 'active'
      and e.purchase_expires_at > now()
  ) then
    raise exception 'An exact active Katedra Pass is required for this project' using errcode = '42501';
  end if;

  if tg_table_name = 'agent_runs'
     and new.mode = 'autonomous'
     and locked_product not in ('zavrsni', 'diplomski', 'specijalisticki', 'doktorski') then
    raise exception 'Autonomous runs are not available for this project tier' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_katedra_agent_run_scope on public.agent_runs;
create trigger enforce_katedra_agent_run_scope
before insert on public.agent_runs
for each row execute function public.enforce_katedra_agent_scope();

drop trigger if exists enforce_katedra_agent_payload_scope on public.agent_payload_manifests;
create trigger enforce_katedra_agent_payload_scope
before insert on public.agent_payload_manifests
for each row execute function public.enforce_katedra_agent_scope();

revoke all on function public.enforce_katedra_agent_scope() from public, anon, authenticated;
