#!/usr/bin/env bash
# Dvije stvarne istodobne sesije nad 0218 do 0228 (jedna transakcija to ne moze dokazati).
# Trazi zivu psql vezu (PGHOST, PGPORT, PGUSER). Radi u vlastitoj bacivoj bazi koju na kraju brise.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
# Drugo pocetno stanje: bash scripts/katedra-rpc-concurrency-check.sh scripts/katedra-rpc-setup-produkcija.sql
SETUP="${1:-scripts/katedra-rpc-setup.sql}"
DB="katedra_rpc_istodobnost_$$"
OUT="$(mktemp -d)"
trap 'psql -q -d postgres -c "drop database if exists $DB with (force)" > /dev/null; rm -rf "$OUT"' EXIT
psql -q -v ON_ERROR_STOP=1 -d postgres -c "create database $DB" > /dev/null
run() { psql -X -q -At -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

A=a0000000-0000-4000-8000-000000000001; P=a1000000-0000-4000-8000-000000000001; S=a2000000-0000-4000-8000-000000000002
{ echo 'begin;'; echo "\\i $SETUP"
  echo '\i scripts/katedra-rpc-migracije.sql'
  cat <<SQL
insert into auth.users (id) values ('$A');
insert into public.academic_projects (id, user_id, work_type) values ('$P', '$A', 'seminar'), ('$S', '$A', 'seminar');
insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id)
values ('$A', 'seminarski', 1, 'katedra_pass_seminarski', 'cs_a', 'stripe', now() + interval '9 days', '$P');
insert into public.katedra_wallets values ('$A', 1000000);
update public.katedra_pass_budgets set budget_units = 100000 where work_type = 'seminarski';
commit;
SQL
} > "$OUT/setup.sql"
run -f "$OUT/setup.sql" > /dev/null 2> "$OUT/setup.err" || { cat "$OUT/setup.err" >&2; exit 1; }

# par <naziv> <ocekivani ishodi, sortirani> <sql 1> <sql 2>: prva sesija drzi transakciju 1 s nakon poziva,
# druga krene 0,3 s kasnije, pa se pozivi stvarno preklapaju.
par() {
  local name="$1" expect="$2"
  { echo "begin; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) is null; $3; select pg_sleep(1); commit;"; } > "$OUT/1.sql"
  { echo "begin; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) is null; $4; commit;"; } > "$OUT/2.sql"
  run -f "$OUT/1.sql" > "$OUT/1.out" 2>&1 & local p1=$!
  sleep 0.3
  run -f "$OUT/2.sql" > "$OUT/2.out" 2>&1 & local p2=$!
  wait "$p1" || true; wait "$p2" || true
  local got; got="$(cat "$OUT/1.out" "$OUT/2.out" | grep -oE 'ISHOD:[a-z_]+|ERROR:.*' | sort | paste -sd, -)"
  [ "$got" = "$expect" ] || { echo "FAIL $name: dobiveno '$got', ocekivano '$expect'" >&2; cat "$OUT/1.out" "$OUT/2.out" >&2; exit 1; }
  echo "ok: $name ($got)"
}
rez() { echo "select 'ISHOD:' || (public.katedra_reserve_request('$A', '$1', $2, '$3') ->> 'status')"; }
naplata() { echo "select 'ISHOD:' || (public.katedra_consume('$A', '$P', 'n1', 30000, 'm', 10, 10) ->> 'status')"; }

