// @vitest-environment node
/**
 * Mutacije garda "kad naplata radi, nitko ne dobiva popravak bez placenog prava" (helpers/repair-billing-handler.ts).
 * Mutant zamjenjuje odluku o nacinu ili citanje prava, a handler repair-docx ostaje stvaran.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAdmin } from './helpers/fake-supabase';
import { CALLERS, noFreeRepairProblems } from './helpers/repair-billing-handler';
import { fakeApply, loadFreeTotalHarness, type FreeTotalState } from './helpers/repair-free-total-harness';

const state = vi.hoisted((): FreeTotalState => ({ db: null, applied: 0, outcome: 'changed' }));

/** Mutant `count ?? 0`: necitljiv broj stize do odluke kao nula. */
const read = vi.hoisted((): { zero: boolean } => ({ zero: false }));

vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({
  createClient: () => ({
    ...fakeAdmin((c) => { const r = state.db?.resolve(c); return read.zero && state.db?.brokenUserCount && r === state.db.brokenUserCount ? { count: 0 } : r; }).admin,
    auth: { getUser: async (token: string) => ({ data: { user: CALLERS[token] ?? null } }) },
  }),
}));

vi.mock('../src/repair/apply-fixers.ts', async (orig) => ({
  ...(await orig<typeof import('../src/repair/apply-fixers.ts')>()),
  applyFixers: (docxBytes: Uint8Array) => fakeApply(state, docxBytes),
}));

type Billing = typeof import('../src/report/billing-mode.ts');
type Access = typeof import('../src/report/entitlement-access.ts');
const BILLING = '../src/report/billing-mode.ts';
const ACCESS = '../src/report/entitlement-access.ts';
const SLOT = '../src/report/slot-logic.ts';
const mutateStatuses = (statuses: string[]) => vi.doMock(SLOT, async (orig) => ({ ...(await orig<object>()), PAID_CAP_STATUSES: statuses }));
const problems = () => noFreeRepairProblems((env) => loadFreeTotalHarness(state, env));

afterEach(() => { read.zero = false; vi.doUnmock(SLOT); vi.doUnmock(BILLING); vi.doUnmock(ACCESS); vi.resetModules(); });

describe('mutacije: popravak bez placenog prava', () => {
  it('cisto prije mutacija', async () => { expect(await problems()).toEqual([]); }, 60_000);

  it('MUTANT "nagrada otkljucava popravak": izuzece nagrada se zanemari', async () => {
    vi.doMock(ACCESS, async (orig) => {
      const real = await orig<Access>();
      return { ...real, readAccessRows: (...a: Parameters<Access['readAccessRows']>) => real.readAccessRows(a[0], a[1], a[2], a[3]) };
    });
    const p = await problems();
    for (const reward of ['nagrada prijatelju', 'nagrada preporucitelju', 'partnerska preporuka', 'rulebook nagrada']) {
      expect(p).toContain(`prijavljen, ${reward}: ocekivano 402 payment_required, popravaka 0, dobiveno 200, popravaka 1`);
    }
    expect(p.some((x) => x.startsWith('ponovni popravak na slotu nagrade'))).toBe(true);
  }, 60_000);

  it('MUTANT "sve interno je nagrada": rucna dodjela prestaje raditi', async () => {
    vi.doMock(BILLING, async (orig) => ({ ...(await orig<Billing>()), isUnpaidReward: (r: { provider?: unknown }) => r.provider === 'internal' }));
    expect(await problems()).toEqual(['rucna dodjela: ocekivano 200, popravaka 1, dobiveno 402 payment_required, popravaka 0']);
  }, 60_000);

  it('MUTANT "besplatno dok nije izricito false": zaboravljena ili krivo upisana tajna daje besplatan popravak', async () => {
    vi.doMock(BILLING, async (orig) => ({ ...(await orig<Billing>()), isRepairFree: (raw: string | null | undefined) => raw !== 'false' }));
    expect((await problems()).filter((x) => x.startsWith('REPAIR_FREE_MODE='))).toHaveLength(4);
  }, 60_000);

  it('MUTANT "necitljiv broj je nula": kvar upita iskljucuje placeni strop', async () => {
    read.zero = true;
    expect(await problems()).toEqual(['greska upita', 'count null'].map((n) => `placeni strop necitljiv, ${n}: ocekivano 500 internal, popravaka 0, dobiveno 200, popravaka 1`));
  }, 60_000);

  it('MUTANT "placeni strop broji sve retke": kupnja nakon bete dobiva 429', async () => {
    mutateStatuses(['new_slot', 'recheck', 'repair_failed', 'free', 'rate_limited', 'denied']);
    expect(await problems()).toEqual(['placeno pravo nakon bete: ocekivano 200, popravaka 1, dobiveno 429 rate_limited paid_daily, popravaka 0']);
  }, 60_000);

  it.each(['new_slot', 'recheck', 'repair_failed'])('MUTANT "placeni strop ne broji %s": popravci bez granice', async (status) => {
    mutateStatuses(['new_slot', 'recheck', 'repair_failed'].filter((s) => s !== status));
    expect(await problems()).toEqual([`placeni strop, ${status} na granici: ocekivano 429 rate_limited paid_daily, popravaka 0, dobiveno 200, popravaka 1`]);
  }, 60_000);
});
