// @vitest-environment node
/**
 * Preglednik salje dokument na popravak samo ako OPTIONS dopusti SVAKO zaglavlje koje klijent stvarno
 * salje. Uzivo 2026-12-24 nije: `x-lekta-response` je nedostajao, pa je svaki popravak padao na CORS-u.
 * Mjeri izvrseni klijent i izvrseni handler; mutant vraca zateceno stanje.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadRepair } from '../src/report/repair-client';
import { FREE_ENV, loadFreeTotalHarness, type FreeTotalState } from './helpers/repair-free-total-harness';

const FRAMING = '../src/report/repair-framing.ts';
const ORIGIN = 'https://lekta.hr';
/** Zaglavlja koja preglednik salje bez dopustenja. */
const BEZ_DOPUSTENJA = new Set(['accept', 'accept-language', 'content-language']);

vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({ createClient: () => ({}) }));
afterEach(() => { vi.doUnmock(FRAMING); vi.resetModules(); vi.unstubAllGlobals(); });

async function zaglavljaKlijenta(): Promise<string[]> {
  let poslano: string[] = [];
  const meta = { workType: 'diplomski', signals: { words: 1, titleMarker: null }, requests: [], consentVersion: 'v' } as never;
  await uploadRepair({ endpoint: 'https://primjer.supabase.co/functions/v1/repair-docx' }, 'token', new Uint8Array([1]), meta,
    (async (_url: string, init?: RequestInit) => {
      poslano = [...new Headers(init?.headers).keys()];
      return new Response('{}', { status: 500 });
    }) as unknown as typeof fetch);
  return poslano;
}

async function blokirana(): Promise<string[]> {
  const poslano = await zaglavljaKlijenta();
  expect(poslano).toEqual(expect.arrayContaining(['authorization', 'x-lekta-response']));
  const state: FreeTotalState = { db: null, applied: 0, outcome: 'changed' };
  const { handle } = await loadFreeTotalHarness(state, { ...FREE_ENV, ALLOWED_ORIGIN: ORIGIN });
  const res = await handle(new Request('https://f/repair-docx', { method: 'OPTIONS', headers: { Origin: ORIGIN } }));
  expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  const dopusteno = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase().split(',').map((h) => h.trim());
  return poslano.filter((h) => !BEZ_DOPUSTENJA.has(h) && !dopusteno.includes(h));
}

describe('CORS popravka', () => {
  it('preflight dopusta svako zaglavlje koje klijent salje', async () => {
    expect(await blokirana()).toEqual([]);
  }, 60_000);

  it('MUTANT: popis bez zaglavlja binarnog odgovora blokira popravak', async () => {
    vi.doMock(FRAMING, async (orig) => ({ ...(await orig<object>()), REPAIR_CORS_HEADERS: 'authorization, content-type, apikey' }));
    expect(await blokirana()).toEqual(['x-lekta-response']);
  }, 60_000);
});
