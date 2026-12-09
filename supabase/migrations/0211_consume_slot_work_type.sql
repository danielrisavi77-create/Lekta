-- 0211_consume_slot_work_type.sql
--
-- L2 (audit naplate 2026-12): consume_slot_and_bind (0007) trosi pravo po id-u, korisniku, statusu,
-- roku i broju slotova, ali NE provjerava da vrsta rada zahtjeva (p_work_type) odgovara vrsti rada
-- prava. Edge funkcije biraju pravo iste vrste (decideReportAccess), pa je ovo obrana u dubini: RPC
-- sam ne smije vezati slot vrste X na pravo vrste Y (npr. jeftinije seminarsko pravo za doktorski
-- slot), ma tko ga zvao sa servisnom ulogom.
--
-- Uz to vlasnik SECURITY DEFINER funkcije postaje izricit (`postgres`, konvencija 0207 i 0209) i
-- search_path prazan uz potpuno kvalificirana imena. Potpis i povratni tip su isti kao u 0007, pa
-- `create or replace` zamjenjuje funkciju na mjestu (grantovi ostaju, a ovdje se svejedno ponavljaju).
--
-- Idempotentno: create or replace, alter owner, revoke i grant su ponovljivi.
-- Primjena: samo `supabase db push` (vlasnik). Edge pozivatelji (generate-report, repair-docx) se ne mijenjaju.

create or replace function public.consume_slot_and_bind(
  p_entitlement_id uuid,
  p_user_id uuid,
  p_work_type text,
  p_fingerprint jsonb,
  p_label text,
  p_slot_expires_at timestamptz,
  p_profile_ref text default null,
  p_coverage_tier smallint default null
) returns public.document_slots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated int;
  v_slot public.document_slots;
begin
  -- Vrsta rada prava mora biti tocno vrsta rada zahtjeva; NULL p_work_type ne odgovara nicemu.
  update public.entitlements
     set slots_used = slots_used + 1
   where id = p_entitlement_id
     and user_id = p_user_id
     and work_type = p_work_type
     and status = 'active'
     and purchase_expires_at > now()
     and slots_used < slots_total;
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'no_slot_available' using errcode = 'check_violation';
  end if;

  insert into public.document_slots
    (entitlement_id, user_id, work_type, fingerprint, label, slot_expires_at, profile_ref, coverage_tier)
  values
    (p_entitlement_id, p_user_id, p_work_type, p_fingerprint, p_label, p_slot_expires_at, p_profile_ref, p_coverage_tier)
  returning * into v_slot;

  return v_slot;
end;
$$;

-- Vlasnik je izricit: SECURITY DEFINER se izvodi s pravima vlasnika, koji ne smije ovisiti o ulozi
-- koja je primijenila migraciju (Codex PR #217 M4, isti obrazac kao 0207 i 0209).
alter function public.consume_slot_and_bind(uuid, uuid, text, jsonb, text, timestamptz, text, smallint)
  owner to postgres;
revoke all on function public.consume_slot_and_bind(uuid, uuid, text, jsonb, text, timestamptz, text, smallint)
  from public, anon, authenticated;
grant execute on function public.consume_slot_and_bind(uuid, uuid, text, jsonb, text, timestamptz, text, smallint)
  to service_role;