par 'isti proracun Passa ne trosi se dvaput' 'ISHOD:budget,ISHOD:reserved' "$(rez k1 77000 "$P")" "$(rez k2 77000 "$P")"
run -c "update public.katedra_request_reservations set status = 'released', created_at = now() - interval '2 minutes'" > /dev/null
par 'isti request_id rezervira se jednom' 'ISHOD:reserved,ISHOD:reserved' "$(rez k3 10 "$P")" "$(rez k3 10 "$P")"
[ "$(run -c "select count(*) from public.katedra_request_reservations where request_id = 'k3'")" = 1 ] || { echo 'FAIL dvije rezervacije' >&2; exit 1; }
par 'isti request_id naplati se jednom' 'ISHOD:already_settled,ISHOD:settled' "$(naplata)" "$(naplata)"
[ "$(run -c "select balance || '/' || (select count(*) from public.katedra_usage) from public.katedra_wallets")" = 970000/1 ] || { echo 'FAIL dvostruka naplata' >&2; exit 1; }
run -c "update public.katedra_request_reservations set status = 'released', created_at = now() - interval '2 minutes'" > /dev/null
par 'starter jednog projekta: jedan zahtjev' 'ISHOD:concurrency,ISHOD:reserved' "$(rez s1 6000 "$S")" "$(rez s2 6000 "$S")"
AUT="select 'ISHOD:' || (public.katedra_authorize_project_ai('$A', '$S') ->> 'status')"
par 'starter se dodjeljuje jednom' 'ISHOD:allowed,ISHOD:allowed' "$AUT" "$AUT"
[ "$(run -c "select balance from public.katedra_wallets")" = 975000 ] || { echo 'FAIL dvostruki starter' >&2; exit 1; }
PR="select 'ISHOD:' || case when public.claim_katedra_pass_refund('$A', '$P', 'cs_d', 'pi_d', 100, 'eur') is null then 'zauzeto' else 'najam' end"
par 'povrat: jedan radnik' 'ISHOD:najam,ISHOD:zauzeto' "$PR" "$PR"
RA="select 'ISHOD:' || (public.katedra_reserve_withdrawal('$A', 'r1') ->> 'status')"
par 'raskid: ista referenca jednom' 'ISHOD:duplicate,ISHOD:reserved' "$RA" "$RA"
zak() { echo "select 'ISHOD:zakljucano' from public.lock_paid_project('$A', '$P', 't', 'seminarski', 'seminarski', '$1', now())"; }
par 'dvije uplate istog projekta: samo jedna zakljucava' 'ERROR:  Paid project lock snapshot does not match,ISHOD:zakljucano' "$(zak cs_a)" "$(zak cs_b)"
run -c "delete from public.katedra_project_locks where project_id = '$P'; insert into public.katedra_project_locks (user_id, project_id, topic, work_type, product_key, payment_id) values ('$A', '$P', 't', 'seminarski', 'seminarski', 'cs_a'); update public.entitlements set purchase_expires_at = now() - interval '1 day'" > /dev/null
par 'ponovna kupnja istekla Passa: samo jedna od dvije uplate' 'ERROR:  Paid project lock snapshot does not match,ISHOD:zakljucano' "$(zak cs_x)" "$(zak cs_y)"
run -c "insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status) values ('n5', '$A', '$P', 'm', 0, 0, 50000, 'pending_reconciliation')" > /dev/null
PRIJE="$(run -c "select balance from public.katedra_wallets")"
KAS="select 'ISHOD:' || (public.katedra_consume('$A', '$P', 'n5', 100, 'm', 10, 10) ->> 'status')"
par 'kasna stvarna potrosnja: jedno terecenje' 'ISHOD:already_settled,ISHOD:settled' "$KAS" "$KAS"
[ "$(run -c "select $PRIJE - balance from public.katedra_wallets")" = 100 ] || { echo 'FAIL dvostruko terecenje' >&2; exit 1; }
DOD="insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id) values ('$A', 'seminarski', 1, 'katedra_pass_seminarski', 'cs_z', 'stripe', now() + interval '9 days', '$P') returning 'ISHOD:dodjela'"
GAS="select 'ISHOD:' || (public.katedra_revoke_pass('cs_z', null, 'refund') ->> 'status')"
par 'povrat i dodjela istodobno: povrat vidi dodjelu' 'ISHOD:dodjela,ISHOD:revoked' "$DOD" "$GAS"
[ "$(run -c "select status from public.entitlements where order_id = 'cs_z'")" = refunded ] || { echo 'FAIL vracen Pass je ostao aktivan' >&2; exit 1; }
run -c "delete from public.entitlements where order_id = 'cs_z'; delete from public.katedra_pass_revocations" > /dev/null
par 'povrat pa dodjela: dodjela nastaje ugasena' 'ISHOD:dodjela,ISHOD:recorded' "$GAS" "$DOD"
[ "$(run -c "select status from public.entitlements where order_id = 'cs_z'")" = refunded ] || { echo 'FAIL vracen Pass je ostao aktivan' >&2; exit 1; }
run -c "insert into public.katedra_wallets values ('$A', 5000) on conflict (user_id) do update set balance = 5000; insert into public.katedra_billing_attempts (request_id, user_id, project_id, model, input_tokens, output_tokens, charged, status) values ('n6', '$A', '$P', 'm', 5, 5, 100, 'pending_reconciliation')" > /dev/null
POR="select 'ISHOD:' || (public.reconcile_katedra_billing('n6') ->> 'status')"
par 'naplata zapisane potrosnje: jedno terecenje' 'ISHOD:already_settled,ISHOD:settled' "$POR" "$POR"
[ "$(run -c "select balance from public.katedra_wallets")" = 4900 ] || { echo 'FAIL dvostruka naplata zapisane potrosnje' >&2; exit 1; }
Q=a3000000-0000-4000-8000-000000000003; T=d1000000-0000-4000-8000-000000000001
run -c "insert into public.academic_projects (id, user_id, work_type) values ('$Q', '$A', 'seminar'); insert into public.katedra_project_locks (user_id, project_id, topic, work_type, product_key, payment_id) values ('$A', '$Q', 't', 'seminarski', 'seminarski', 'cs_q'); insert into public.entitlements (user_id, work_type, slots_total, product_id, order_id, provider, purchase_expires_at, academic_project_id) values ('$A', 'seminarski', 1, 'katedra_pass_seminarski', 'cs_q', 'stripe', now() + interval '9 days', '$Q')" > /dev/null
REZ="select 'ISHOD:' || left(manifest_id::text, 0) || 'mjesto' from public.reserve_material_payload('$A', '$Q', null, '$T', 'material-storage-v1')"
par 'materijal: dvije rezervacije su isto mjesto' 'ISHOD:mjesto,ISHOD:mjesto' "$REZ" "$REZ"
[ "$(run -c "select count(*) from public.agent_payload_manifests where material_id = '$T'")" = 1 ] || { echo 'FAIL dva mjesta za isti materijal' >&2; exit 1; }
SLANJE="select 'ISHOD:' || public.begin_agent_payload_upload((select manifest_id from public.agent_payload_manifests where material_id = '$T'), 'body', gen_random_uuid(), repeat('a', 64), 3)"
par 'materijal: jedan dopusten upload' 'ISHOD:uncertain,ISHOD:upload' "$SLANJE" "$SLANJE"
POV="select 'ISHOD:povuceno' from public.withdraw_material_payload_consent('$A', '$Q', '$T')"
par 'materijal: slanje tijekom povlacenja je odbijeno' 'ERROR:  Upload allocation is expired or revoked,ISHOD:povuceno' "$POV" "$SLANJE"
echo 'katedra-rpc-concurrency-check: sve tvrdnje prosle'
