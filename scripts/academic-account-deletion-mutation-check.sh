#!/usr/bin/env bash
# Dokaz da academic-account-deletion smoke GRIZE (0212 i 0213, Katedra #24).
#
# Iz migracije 0212 ili 0213 se namjerno ukloni jedna zastita i trazi se da smoke padne, i to TOCNO na
# tvrdnji o toj zastiti. Svaka mutacija ide nad svjezom kopijom migracije. Trazi zivu psql vezu,
# isto kao i sam smoke.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIG="$ROOT/supabase/migrations/0212_academic_account_deletion.sql"
MIG13="$ROOT/supabase/migrations/0213_billing_retention_po_zakonu.sql"
SMOKE="$ROOT/scripts/academic-account-deletion-smoke.sql"
BAK="$(mktemp)"
BAK13="$(mktemp)"
LOG="$(mktemp)"

cleanup() { cp "$BAK" "$MIG"; cp "$BAK13" "$MIG13"; rm -f "$BAK" "$BAK13" "$LOG"; }
trap cleanup EXIT

cp "$MIG" "$BAK"
cp "$MIG13" "$BAK13"

# mutate <ime> <ocekivana tvrdnja> <stari tekst> <novi tekst> [0213]: tocno jedan pogodak, inace
# stop. Peti argument `0213` mutira 0213 umjesto 0212; obje migracije se prije svake mutacije vracaju.
mutate() {
  local name="$1" expect="$2" old="$3" new="$4" target="$MIG"
  [ "${5:-}" = "0213" ] && target="$MIG13"
  cp "$BAK" "$MIG"
  cp "$BAK13" "$MIG13"
  python3 - "$target" "$old" "$new" <<'PY'
import sys
path, old, new = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(path, encoding='utf-8').read()
if src.count(old) != 1:
    sys.exit('mutacijska meta nije nadjena tocno jednom; azuriraj ovu skriptu zajedno s migracijom')
open(path, 'w', encoding='utf-8').write(src.replace(old, new))
PY
  if (cd "$ROOT" && psql -v ON_ERROR_STOP=1 -f "$SMOKE") > "$LOG" 2>&1; then
    echo "FAIL: smoke je PROSAO uz mutaciju '$name', dakle je ne mjeri." >&2
    exit 1
  fi
  if ! grep -qF "$expect" "$LOG"; then
    echo "FAIL: smoke je uz mutaciju '$name' pao, ali NE na tvrdnji '$expect':" >&2
    cat "$LOG" >&2
    exit 1
  fi
  echo "OK: mutacija '$name' uhvacena na tvrdnji '$expect'."
}

mutate 'finalize bez dokaza Storagea' 'finalize odbija dok ima objekata' \
  $'  select count(*) into v_remaining from public.academic_account_storage_objects(p_user_id);\n  if v_remaining > 0 then\n    update' \
  $'  v_remaining := 0; -- MUTACIJA\n  if v_remaining > 0 then\n    update'

mutate 'entitlements se ne arhiviraju' 'arhiva ima 9 zapisa' \
  'from public.entitlements e where e.user_id = p_user_id) s' \
  'from public.entitlements e where false) s'

mutate 'bez provjere ostatka iz kataloga' 'ostatak iz kataloga rusi finalize' \
  $'  if cardinality(v_residual) > 0 then\n    raise exception' \
  $'  if false then -- MUTACIJA\n    raise exception'

mutate 'pending_reconciliation ne blokira' 'neporavnana naplata blokira begin' \
  "a.status in ('reserved', 'pending_reconciliation')" \
  "a.status in ('reserved')"

mutate 'bez izricitog prava service_role na begin' 'permission denied for function academic_account_deletion_begin' \
  $'grant execute on function public.academic_account_deletion_begin(uuid) to service_role;\n' \
  $'-- MUTACIJA: bez granta\n'

mutate 'admin racun se brise automatski' 'admin racun blokira begin' \
  "if v_hit then v_found := v_found || 'admin_users'::text; end if;" \
  "-- MUTACIJA: admin se ne provjerava"

mutate 'repair_attempt_log (bez FK) ostaje' 'repair_inflight i repair_attempt_log A obrisani' \
  "'academic_demo_usage', 'repair_inflight', 'repair_attempt_log'" \
  "'academic_demo_usage'"

mutate 'Lektini bucketi izvan obuhvata Storage dokaza' 'begin vraca tocno 5 objekata' \
  "'academic-project-files', 'repair', 'guarantee-evidence')" \
  "'academic-project-files')"

mutate '0212 sama: entitlements +11 godina (prije 0213)' 'arhiva naplate cuva najvise 1 godinu' \
  $'select v_row.deletion_id, \'entitlements\', s.j->>\'id\', (s.j->>\'created_at\')::timestamptz,\n         ((s.j->>\'created_at\')::timestamptz + interval \'1 year\')::date,' \
  $'select v_row.deletion_id, \'entitlements\', s.j->>\'id\', (s.j->>\'created_at\')::timestamptz,\n         ((s.j->>\'created_at\')::timestamptz + interval \'11 years\')::date,'

mutate 'residual_tables s search_path public, pg_temp' 'funkcije 0212 imaju prazan search_path' \
  $'security definer\nset search_path = \'\'\nas $$\ndeclare\n  ref record;' \
  $'security definer\nset search_path = public, pg_temp\nas $$\ndeclare\n  ref record;'

# 0213: zakonski rokovi arhive naplate i ciscenje isteklog.
mutate 'isprava o placanju na +1 godinu' 'isprave o placanju: 31.12. godine dogadaja (Europe/Zagreb) + 11 godina' \
  "make_date(extract(year from (p_occurred_at at time zone 'Europe/Zagreb'))::int + 11, 12, 31)" \
  "((p_occurred_at at time zone 'UTC') + interval '1 year')::date" 0213

mutate 'ostali zapisi na +11 godina' 'ostali zapisi: dogadaj + 1 godina' \
  "else ((p_occurred_at at time zone 'UTC') + interval '1 year')::date" \
  "else ((p_occurred_at at time zone 'UTC') + interval '11 years')::date" 0213

mutate 'payload isprave se ne suzava' 'payload isprave nosi samo polja isprave' \
  "when public.billing_retention_payment_fields(p_source_table) is null then p_payload" \
  "when true then p_payload" 0213

mutate 'postojeci redci se ne popravljaju' 'isprave o placanju: 31.12. godine dogadaja (Europe/Zagreb) + 11 godina' \
  $'update public.billing_retention_archive a\nset payload = a.payload\nwhere' \
  $'update public.billing_retention_archive a\nset payload = a.payload\nwhere false and' 0213

mutate 'purge brise i neistekle' 'purge vraca broj obrisanih (samo istekli)' \
  "delete from public.billing_retention_archive a where a.retain_until < current_date;" \
  "delete from public.billing_retention_archive a where a.retain_until < current_date + 7;" 0213

mutate 'purge executable za authenticated' 'purge smije zvati samo service_role' \
  "grant execute on function public.billing_retention_purge_expired() to service_role;" \
  "grant execute on function public.billing_retention_purge_expired() to service_role, authenticated;" 0213

mutate 'purge s search_path public' 'funkcije 0213 imaju prazan search_path' \
  $'security definer\nset search_path = \'\'' \
  $'security definer\nset search_path = public' 0213

echo "OK: sve mutacije 0212 i 0213 uhvacene."
