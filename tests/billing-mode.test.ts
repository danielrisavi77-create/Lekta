// @vitest-environment node
/**
 * Prijelaz s besplatne bete na naplatu: usporedba paketa i posluzitelja prije objave, javni nacin u `health`,
 * iskljucena dodjela nagrada i tekst preporuke. Popravak bez placenog prava: gate-mutations-repair-naplata.test.ts.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { billingModeProblems, main, readBillingWithRetry } from '../scripts/check-billing-mode.mjs';
import { declineReferrerReward, referrerRewardSettlement } from '../supabase/functions/_shared/grant-referrer-reward';
import { fakeAdmin, writeOp, type FakeCall } from './helpers/fake-supabase';
import { runReferrerRewardObligation, type ReferrerRewardDb } from '../supabase/functions/process-bonus-outbox/referrer-reward';
import { referralShareCopy } from '../src/ui/referral-share-section';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('paket i posluzitelj u istom nacinu naplate', () => {
  const beta = { commerce: false, repair: true };
  const sells = { commerce: true, repair: true };
  const free = { repair: 'free', checkout: 'closed' };
  const paid = { repair: 'paid', checkout: 'open' };

  it('dva dopustena para prolaze', () => {
    expect(billingModeProblems({ shipped: beta, billing: free, beta: ['uvjeti.html'] })).toEqual([]);
    expect(billingModeProblems({ shipped: sells, billing: paid })).toEqual([]);
  });

  it.each([
    ['prodaja uz besplatan popravak', sells, free, [], /ukloni Edge tajnu REPAIR_FREE_MODE/],
    ['ugasena beta bez prodaje', beta, paid, [], /nista ne prodaje/],
    ['prodaja bez Stripe tajni', sells, { repair: 'paid', checkout: 'closed' }, [], /Stripe tajne/],
    ['prodaja uz stari health', sells, null, [], /health ne javlja/],
    ['prodaja bez posluziteljskog popravka', { commerce: true, repair: false }, paid, [], /repairEndpoint je prazan/],
    ['prodaja uz tekst bete', sells, paid, ['uvjeti.html'], /uvjeti\.html/],
  ])('%s je nesklad', (_name, shipped, billing, pages, expected) => {
    const p = billingModeProblems({ shipped, billing, beta: pages });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(expected);
  });

  it('naredba cita dist i health, a nedostupan posluzitelj nije zeleno', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'billing-'));
    try {
      mkdirSync(join(dist, 'assets'));
      const js = (checkout: string) => writeFileSync(join(dist, 'assets', 'a.js'), `x={repairEndpoint:he.functionEndpoint(\`repair-docx\`),checkoutEndpoint:${checkout},}`);
      writeFileSync(join(dist, 'uvjeti.html'), '<p>Tijekom besplatne bete popravak se ne naplaćuje.</p>');
      const seen: string[] = [];
      const run = (billing: unknown, args = ['--dist', dist, '--functions', 'https://f.test/functions/v1']) => {
        seen.length = 0;
        return main(args, {
          fetchImpl: (async () => { if (billing === 'pad') throw new Error('nedostupno'); return new Response(JSON.stringify({ service: 'lekta', billing })); }) as typeof fetch,
          sleep: async () => {},
          log: (l: string) => seen.push(l), error: (l: string) => seen.push(l),
        });
      };
      js('``');
      expect(await run(free)).toBe(0);
      expect(await run(paid)).toBe(1);
      expect(await run('pad')).toBe(2);
      js('`https://pay.example/x`');
      expect(await run(free)).toBe(1);
      expect(seen.join('\n')).toContain('REPAIR_FREE_MODE');
      expect(await run(paid)).toBe(1);
      expect(seen.join('\n')).toContain('uvjeti.html');
      expect(await run(paid, [])).toBe(2);
    } finally { rmSync(dist, { recursive: true, force: true }); }
  });

  it.each([
    ['stari health pa novi', [null, null, paid], paid, 3],
    ['pad pa novi', ['pad', paid], paid, 2],
    ['odmah novi', [free, paid], free, 1],
    ['stari health do kraja', [null], null, 5],
    ['pad do kraja', ['pad'], 'pad', 5],
  ])('ponavlja citanje nakon deploya: %s', async (_name, answers, expected, reads) => {
    let calls = 0;
    const pauses: number[] = [];
    const fetchImpl = (async () => {
      const billing = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      if (billing === 'pad') throw new Error('nedostupno');
      return new Response(JSON.stringify({ service: 'lekta', ...(billing ? { billing } : {}) }));
    }) as typeof fetch;
    const got = readBillingWithRetry('https://f.test/functions/v1', { fetchImpl, sleep: async (ms: number) => { pauses.push(ms); } });
    if (expected === 'pad') await expect(got).rejects.toThrow('nedostupno'); else expect(await got).toEqual(expected);
    expect(calls).toBe(reads);
    expect(pauses).toEqual(Array(reads - 1).fill(5_000));
  });

  it.each([
    [{ REPAIR_FREE_MODE: 'true', STRIPE_SECRET_KEY: 'a', STRIPE_PUBLISHABLE_KEY: 'b', STRIPE_WEBHOOK_SECRET: 'c' }, free],
    [{ STRIPE_SECRET_KEY: 'a', STRIPE_PUBLISHABLE_KEY: 'b', STRIPE_WEBHOOK_SECRET: 'c' }, paid],
    [{ STRIPE_SECRET_KEY: 'a', STRIPE_PUBLISHABLE_KEY: 'b' }, { repair: 'paid', checkout: 'closed' }],
  ])('health javlja nacin (%#)', async (env: Record<string, string>, billing) => {
    let handler: ((req: Request) => Promise<Response>) | undefined;
    vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } });
    await import('../supabase/functions/health/index.ts');
    const body = await (await handler!(new Request('https://f.test/health'))).json();
    expect(body.billing).toEqual(billing);
  });
});

describe('nagrade se uz naplatu ne dodjeljuju', () => {
  it('obveza koja ceka zatvara se s razlogom, bez prava i bez ponavljanja', async () => {
    expect(referrerRewardSettlement(await declineReferrerReward())).toEqual({ settled: true, reason: 'rewards_disabled' });
    const { admin, calls } = fakeAdmin((c: FakeCall) => (c.table === 'webhook_events' || c.table === 'entitlements' ? { data: [] } : undefined));
    const row = { id: 'o-1', user_id: 'kupac', order_id: 'pi_1', payload: { workType: 'zavrsni' } };
    expect(await runReferrerRewardObligation(admin as unknown as ReferrerRewardDb, row, declineReferrerReward)).toBe('declined');
    expect(calls.filter((c) => c.table === 'entitlements' && writeOp(c) !== 'select')).toEqual([]);
    const update = calls.find((c) => c.table === 'bonus_outbox' && writeOp(c) === 'update');
    expect(update?.ops[0].args[0]).toMatchObject({ status: 'done', done_reason: 'rewards_disabled' });
  });

  it('tekst preporuke uz naplatu ne obecava nagradu', () => {
    const { title, reward } = referralShareCopy(true);
    expect(`${title} ${reward}`).not.toMatch(/slot|dobiva|prvu provjeru/i);
    expect(referralShareCopy(false).reward).toContain('besplatan seminarski slot');
  });
});
