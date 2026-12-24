#!/usr/bin/env bash
# Dokaz da katedra-pass-budget smoke GRIZE (0215, AI potrosnja po Passu).
#
# Iz migracije 0215 se namjerno ukloni jedna zastita i trazi se da smoke padne, i to TOCNO na
# tvrdnji o toj zastiti. Svaka mutacija ide nad svjezom kopijom migracije. Trazi zivu psql vezu,
# isto kao i sam smoke.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIG="$ROOT/supabase/migrations/0215_katedra_pass_budget.sql"
SMOKE="$ROOT/scripts/katedra-pass-budget-smoke.sql"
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

mutate 'Pass pod dnevnim stropom (stari kvar)' 'FAIL drugo poglavlje istog dana na Passu' \
  "  if spent + p_estimated_charge > pass_budget then" \
  "  if spent + p_estimated_charge > least(pass_budget, 100000) then"

mutate 'iscrpljen proracun vraca rate' 'FAIL iscrpljen proracun Passa' \
  "      'status', 'budget', 'scope', 'pass', 'workType', pass_work_type," \
  "      'status', 'rate', 'scope', 'pass', 'workType', pass_work_type,"

mutate 'proracun se ne provjerava' 'FAIL iscrpljen proracun Passa' \
  "  if spent + p_estimated_charge > pass_budget then" \
  "  if false then"

mutate 'stari dnevni zbroj broji rezervacije Passa' 'FAIL stari poziv broji rezervacije Passa u dnevni strop' \
  "      and r.pass_entitlement_id is null
      and r.created_at >= now() - interval '24 hours'" \
  "      and r.created_at >= now() - interval '24 hours'"

mutate 'otpustena procjena trosi proracun' 'FAIL otpustena rezervacija i dalje trosi' \
  "      else 0
    end::bigint as cost
    from public.katedra_request_reservations r
    left join public.katedra_billing_attempts b
      on b.request_id = r.request_id and b.user_id = r.user_id
    where r.pass_entitlement_id = any(p_pass_ids)" \
  "      else r.estimated_charge
    end::bigint as cost
    from public.katedra_request_reservations r
    left join public.katedra_billing_attempts b
      on b.request_id = r.request_id and b.user_id = r.user_id
    where r.pass_entitlement_id = any(p_pass_ids)"

mutate 'naplata prije kupnje Passa trosi proracun' 'FAIL naplata bez rezervacije' \
  "      and b.created_at >= pool_since" \
  "      and true"

mutate 'bez minutnog ogranicenja brzine' 'FAIL rate nakon 8 u minuti' \
  "  if window_count >= 8 then
    return jsonb_build_object('status', 'rate');
  end if;

  -- Aktivni Katedra Pass" \
  "  -- Aktivni Katedra Pass"

mutate 'istekli Pass daje proracun' 'FAIL istekli stariji Pass ostaje u skupu' \
  "    and e.purchase_expires_at > now()
    and (" \
  "    and ("

mutate 'Pass bez proracuna je neogranicen' 'FAIL skup s Passom bez proracuna prolazi' \
  "  if pass_budget is null then" \
  "  if pass_budget is null then pass_budget := 9223372036854775807; end if;
  if false then"

mutate 'tudi projekt prolazi' 'FAIL tudi projekt' \
  "    where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the billing user' using errcode = '42501';
  end if;

  -- Zastita" \
  "    where p.id = p_project_id and p.deleted_at is null
  ) then
    raise exception 'Project is missing or is not owned by the billing user' using errcode = '42501';
  end if;

  -- Zastita"

mutate 'ponavljanje na drugom projektu' 'FAIL isti zahtjev na drugom projektu' \
  "    if existing.project_id is not null and existing.project_id <> p_project_id then" \
  "    if false then"

mutate 'seed gazi vlasnikov proracun' 'FAIL drugi prolaz pregazio vlasnikov proracun' \
  "on conflict (work_type) do nothing;" \
  "on conflict (work_type) do update set budget_units = excluded.budget_units;"

mutate 'authenticated dobiva execute' 'FAIL anon ili authenticated ima execute' \
  "grant execute on function public.katedra_reserve_request(uuid, text, bigint, uuid)
  to service_role;" \
  "grant execute on function public.katedra_reserve_request(uuid, text, bigint, uuid)
  to service_role, authenticated;"

mutate 'novi Pass placa zahtjev starog Passa' 'FAIL novi Pass placa zahtjev starog Passa' \
  "        where r.request_id = b.request_id and r.pass_entitlement_id is not null" \
  "        where r.request_id = b.request_id and r.pass_entitlement_id = any(p_pass_ids)"

mutate 'zastarjela procjena trosi zauvijek' 'FAIL zastarjela otvorena procjena trosi proracun' \
  "      when r.status = 'reserved' and r.created_at >= now() - interval '24 hours'
        then r.estimated_charge" \
  "      when r.status = 'reserved' then r.estimated_charge"

mutate 'v3 s defaultom je dvoznacan' 'FAIL preopterecenje nije jednoznacno' \
  "  p_estimated_charge bigint,
  p_project_id uuid
) returns jsonb" \
  "  p_estimated_charge bigint,
  p_project_id uuid default null
) returns jsonb"

mutate 'brisanje projekta brise rezervacije' 'FAIL brisanje projekta resetira zastitu od zloupotrebe' \
  "references public.academic_projects(id) on delete set null;" \
  "references public.academic_projects(id) on delete cascade;"

mutate 'samo najnoviji Pass daje proracun' 'FAIL ostatak starijeg Passa ne prelazi na noviji' \
  "              else sum(b.budget_units) end::bigint" \
  "              else max(b.budget_units) end::bigint"

mutate 'skup je samo najnoviji Pass' 'FAIL ostatak starijeg Passa ne prelazi na noviji' \
  "  select array_agg(e.id order by e.created_at, e.id) into pass_ids" \
  "  select (array_agg(e.id order by e.created_at desc, e.id))[1:1] into pass_ids"

mutate 'Pass bez proracuna u skupu se preskace' 'FAIL skup s Passom bez proracuna prolazi' \
  "  select case when count(*) filter (where b.budget_units is null) > 0 then null" \
  "  select case when false then null"

mutate 'rezervacija na najnoviji Pass' 'FAIL rezervacija nije vezana uz najstariji Pass s ostatkom' \
  "           case when x.has_room then e.created_at end asc," \
  "           case when x.has_room then e.created_at end desc,"

echo 'katedra-pass-budget-mutation-check: sve mutacije uhvacene'
