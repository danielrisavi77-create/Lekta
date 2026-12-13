// @vitest-environment node
/**
 * Ugovor migracije 0215: AI potrosnja Katedre ogranicena je proracunom placenog Passa (status
 * 'budget'), a 'rate' ostaje samo za minutno ogranicenje brzine. Stari potpis zadrzava dnevni
 * strop. Ponasanje dokazuje scripts/katedra-pass-budget-smoke.sql u db-smoke.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { passBudgetProblems } from './helpers/katedra-pass-budget';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = readFileSync(join(root, 'supabase', 'migrations', '0215_katedra_pass_budget.sql'), 'utf8');

describe('0215 katedra_pass_budget', () => {
  it('cisti baseline: nema problema', () => {
    expect(passBudgetProblems(sql)).toEqual([]);
  });

  it('negativna kontrola: zakomentirana provjera proracuna ne prolazi', () => {
    const mutant = sql.replace('  if spent + p_estimated_charge > pass_budget then', '  -- if spent + p_estimated_charge > pass_budget then');
    expect(passBudgetProblems(mutant)).toContain('budget');
  });

  it('db-smoke registrira smoke i njegovu mutacijsku provjeru', () => {
    const wf = readFileSync(join(root, '.github', 'workflows', 'db-smoke.yml'), 'utf8').replace(/\r/g, '');
    expect(wf).toMatch(/^\s+run: bash scripts\/katedra-pass-budget-mutation-check\.sh$/m);
    expect(wf).toMatch(/^\s+run: psql -v ON_ERROR_STOP=1 -f scripts\/katedra-pass-budget-smoke\.sql$/m);
  });
});
