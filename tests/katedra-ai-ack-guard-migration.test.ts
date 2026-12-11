// @vitest-environment node
/**
 * Ugovor migracije 0214: gen->'aiAck' u katedra_projects upisuje samo RPC katedra_set_ai_ack
 * (security definer, posluziteljsko vrijeme, fiksna verzija izjave, vlasnik), a okidac odbija
 * svaku drugu promjenu osim service_role. Ponasanje dokazuje scripts/katedra-ai-ack-smoke.sql.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiAckGuardProblems } from './helpers/katedra-ai-ack-guard';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = readFileSync(join(root, 'supabase', 'migrations', '0214_katedra_ai_ack_guard.sql'), 'utf8');

describe('0214 katedra_ai_ack_guard', () => {
  it('cisti baseline: nema problema', () => {
    expect(aiAckGuardProblems(sql)).toEqual([]);
  });

  it('negativna kontrola: zakomentirana registracija okidaca ne prolazi', () => {
    const mutant = sql.replace('create trigger katedra_projects_ai_ack_guard', '-- create trigger katedra_projects_ai_ack_guard');
    expect(aiAckGuardProblems(mutant)).toEqual(['registracija okidaca']);
  });

  it('db-smoke registrira smoke i njegovu mutacijsku provjeru', () => {
    const wf = readFileSync(join(root, '.github', 'workflows', 'db-smoke.yml'), 'utf8').replace(/\r/g, '');
    expect(wf).toMatch(/^\s+run: bash scripts\/katedra-ai-ack-mutation-check\.sh$/m);
    expect(wf).toMatch(/^\s+run: psql -v ON_ERROR_STOP=1 -f scripts\/katedra-ai-ack-smoke\.sql$/m);
  });
});
