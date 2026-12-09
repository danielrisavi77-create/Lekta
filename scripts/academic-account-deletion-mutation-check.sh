#!/usr/bin/env bash
# Dokaz da academic-account-deletion smoke GRIZE (0212, Katedra #24).
#
# Iz migracije 0212 se namjerno ukloni jedna zastita i trazi se da smoke padne, i to TOCNO na
# tvrdnji o toj zastiti. Svaka mutacija ide nad svjezom kopijom migracije. Trazi zivu psql vezu,
# isto kao i sam smoke.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIG="$ROOT/supabase/migrations/0212_academic_account_deletion.sql"
SMOKE="$ROOT/scripts/academic-account-deletion-smoke.sql"
BAK="$(mktemp)"
LOG="$(mktemp)"

cleanup() { cp "$BAK" "$MIG"; rm -f "$BAK" "$LOG"; }
trap cleanup EXIT

cp "$MIG" "$BAK"

# mutate <ime> <ocekivana tvrdnja> <stari tekst> <novi tekst>: tocno jedan pogodak, inace stop.
mutate() {
  local name="$1" expect="$2" old="$3" new="$4"
  cp "$BAK" "$MIG"
  python3 - "$MIG" "$old" "$new" <<'PY'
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

mutate 'entitlements se cuvaju 11 godina' 'arhiva naplate cuva najvise 1 godinu' \
  $'select v_row.deletion_id, \'entitlements\', s.j->>\'id\', (s.j->>\'created_at\')::timestamptz,\n         ((s.j->>\'created_at\')::timestamptz + interval \'1 year\')::date,' \
  $'select v_row.deletion_id, \'entitlements\', s.j->>\'id\', (s.j->>\'created_at\')::timestamptz,\n         ((s.j->>\'created_at\')::timestamptz + interval \'11 years\')::date,'

mutate 'residual_tables s search_path public, pg_temp' 'funkcije 0212 imaju prazan search_path' \
  $'security definer\nset search_path = \'\'\nas $$\ndeclare\n  ref record;' \
  $'security definer\nset search_path = public, pg_temp\nas $$\ndeclare\n  ref record;'

echo "OK: sve mutacije 0212 uhvacene."
