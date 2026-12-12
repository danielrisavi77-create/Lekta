// @vitest-environment node
/**
 * Mutacije garda migracije 0215 (naplata: AI proracun po Passu). Svaki mutant mijenja IZVOR
 * migracije u privremenoj kopiji i gard mora javiti tocno ocekivani problem.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { passBudgetProblems } from './helpers/katedra-pass-budget';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const izvor = readFileSync(join(root, 'supabase', 'migrations', '0215_katedra_pass_budget.sql'), 'utf8').replace(/\r\n?/g, '\n');
const dir = mkdtempSync(join(tmpdir(), 'katedra-pass-budget-mut-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function mutiraj(ime: string, iz: string, u: string): string {
  if (izvor.split(iz).length !== 2) throw new Error(`mutant ${ime}: uzorak nije u izvoru tocno jednom`);
  const put = join(dir, `${ime}.sql`);
  writeFileSync(put, izvor.replace(iz, u));
  return readFileSync(put, 'utf8');
}

const mutanti: Array<[string, string, string, string[]]> = [
  ['seed-gazi', 'on conflict (work_type) do nothing;', 'on conflict (work_type) do update set budget_units = excluded.budget_units;', ['seed']],
  ['bez-rls', 'alter table public.katedra_pass_budgets enable row level security;', '', ['rls']],
  ['bez-vlasnika', '    where p.id = p_project_id and p.user_id = p_user and p.deleted_at is null\n  ) then\n    raise exception \'Project is missing or is not owned by the billing user\' using errcode = \'42501\';\n  end if;\n\n  -- Zastita', '    where p.id = p_project_id and p.deleted_at is null\n  ) then\n    raise exception \'Project is missing or is not owned by the billing user\' using errcode = \'42501\';\n  end if;\n\n  -- Zastita', ['vlasnik']],
  ['budget-kao-rate', "      'status', 'budget', 'scope', 'pass'", "      'status', 'rate', 'scope', 'pass'", ['budget', 'budget kao rate']],
  ['bez-minutnog-stropa', "  if window_count >= 8 then\n    return jsonb_build_object('status', 'rate');\n  end if;\n\n  -- Aktivni", '  -- Aktivni', ['rate']],
  ['bez-proracuna-neograniceno', '  if pass_budget is null then\n    -- Pass bez proracuna je greska konfiguracije: zatvoreno, nikad neograniceno.\n    raise exception', '  if pass_budget is null then\n    pass_budget := 0;\n    raise notice', ['bez proracuna']],
  ['dnevni-broji-pass', '      and r.pass_entitlement_id is null\n', '', ['dnevni bez Passa']],
  ['v3-default', '  p_project_id uuid\n) returns jsonb', '  p_project_id uuid default null\n) returns jsonb', ['preopterecenje']],
  ['tudi-pass', 'r.request_id = b.request_id and r.pass_entitlement_id is not null', 'r.request_id = b.request_id and r.pass_entitlement_id = any(p_pass_ids)', ['tudi Pass']],
  ['zastarjela-procjena', "when r.status = 'reserved' and r.created_at >= now() - interval '24 hours'\n        then r.estimated_charge", "when r.status = 'reserved' then r.estimated_charge", ['zastarjela procjena']],
  ['kaskada-projekta', 'references public.academic_projects(id) on delete set null;', 'references public.academic_projects(id) on delete cascade;', ['kaskada projekta']],
  ['skup-najnoviji', '  select array_agg(e.id order by e.created_at, e.id) into pass_ids', '  select (array_agg(e.id order by e.created_at desc, e.id))[1:1] into pass_ids', ['skup Passova']],
  ['max-umjesto-zbroja', 'else sum(b.budget_units) end::bigint', 'else max(b.budget_units) end::bigint', ['zbroj proracuna']],
  ['skup-preskace-bez-proracuna', 'count(*) filter (where b.budget_units is null) > 0 then null', 'false then null', ['skup bez proracuna']],
  ['pool-klijent-execute', 'grant execute on function public.katedra_pass_pool_spent(uuid[])\n  to service_role;', 'grant execute on function public.katedra_pass_pool_spent(uuid[])\n  to service_role, authenticated;', ['klijentski grant']],
  ['klijent-execute', 'grant execute on function public.katedra_pass_spent(uuid)\n  to service_role;', 'grant execute on function public.katedra_pass_spent(uuid)\n  to service_role, authenticated;', ['klijentski grant']],
];

describe('mutacije: katedra_pass_budget', () => {
  it.each(mutanti)('%s', (ime, iz, u, ocekivano) => {
    expect(passBudgetProblems(mutiraj(ime, iz, u))).toEqual(ocekivano);
  });
});
