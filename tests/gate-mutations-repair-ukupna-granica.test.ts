// @vitest-environment node
/**
 * Mutacije garda "ukupna dnevna granica besplatnog popravka omedjuje trosak vlasnika"
 * (tests/helpers/repair-free-total-handler.ts). Mutant zamjenjuje modul granice, a stvarni handler ostaje.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAdmin } from './helpers/fake-supabase';
import { freePersonalProblems, freeTotalProblems } from './helpers/repair-free-total-handler';
import { FREE_ENV, fakeApply, loadFreeTotalHarness, type FreeTotalState } from './helpers/repair-free-total-harness';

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

type Mod = typeof import('../supabase/functions/repair-docx/free-total-cap.ts');
const CAP = '../supabase/functions/repair-docx/free-total-cap.ts';

async function problemsWith(mutate: (real: Mod) => Partial<Mod>): Promise<string[]> {
  vi.doMock(CAP, async (orig) => {
    const real = await orig<Mod>();
    return { ...real, ...mutate(real) };
  });
  return freeTotalProblems(await loadFreeTotalHarness(state));
}

afterEach(() => {
  vi.doUnmock(CAP);
  vi.doUnmock('../src/report/repair-limits.ts');
  vi.resetModules();
});

describe('mutacije: ukupna dnevna granica besplatnog popravka', () => {
  it('cisto prije mutacija', async () => {
    expect(await freeTotalProblems(await loadFreeTotalHarness(state))).toEqual([]);
  }, 30_000);

  it('MUTANT "granica ugasena": uvijek ok', async () => {
    const problems = await problemsWith(() => ({ freeTotalStatus: async () => 'ok' }));
    expect(problems).toContain('na granici: ocekivano 429 free_total, dobiveno 200');
    expect(problems).toContain('istodobno: uz 2 preostalih mjesta provedeno 4 od 4 popravka');
  }, 30_000);

  it('MUTANT "fail-open": necitljiv broj se tumaci kao ispod granice', async () => {
    const problems = await problemsWith((real) => ({
      freeTotalStatus: async (...a) => { const s = await real.freeTotalStatus(...a); return s === 'error' ? 'ok' : s; },
    }));
    expect(problems).toHaveLength(4);
    expect(problems.every((p) => p.startsWith('necitljiv broj ('))).toBe(true);
  }, 30_000);

  it('MUTANT "bez dnevnika pokusaja": broje se samo report_generations, pa su nula izmjena, odbijena isporuka i zahtjevi u tijeku besplatni', async () => {
    const problems = await problemsWith((real) => ({
      freeTotalStatus: (admin, cap, now) => real.freeTotalStatus({
        from: (t: string) => (t === 'repair_attempt_log'
          ? { select: () => ({ gt: async () => ({ count: 0, error: null }) }) }
          : admin.from(t)),
      }, cap, now),
    }));
    expect(problems).toContain('ishod no_change: nakon 5 popravaka ocekivano 429 free_total, dobiveno 200');
    expect(problems).toContain('ishod integrity: nakon 5 popravaka ocekivano 429 free_total, dobiveno 200 integrity_failed');
    expect(problems).toContain('istodobno: uz 2 preostalih mjesta provedeno 4 od 4 popravka');
  }, 30_000);

  const personal = () => freePersonalProblems((env) => loadFreeTotalHarness(state, { ...FREE_ENV, ...env }));

  it('MUTANT "osobne granice ugasene": korisnik i IP preko granice prolaze', async () => {
    vi.doMock(CAP, async (orig) => ({ ...(await orig<Mod>()), freePersonalStatus: async () => 'ok' }));
    const problems = await personal();
    expect(problems).toContain('korisnik na granici (postavljena): ocekivano 429 rate_limited free_user, dobiveno 200');
    expect(problems).toContain('IP na granici (postavljena): ocekivano 429 rate_limited free_ip, dobiveno 200');
  }, 30_000);

  it('MUTANT "Number()": neispravna granica je NaN i nestane, a prazna je 0 i blokira sve', async () => {
    vi.doMock('../src/report/repair-limits.ts', async (orig) => ({
      ...(await orig<typeof import('../src/report/repair-limits.ts')>()),
      resolveCap: (raw: string | undefined, fallback: number) => Number(raw ?? fallback),
    }));
    const problems = await personal();
    expect(problems).toContain('korisnik na granici (neispravna): ocekivano 429 rate_limited free_user, dobiveno 200');
    expect(problems).toContain('IP na granici (neispravna): ocekivano 429 rate_limited free_ip, dobiveno 200');
    expect(problems).toContain('korisnik ispod granice (prazna): ocekivano 200, dobiveno 429 rate_limited free_user');
    expect(problems.filter((p) => p.includes('(postavljena)'))).toEqual([]);
  }, 30_000);
});
