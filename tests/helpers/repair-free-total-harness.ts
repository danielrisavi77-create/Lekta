/** Ucitavanje svjezeg handlera repair-docx uz zadani env; pozivatelj daje stanje koje dijele njegovi vi.mock-ovi. */
import { vi } from 'vitest';
import { MemoryDb, TOTAL_CAP, type FreeTotalHarness, type Outcome } from './repair-free-total-handler';

export interface FreeTotalState { db: MemoryDb | null; applied: number; outcome: string }

export const FREE_ENV: Record<string, string> = {
  SUPABASE_URL: 'http://lazni.supabase',
  SUPABASE_SERVICE_ROLE_KEY: 'lazni-kljuc',
  REPAIR_FREE_MODE: 'true',
  REPAIR_FREE_TOTAL_DAILY_CAP: String(TOTAL_CAP),
  // Visok broj istodobnih: ukupna granica ne smije ovisiti o broju slotova.
  REPAIR_MAX_CONCURRENT: '50',
};

export async function loadFreeTotalHarness(state: FreeTotalState, env: Record<string, string> = FREE_ENV): Promise<FreeTotalHarness> {
  vi.resetModules();
  let handler: ((req: Request) => Promise<Response>) | null = null;
  vi.stubGlobal('Deno', {
    env: { get: (k: string) => env[k], toObject: () => ({ ...env }) },
    serve: (h: (req: Request) => Promise<Response>) => { handler = h; },
  });
  await import('../../supabase/functions/repair-docx/index.ts');
  const h = handler as ((req: Request) => Promise<Response>) | null;
  if (!h) throw new Error('Deno.serve nije pozvan');
  return {
    reset: () => (state.db = new MemoryDb()),
    setOutcome: (o: Outcome) => { state.outcome = o; },
    applyCount: () => state.applied,
    handle: h,
  };
}

/** Lazan applyFixers: broji pozive i vraca zadani ishod. */
export async function fakeApply(state: FreeTotalState, docxBytes: Uint8Array): Promise<unknown> {
  state.applied += 1;
  if (state.outcome === 'throw') throw new Error('popravak pao');
  const base = { docxBytes, changelog: [] as unknown[], skipped: [], skippedReasons: {} };
  if (state.outcome === 'integrity') return { ...base, integrityFailure: { part: 'word/document.xml', problem: 'test' } };
  return state.outcome === 'changed' ? { ...base, changelog: [{ ruleId: 'font', description: 'x' }] } : base;
}
