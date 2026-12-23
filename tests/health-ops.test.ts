// @vitest-environment node
/** T54: `health?ops=1`. Handler je stvaran; baza i Supabase klijent su lazni. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { argOf, fakeAdmin, type FakeCall, type FakeResult } from './helpers/fake-supabase';

const state = vi.hoisted(() => ({ calls: [] as unknown[], created: 0, resolve: (_c: unknown): unknown => undefined }));
vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({
  createClient: () => {
    state.created++;
    const { admin, calls } = fakeAdmin((c) => state.resolve(c) as FakeResult | undefined);
    state.calls = calls;
    return admin;
  },
}));

const TOKEN = 't'.repeat(40);
const BASE = { SUPABASE_URL: 'http://lazni.supabase', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };

async function load(env: Record<string, string>, dbOk = true) {
  let handler!: (req: Request) => Promise<Response>;
  vi.resetModules();
  vi.stubGlobal('Deno', { env: { get: (k: string) => ({ ...BASE, ...env })[k as keyof typeof BASE] }, serve: (h: typeof handler) => { handler = h; } });
  vi.stubGlobal('fetch', async () => new Response(dbOk ? 'true' : 'x', { status: dbOk ? 200 : 500 }));
  await import('../supabase/functions/health/index.ts');
  return (path: string, token?: string) => handler(new Request(`http://x/health${path}`, token ? { headers: { authorization: `Bearer ${token}` } } : {}));
}

const counts = (c: FakeCall): FakeResult | undefined => {
  if (c.table === 'client_errors') return { count: c.ops.some((o) => o.op === 'lte') ? 336 : 40 };
  if (c.table === 'repair_attempt_log') return { count: 3 };
  if (c.table === 'report_generations') return { count: 197 };
  if (c.table === 'webhook_events') return { data: [] };
  return undefined;
};

beforeEach(() => { state.calls = []; state.created = 0; state.resolve = (c) => counts(c as FakeCall); });

describe('health?ops=1', () => {
  it('javni odgovor ima samo dogovorena polja, bez vrijednosti kljuceva, i ne stvara service role klijent', async () => {
    const body = await (await (await load({ OPS_STATUS_TOKEN: TOKEN }))('', TOKEN)).json();
    expect(Object.keys(body)).toEqual(['status', 'service', 'release', 'commit', 'dependencies', 'billing', 'time']);
    expect(body.billing).toEqual({ repair: 'paid', checkout: 'closed' });
    expect(state.created).toBe(0);
  });

  it.each([
    ['bez tajne na posluzitelju', {}, TOKEN], ['prekratka tajna', { OPS_STATUS_TOKEN: 'kratka' }, 'kratka'],
    ['bez tokena u zahtjevu', { OPS_STATUS_TOKEN: TOKEN }, undefined], ['krivi token', { OPS_STATUS_TOKEN: TOKEN }, `${TOKEN}x`],
  ])('%s: 401 i baza se ne dira', async (_ime, env, token) => {
    const res = await (await load(env as Record<string, string>))('?ops=1', token);
    expect(res.status).toBe(401);
    expect(state.created).toBe(0);
  });

  it('vraca samo brojke, istim zbrojem kao ukupna granica', async () => {
    const call = await load({ OPS_STATUS_TOKEN: TOKEN, REPAIR_FREE_MODE: 'true', REPAIR_FREE_TOTAL_DAILY_CAP: '200' });
    expect((await (await call('?ops=1', TOKEN)).json()).ops).toEqual({
      clientErrors: { ok: true, lastHour: 40, hourlyBaseline: 2 },
      freeRepairs: { ok: true, mode: 'on', used: 200, cap: 200 },
      payments: { ok: true, byOutcome: {}, total: 0, oldestReceivedAt: null, truncated: false },
    });
    const calls = state.calls as FakeCall[];
    const statuses = calls.find((c) => c.table === 'report_generations')!.ops.find((o) => o.op === 'in');
    expect(statuses?.args).toEqual(['status', ['free', 'repair_failed']]);
    for (const c of calls.filter((x) => x.table !== 'webhook_events')) expect(argOf(c, 'select')).toBe('id');
  });

  it.each([['', 200], ['-1', 200], ['1.5', 200], ['50', 50]])('granica "%s" vrijedi kao %i', async (raw, cap) => {
    const call = await load({ OPS_STATUS_TOKEN: TOKEN, REPAIR_FREE_MODE: 'true', REPAIR_FREE_TOTAL_DAILY_CAP: raw });
    expect((await (await call('?ops=1', TOKEN)).json()).ops.freeRepairs.cap).toBe(cap);
  });

  it('besplatni nacin iskljucen ili granica 0: nema sto dosegnuti', async () => {
    for (const env of [{ REPAIR_FREE_MODE: 'false' }, { REPAIR_FREE_MODE: 'true', REPAIR_FREE_TOTAL_DAILY_CAP: '0' }]) {
      const call = await load({ OPS_STATUS_TOKEN: TOKEN, ...env } as Record<string, string>);
      expect((await (await call('?ops=1', TOKEN)).json()).ops.freeRepairs).toEqual({ ok: true, mode: 'off' });
    }
  });

  it('greska upita je ok:false, ne nula; baza dolje daje 503 i ops null', async () => {
    state.resolve = () => ({ count: null, error: { message: 'x' } });
    const env = { OPS_STATUS_TOKEN: TOKEN, REPAIR_FREE_MODE: 'true' };
    expect((await (await (await load(env))('?ops=1', TOKEN)).json()).ops)
      .toEqual({ clientErrors: { ok: false }, freeRepairs: { ok: false }, payments: { ok: false, error: 'lookup_failed' } });
    const down = await (await load(env, false))('?ops=1', TOKEN);
    expect(down.status).toBe(503);
    expect((await down.json()).ops).toBeNull();
  });
});
