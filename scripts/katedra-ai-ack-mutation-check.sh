#!/usr/bin/env bash
# Dokaz da katedra-ai-ack smoke GRIZE (0214, zapis potvrde mentorova dopustenja).
#
# Iz migracije 0214 se namjerno ukloni jedna zastita i trazi se da smoke padne, i to TOCNO na
# tvrdnji o toj zastiti. Svaka mutacija ide nad svjezom kopijom migracije. Trazi zivu psql vezu,
# isto kao i sam smoke.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIG="$ROOT/supabase/migrations/0214_katedra_ai_ack_guard.sql"
SMOKE="$ROOT/scripts/katedra-ai-ack-smoke.sql"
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

mutate 'okidac propusta svaki upis' 'FAIL izravni UPDATE aiAck odbijen' \
  "if current_setting('katedra.ai_ack_writer', true) is not distinct from 'rpc'" \
  'if true'

mutate 'INSERT grana bez usporedbe s postojecim retkom' 'FAIL upsert s nepromijenjenim aiAck odbijen' \
  'where k.user_id = new.user_id and k.guest_project_id = new.guest_project_id;' \
  'where false;'

mutate 'RPC ne postavlja GUC' 'FAIL RPC upis odbijen' \
  "perform set_config('katedra.ai_ack_writer', 'rpc', true);" \
  'perform 1;'

mutate 'GUC ostaje postavljen nakon RPC-a' 'FAIL upsert s krivotvorenim at odbijen' \
  "perform set_config('katedra.ai_ack_writer', '', true);" \
  'perform 1;'

mutate 'vrijeme nije posluziteljsko' 'FAIL RPC zapis' \
  "'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')," \
  "'at', '2020-01-01T00:00:00.000Z',"

mutate 'RPC bez provjere vlasnika' 'FAIL tudi projekt po project_id' \
  'where k.user_id = uid and (k.project_id = p_project_id or k.guest_project_id = p_project_id)' \
  'where (k.project_id = p_project_id or k.guest_project_id = p_project_id)'

mutate 'RPC bez provjere verzije izjave' 'FAIL kriva verzija izjave' \
  "if p_statement_version is distinct from 'mentor-ai-v1' then" \
  'if false then'

mutate 'anon dobiva execute' 'FAIL anon ima execute' \
  'grant execute on function public.katedra_set_ai_ack(text, text, text[], text) to authenticated;' \
  'grant execute on function public.katedra_set_ai_ack(text, text, text[], text) to authenticated, anon;'

mutate 'vlasnik baze zaobilazi okidac' 'FAIL postgres bez GUC-a odbijen' \
  "or current_user = 'service_role' then" \
  "or current_user in ('service_role', 'postgres') then"

echo 'katedra-ai-ack-mutation-check: sve mutacije uhvacene'
