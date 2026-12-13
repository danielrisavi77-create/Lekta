-- 0213: rokovi arhive naplate po zakonu (nastavak 0212, Katedra #24; odluka 2026-12-09).
--
-- ZASTO. 0212 je svaki redak `billing_retention_archive` cuvala do `dogadaj + 1 godina`. Za isprave o
-- placanju to je prekratko:
--   * Zakon o racunovodstvu (izmjena NN 151/2025): knjigovodstvene isprave (racuni, isprave o
--     placanju) cuvaju se najmanje 11 godina, a rok tece od kraja poslovne godine na koju se odnose.
--   * Opci porezni zakon: 10 godina od pocetka zastare (krace od gornjeg, pa ga 11 godina pokriva).
--   * GDPR cl. 17(3)(b): nakon brisanja racuna smije ostati samo ono sto zakonska obveza trazi.
-- Zato dva razreda:
--   ISPRAVA O PLACANJU (stvarna uplata ili povrat novca): cuva se do 31.12. godine dogadaja + 11
--     godina. Godina dogadaja je poslovna godina u Hrvatskoj, dakle po Europe/Zagreb. Payload smije
--     nositi SAMO polja isprave (iznos, valuta, datum, vanjski id placanja ili racuna, opis usluge,
--     status povrata); sve ostalo se uklanja.
--   SVE OSTALO (pravo i potrosnja kredita, stanje novcanika, pristanci, lockovi, garancijski
--     ishodi): najvise 1 godina od dogadaja (odluka vlasnika), kao u 0212 (datum po UTC-u, isti
--     izracun koji je 0212 upisala na Supabaseu). Pristanak na odricanje od prava na odustanak
--     (`checkout_consents.consent_text`) je dokaz za potrosacki spor ciji je rok kraci; ostaje 1 godina.
--
-- KAKO. Pravilo zivi na JEDNOM mjestu, u BEFORE INSERT OR UPDATE okidacu na arhivi:
-- `retain_until` i suzenje payloada racunaju se iz `source_table` i `occurred_at`, bez obzira na
-- vrijednost koju pisac posalje. Tako finalize iz 0212 (koji sam upisuje +1 godinu) ostaje
-- nepromijenjen: brisanje racuna i njegov dokaz se ne kopiraju ni ne diraju, a svaki buduci pisac
-- arhive dobiva isto zakonsko pravilo. Neklasificiran izvor pada u kraci razred (1 godina): greska
-- u klasifikaciji smije skratiti cuvanje, nikad ga tiho produljiti.
--
-- Postojeci redci (vec arhivirani pod 0212) popravljaju se istim okidacem: `update` dira samo retke
-- ciji se rok ili payload razlikuje od pravila, pa je drugi prolaz migracije no-op.
--
-- CISCENJE. `billing_retention_purge_expired()` brise retke s `retain_until < current_date` (redak
-- je cuvan ukljucivo do retain_until) i vraca broj obrisanih; pg_cron je zove svaki dan. pg_cron je
-- OBVEZAN kao u 0209: bez njega migracija pada (55000) umjesto da tiho prode bez ciscenja.
--
-- Idempotentno: `create or replace function`, `drop trigger if exists`, ciljani `update`, a revoke,
-- grant, comment i zakazivanje se mogu ponoviti. SIGURNOST: sve funkcije imaju `set search_path = ''`.

-- ---------------------------------------------------------------------------
-- 1. Klasifikacija: koji izvor je isprava o placanju i koja polja isprava smije nositi
-- ---------------------------------------------------------------------------
-- NULL = izvor NIJE isprava o placanju (razred "ostalo", najvise 1 godina).
--   entitlements:  kupnja prava (Stripe/MoR order_id, paid_amount_cents, povrat refunded_cents,
--                  uplata nadogradnje upgrade_order_id/upgrade_paid_cents). status = active,
--                  refunded ili void (status povrata); product_id, offer_code i work_type = opis usluge.
--   manual_orders: narudzba placena kod providera (order_id iz webhooka), status ukljucuje refunded.
--   katedra_topups: uplata kredita (stripe_session_id, amount_eur u EUR, tokens = kolicina usluge).
create or replace function public.billing_retention_payment_fields(p_source_table text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_source_table
    when 'entitlements' then array[
      'provider', 'order_id', 'product_id', 'offer_code', 'work_type', 'status',
      'paid_amount_cents', 'refunded_cents', 'upgrade_order_id', 'upgrade_paid_cents',
      'upgraded_at', 'created_at']
    when 'manual_orders' then array[
      'provider', 'order_id', 'product_id', 'status', 'created_at']
    when 'katedra_topups' then array[
      'stripe_session_id', 'amount_eur', 'tokens', 'created_at']
    else null
  end
$$;

-- Rok cuvanja. Isprava: 31.12. (godina dogadaja po Europe/Zagreb + 11). Ostalo: dogadaj + 1 godina
-- po UTC-u. Bez datuma dogadaja nema ni pouzdanog roka; pozivatelj tada daje vrijeme arhiviranja.
create or replace function public.billing_retention_retain_until(p_source_table text, p_occurred_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
    when p_occurred_at is null then null
    when public.billing_retention_payment_fields(p_source_table) is not null then
      make_date(extract(year from (p_occurred_at at time zone 'Europe/Zagreb'))::int + 11, 12, 31)
    else ((p_occurred_at at time zone 'UTC') + interval '1 year')::date
  end
$$;

-- Payload isprave suzen na dopustena polja; payload ostalih izvora ostaje kakav je.
create or replace function public.billing_retention_payload(p_source_table text, p_payload jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when public.billing_retention_payment_fields(p_source_table) is null then p_payload
    else coalesce((
      select jsonb_object_agg(e.key, e.value)
      from jsonb_each(p_payload) e
      where e.key = any (public.billing_retention_payment_fields(p_source_table))
    ), '{}'::jsonb)
  end
$$;

revoke all on function public.billing_retention_payment_fields(text) from public, anon, authenticated;
revoke all on function public.billing_retention_retain_until(text, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_retention_payload(text, jsonb) from public, anon, authenticated;
alter function public.billing_retention_payment_fields(text) owner to postgres;
alter function public.billing_retention_retain_until(text, timestamptz) owner to postgres;
alter function public.billing_retention_payload(text, jsonb) owner to postgres;

-- ---------------------------------------------------------------------------
-- 2. Okidac: pravilo vrijedi za svaki upis i svaku izmjenu arhive
-- ---------------------------------------------------------------------------
create or replace function public.billing_retention_archive_policy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.retain_until := public.billing_retention_retain_until(
    new.source_table, coalesce(new.occurred_at, new.archived_at, now()));
  new.payload := public.billing_retention_payload(new.source_table, new.payload);
  return new;
end $$;

revoke all on function public.billing_retention_archive_policy() from public, anon, authenticated;
alter function public.billing_retention_archive_policy() owner to postgres;

drop trigger if exists billing_retention_archive_policy on public.billing_retention_archive;
create trigger billing_retention_archive_policy
  before insert or update on public.billing_retention_archive
  for each row execute function public.billing_retention_archive_policy();

-- ---------------------------------------------------------------------------
-- 3. Popravak redaka koje je 0212 vec arhivirala
-- ---------------------------------------------------------------------------
-- Okidac preracunava rok i payload; `where` bira samo retke koji odstupaju, pa drugi prolaz ne dira
-- nijedan redak.
update public.billing_retention_archive a
set payload = a.payload
where a.retain_until is distinct from public.billing_retention_retain_until(
        a.source_table, coalesce(a.occurred_at, a.archived_at))
   or a.payload is distinct from public.billing_retention_payload(a.source_table, a.payload);

-- ---------------------------------------------------------------------------
-- 4. Ciscenje isteklog
-- ---------------------------------------------------------------------------
create or replace function public.billing_retention_purge_expired()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n bigint;
begin
  delete from public.billing_retention_archive a where a.retain_until < current_date;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.billing_retention_purge_expired() from public, anon, authenticated;
alter function public.billing_retention_purge_expired() owner to postgres;
grant execute on function public.billing_retention_purge_expired() to service_role;

-- Dnevno u 03:50 UTC (obrazac iz 0209). Drugi prolaz ne dira posao kad su raspored i naredba isti.
do $$
declare
  v_name constant text := 'purge-billing-retention-archive';
  v_schedule constant text := '50 3 * * *';
  v_command constant text := 'select public.billing_retention_purge_expired();';
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null or to_regclass('cron.job') is null then
    raise exception '0213: pg_cron nije dostupan, ciscenje arhive naplate se ne moze zakazati'
      using errcode = '55000';
  end if;
  if exists (select 1 from cron.job where jobname = v_name and schedule = v_schedule and command = v_command) then
    return;
  end if;
  if exists (select 1 from cron.job where jobname = v_name) then
    perform cron.unschedule(v_name);
  end if;
  perform cron.schedule(v_name, v_schedule, v_command);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Komentar tablice
-- ---------------------------------------------------------------------------
comment on table public.billing_retention_archive is
  'Zapisi naplate sacuvani pri brisanju racuna (Katedra #24). Bez user_id. Odluka 2026-12-09: isprave o placanju (entitlements, manual_orders, katedra_topups) do 31.12. godine dogadaja + 11 godina, samo polja isprave (Zakon o racunovodstvu, izmjena NN 151/2025; Opci porezni zakon; GDPR cl. 17(3)(b)); sve ostalo najvise 1 godina od dogadaja (odluka vlasnika). Rok i payload postavlja okidac billing_retention_archive_policy; istekle retke dnevno brise billing_retention_purge_expired (pg_cron).';
