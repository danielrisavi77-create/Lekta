// @vitest-environment node
/**
 * HANDLER repair-docx: ukupna dnevna granica besplatnog popravka (REPAIR_FREE_TOTAL_DAILY_CAP).
 * Scenariji granice, istodobnosti i kvara brojaca su u helpers/repair-free-total-handler.ts; mutacije u
 * tests/gate-mutations-repair-ukupna-granica.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAdmin } from './helpers/fake-supabase';
import { describeResponse, freePersonalProblems, freeRequest, freeTotalProblems } from './helpers/repair-free-total-handler';
import { FREE_ENV, fakeApply, loadFreeTotalHarness, type FreeTotalState } from './helpers/repair-free-total-harness';
import { resolveCap } from '../src/report/repair-limits';

const state = vi.hoisted((): FreeTotalState => ({ db: null, applied: 0, outcome: 'changed' }));

vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({
  createClient: () => ({
    ...fakeAdmin((c) => state.db?.resolve(c)).admin,
    auth: { getUser: async (token: string) => ({ data: { user: { id: token, is_anonymous: true } } }) },
  }),
}));

vi.mock('../src/repair/apply-fixers.ts', async (orig) => ({
  ...(await orig<typeof import('../src/repair/apply-fixers.ts')>()),
  applyFixers: (docxBytes: Uint8Array) => fakeApply(state, docxBytes),
}));

afterEach(() => { vi.restoreAllMocks(); });

describe('ukupna dnevna granica besplatnog popravka', () => {
  it('cisto: granica, brojanje, istodobnost i kvar brojaca', async () => {
    expect(await freeTotalProblems(await loadFreeTotalHarness(state))).toEqual([]);
  }, 30_000);

  it('dosegnuta granica ostavlja trag u logu bez korisnika i IP-a', async () => {
    const h = await loadFreeTotalHarness(state, { ...FREE_ENV, REPAIR_FREE_TOTAL_DAILY_CAP: '0' });
    h.reset();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 0 znaci "nijedan besplatni popravak", ne "bez granice".
    expect(await describeResponse(await h.handle(await freeRequest('korisnik-tajni')))).toBe('429 rate_limited free_total');
    const lines = warn.mock.calls.map((c) => c.join(' '));
    expect(lines.filter((l) => l.includes('REPAIR_FREE_TOTAL_DAILY_CAP=0'))).toHaveLength(1);
    expect(lines.join('\n')).not.toMatch(/korisnik-tajni|203\.0\.113\.7/);
  });

  it('broji i kad je strop pokusaja po korisniku iskljucen', async () => {
    const h = await loadFreeTotalHarness(state, { ...FREE_ENV, REPAIR_UNCOUNTED_DAILY_CAP: '0' });
    const db = h.reset();
    h.setOutcome('no_change');
    await h.handle(await freeRequest('u-1'));
    expect(db.used()).toBe(1);
  });

  it('placeni nacin: granica se ne cita ni kad je davno prijedjena, popravak prolazi', async () => {
    const h = await loadFreeTotalHarness(state, { ...FREE_ENV, REPAIR_FREE_MODE: 'false', REPAIR_FREE_DAILY_CAP: '0', REPAIR_FREE_IP_DAILY_CAP: '0' });
    const db = h.reset();
    h.setOutcome('no_change');
    for (let i = 0; i < 50; i += 1) db.seed('generations', { status: 'free' });
    const real = db.resolve.bind(db);
    db.resolve = (c) => (c.table === 'entitlements'
      ? { data: [{ id: 'e-1', work_type: 'zavrsni', status: 'active', slots_used: 0, slots_total: 1, purchase_expires_at: '2999-01-01T00:00:00Z', slot_window_days: 90, provider: 'stripe', order_id: 'pi_1' }] }
      : c.table === 'document_slots' ? { data: [] } : real(c));
    const before = h.applyCount();
    expect(await describeResponse(await h.handle(await freeRequest('placa')))).toBe('200');
    expect(h.applyCount() - before).toBe(1);
    expect(db.totalReads).toBe(0);
  });

  it('granice po korisniku i IP-u: prije tijela, uz zapis, i sa zadanom vrijednoscu kad je postavka neispravna', async () => {
    expect(await freePersonalProblems((env) => loadFreeTotalHarness(state, { ...FREE_ENV, ...env }))).toEqual([]);
  }, 30_000);

  it.each([['abc', 4, 300, 1], ['', 4, 300, 1], ['0', 0, 0, 0], ['-1', 0, 300, 0]])(
    'slotovi uz vrijednost %j: globalno %i, lease %i, po korisniku %i', async (raw, max, lease, perUser) => {
      const h = await loadFreeTotalHarness(state, { ...FREE_ENV, REPAIR_MAX_CONCURRENT: raw, REPAIR_SLOT_LEASE_SECONDS: raw, REPAIR_MAX_PER_USER: raw });
      const db = h.reset();
      const real = db.resolve.bind(db);
      let args: unknown;
      db.resolve = (c) => { if (c.table === 'rpc:try_acquire_repair_slot_for_user') args = c.ops[0]?.args[1]; return real(c); };
      await h.handle(await freeRequest('u-1'));
      expect(args).toMatchObject({ p_max: max, p_lease_seconds: lease, p_max_per_user: perUser });
    });

  it.each([['abc', '429 rate_limited attempts_daily'], ['0', '200']])('strop pokusaja uz vrijednost %j: %s', async (raw, expected) => {
    const h = await loadFreeTotalHarness(state, { ...FREE_ENV, REPAIR_FREE_TOTAL_DAILY_CAP: '1000', REPAIR_UNCOUNTED_DAILY_CAP: raw });
    const db = h.reset();
    for (let i = 0; i < 30; i += 1) db.seed('attempts', { user_id: 'u-1', outcome: 'no_change' });
    expect(await describeResponse(await h.handle(await freeRequest('u-1')))).toBe(expected);
  });

  it.each([[undefined, 200], ['', 200], ['  ', 200], ['abc', 200], ['-1', 200], ['1.5', 200], ['Infinity', 200], ['99999999999999999999', 200], ['0', 0], [' 350 ', 350]])(
    'vrijednost %j daje granicu %i', (raw, cap) => { expect(resolveCap(raw, 200)).toBe(cap); });
});
