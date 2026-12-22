// @vitest-environment node
/**
 * Mutacije garda "dugi rad dobiva placeni popravak, a odbijen recept ne trosi strop pokusaja"
 * (tests/helpers/repair-budget-handler.ts, 2026-12-09).
 *
 * Svaki mutant vraca IZVOR u stanje prije popravka (vi.doMock nad docx-budget.ts ili attempt-cap.ts)
 * i ucitava svjez handler repair-docx; stvarni handler, stvarne granice i stvarni tok ostaju. Test
 * tvrdi TOCAN popis problema koji mutant izaziva.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAdmin, writeOp, type FakeCall, type FakeResult } from './helpers/fake-supabase';
import { buildRepairMeta } from '../src/report/repair-client';
import { repairBudgetProblems, tinyDocx, type BudgetHarness } from './helpers/repair-budget-handler';

const state = vi.hoisted(() => ({
  calls: [] as { table: string; ops: { op: string; args: unknown[] }[] }[],
  applied: 0,
}));

vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({
  createClient: () => {
    const { admin, calls } = fakeAdmin((c: FakeCall): FakeResult | undefined => {
      if (c.table === 'rpc:try_acquire_repair_slot_for_user') return { data: [{ slot_id: 's-1', reason: 'ok' }] };
      if (c.table === 'repair_attempt_log') return writeOp(c) === 'insert' ? { data: { id: 'r-1' } } : { count: 0 };
      if (c.table === 'report_generations') return { count: 0 };
      return undefined;
    });
    state.calls = calls;
    return { ...admin, auth: { getUser: async () => ({ data: { user: { id: 'user-a', is_anonymous: false } } }) } };
  },
}));

vi.mock('../src/repair/apply-fixers.ts', async (orig) => ({
  ...(await orig<typeof import('../src/repair/apply-fixers.ts')>()),
  applyFixers: async (docxBytes: Uint8Array) => {
    state.applied += 1;
    return { docxBytes, changelog: [], skipped: [], skippedReasons: {} };
  },
}));

const ENV: Record<string, string> = {
  SUPABASE_URL: 'http://lazni.supabase',
  SUPABASE_SERVICE_ROLE_KEY: 'lazni-kljuc',
  REPAIR_FREE_MODE: 'true',
  REPAIR_UNCOUNTED_DAILY_CAP: '30',
};

async function freshHarness(): Promise<BudgetHarness> {
  vi.resetModules();
  let handler: ((req: Request) => Promise<Response>) | null = null;
  vi.stubGlobal('Deno', {
    env: { get: (k: string) => ENV[k], toObject: () => ({ ...ENV }) },
    serve: (h: (req: Request) => Promise<Response>) => { handler = h; },
  });
  await import('../supabase/functions/repair-docx/index.ts');
  const h = handler as ((req: Request) => Promise<Response>) | null;
  if (!h) throw new Error('Deno.serve nije pozvan');
  return {
    post: (meta, docx) => {
      const form = new FormData();
      form.append('file', new Blob([docx as Uint8Array<ArrayBuffer>]), 'rad.docx');
      form.append('meta', JSON.stringify(meta));
      return h(new Request('http://lazni/repair-docx', { method: 'POST', headers: { Authorization: 'Bearer token', 'cf-connecting-ip': '203.0.113.7' }, body: form }));
    },
    calls: () => state.calls,
    applyCount: () => state.applied,
  };
}

afterEach(() => {
  vi.doUnmock('../src/repair/param-authority.ts');
  vi.doUnmock('../src/repair/docx-budget.ts');
  vi.doUnmock('../supabase/functions/repair-docx/attempt-cap.ts');
  vi.resetModules();
});

describe('mutacije: granice recepta i povrat pokusaja u repair-docx', () => {
  it('otkriva izvršavanje povučenog pravila iz stare analize', async () => {
    const meta = buildRepairMeta({
      workType: 'diplomski', profileRef: 'fer-diplomski', confirmedMismatch: true, sourceCheckSeparate: true,
      requests: [{ ruleId: 'fer-diplomski--margins', fixerId: 'margins-fixer', params: { left: 3 } }],
    });
    const check = async () => {
      const h = await freshHarness();
      const before = h.applyCount();
      const response = await h.post(meta, await tinyDocx());
      return [response.status, h.applyCount() - before];
    };
    expect(await check()).toEqual([422, 0]);
    vi.doMock('../src/repair/param-authority.ts', async (orig) => ({
      ...(await orig<typeof import('../src/repair/param-authority.ts')>()),
      staleFormattingRequest: () => false,
    }));
    expect(await check()).toEqual([200, 1]);
  });

  it('MUTANT "ravna granica": paramsWithinBudget ignorira fixer i svima daje 16 KB', async () => {
    // Stvaran kvar koji imitira: do 2026-12-09 je svaki zahtjev imao 16 KB, pa je efos dobivao 400.
    vi.doMock('../src/repair/docx-budget.ts', async (orig) => {
      const real = await orig<typeof import('../src/repair/docx-budget.ts')>();
      return { ...real, paramsWithinBudget: (params: unknown) => real.paramsWithinBudget(params) };
    });
    expect(await repairBudgetProblems(await freshHarness())).toEqual([
      'dugi rad (efos oblik): odbijen 400 bad_request/params-too-large',
      // 2001 operacija tada pada na bajtnoj granici prije granice broja.
      'tipografija 2001 operacija: ocekivano 400 params-array-too-long, dobiveno 400 bad_request/params-too-large',
    ]);
  }, 30_000);

  it('MUTANT "stara granica meta": 256 KB', async () => {
    vi.doMock('../src/repair/docx-budget.ts', async (orig) => ({
      ...(await orig<typeof import('../src/repair/docx-budget.ts')>()),
      REPAIR_META_MAX_BYTES: 256 * 1024,
    }));
    expect(await repairBudgetProblems(await freshHarness())).toEqual([
      'dugi rad (efos oblik): odbijen 413 payload_too_large/meta_too_large',
      'tipografija 2001 operacija: ocekivano 400 params-array-too-long, dobiveno 413 payload_too_large/meta_too_large',
    ]);
  }, 30_000);

  it('MUTANT "bez povrata": dropAttempt ne brise rezervaciju', async () => {
    vi.doMock('../supabase/functions/repair-docx/attempt-cap.ts', async (orig) => ({
      ...(await orig<typeof import('../supabase/functions/repair-docx/attempt-cap.ts')>()),
      dropAttempt: async () => true,
    }));
    expect(await repairBudgetProblems(await freshHarness())).toEqual([
      'font-fixer 17 KB: odbijen recept ne vraca rezervaciju pokusaja',
      'tipografija 2001 operacija: odbijen recept ne vraca rezervaciju pokusaja',
      'meta preko 1 MB: odbijen recept ne vraca rezervaciju pokusaja',
    ]);
  }, 30_000);
});
