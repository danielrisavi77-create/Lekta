// @vitest-environment node
/**
 * Placeni dnevni strop u generate-report: broji samo obavljen rad (PAID_CAP_STATUSES), pa kupnja nakon besplatne
 * bete ne dobiva 429. Vrti STVARAN handler nad bazom u memoriji. Ista tvrdnja za popravak: helpers/repair-billing-handler.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAdmin, type FakeCall, type FakeResult } from './helpers/fake-supabase';
import { describeResponse, MemoryDb, UNREADABLE_COUNT } from './helpers/repair-free-total-handler';

const state = vi.hoisted((): { resolve: (c: FakeCall) => FakeResult | undefined } => ({ resolve: () => undefined }));

vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({
  createClient: () => ({
    ...fakeAdmin((c) => state.resolve(c)).admin,
    auth: { getUser: async () => ({ data: { user: { id: 'kupac', is_anonymous: false, email: 'student@example.com' } } }) },
  }),
}));

/** Mutant `count ?? 0`: necitljiv broj stize do odluke kao nula. */
const readAsZero = { on: false };
const SLOT = '../src/report/slot-logic.ts';
const mutateStatuses = (statuses: string[]) => vi.doMock(SLOT, async (orig) => ({ ...(await orig<object>()), PAID_CAP_STATUSES: statuses }));

const PAID_RIGHT = {
  id: 'e-1', work_type: 'zavrsni', status: 'active', slots_used: 0, slots_total: 1,
  purchase_expires_at: '2999-01-01T00:00:00Z', slot_window_days: 90, provider: 'stripe', order_id: 'pi_1',
};

async function load(): Promise<(rows: Array<[string, number]>, broken?: FakeResult) => Promise<string>> {
  vi.resetModules();
  let handler: ((req: Request) => Promise<Response>) | undefined;
  const env: Record<string, string> = { SUPABASE_URL: 'http://lazni.supabase', SUPABASE_SERVICE_ROLE_KEY: 'lazni-kljuc' };
  vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } });
  await import('../supabase/functions/generate-report/index.ts');
  return async (rows, broken) => {
    const db = new MemoryDb();
    db.brokenUserCount = broken ? (readAsZero.on ? { count: 0 } : broken) : null;
    for (const [status, n] of rows) for (let i = 0; i < n; i += 1) db.seed('generations', { status, user_id: 'kupac' });
    state.resolve = (c) => {
      if (c.table === 'entitlements') return { data: [PAID_RIGHT] };
      if (c.table === 'document_slots') return { data: [] };
      if (c.table === 'rpc:consume_slot_and_bind') return { data: { id: 'slot-1' } };
      return db.resolve(c);
    };
    return describeResponse(await handler!(new Request('http://lazni/generate-report', {
      method: 'POST', headers: { Authorization: 'Bearer kupac', 'cf-connecting-ip': '203.0.113.7' },
      body: JSON.stringify({ workType: 'zavrsni', parsedStructure: { headings: [], paragraphs: [] }, analysisResult: { checks: [], issues: [] } }),
    })));
  };
}

async function problems(): Promise<string[]> {
  const send = await load();
  const out: string[] = [];
  const check = (what: string, got: string, want: string) => { if (got !== want) out.push(`${what}: ocekivano ${want}, dobiveno ${got}`); };
  check('placeno pravo nakon bete', await send([['free', 10], ['rate_limited', 20], ['denied', 20]]), '200');
  for (const status of ['new_slot', 'recheck', 'repair_failed']) {
    check(`${status} ispod stropa`, await send([[status, 29]]), '200');
    check(`${status} na stropu`, await send([[status, 30]]), '429 rate_limited');
  }
  for (const [name, broken] of UNREADABLE_COUNT) check(`necitljiv broj, ${name}`, await send([], broken), '500 internal');
  return out;
}

afterEach(() => { readAsZero.on = false; vi.doUnmock(SLOT); vi.unstubAllGlobals(); vi.resetModules(); });

describe('generate-report: placeni dnevni strop', () => {
  it('cisto: beta i odbijeni ne trose strop, obavljen rad ga trosi', async () => { expect(await problems()).toEqual([]); });

  it('MUTANT "necitljiv broj je nula": kvar upita iskljucuje strop', async () => {
    readAsZero.on = true;
    expect(await problems()).toEqual(['greska upita', 'count null'].map((n) => `necitljiv broj, ${n}: ocekivano 500 internal, dobiveno 200`));
  });

  it('MUTANT "strop broji sve retke": kupnja nakon bete dobiva 429', async () => {
    mutateStatuses(['new_slot', 'recheck', 'repair_failed', 'free', 'rate_limited', 'denied']);
    expect(await problems()).toEqual(['placeno pravo nakon bete: ocekivano 200, dobiveno 429 rate_limited']);
  });

  it.each(['new_slot', 'recheck', 'repair_failed'])('MUTANT "strop ne broji %s": rad bez granice', async (status) => {
    mutateStatuses(['new_slot', 'recheck', 'repair_failed'].filter((s) => s !== status));
    expect(await problems()).toEqual([`${status} na stropu: ocekivano 429 rate_limited, dobiveno 200`]);
  });
});
