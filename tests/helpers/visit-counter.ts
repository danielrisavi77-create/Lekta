import { createContext, runInContext } from 'node:vm';

export const VISIT_TEST_ID = '11111111-2222-4333-8444-555555555555';

interface Over {
  hostname?: string; search?: string; hash?: string; referrer?: string;
  doNotTrack?: string; globalPrivacyControl?: boolean; webdriver?: boolean; fetchThrows?: boolean;
}
export interface VisitCall { url: string; init: Record<string, unknown>; body: { type: string; payload: Record<string, unknown> } }

/** Izvrsi posjeti.js u laznom prozoru. Pristup pohrani ili kolacicima baca, pa se ne moze sakriti. */
export function runVisitScript(script: string, over: Over = {}): VisitCall[] {
  const calls: VisitCall[] = [];
  const forbidden = (what: string) => ({ get() { throw new Error(`brojac cita ${what}`); } });
  const document = Object.defineProperties({ referrer: over.referrer ?? '' }, {
    cookie: forbidden('kolacice'), title: forbidden('naslov'),
  });
  const window = Object.defineProperties({
    location: { hostname: over.hostname ?? 'lekta.hr', pathname: '/rad/', search: over.search ?? '', hash: over.hash ?? '' },
    navigator: { doNotTrack: over.doNotTrack ?? null, globalPrivacyControl: over.globalPrivacyControl, webdriver: over.webdriver ?? false },
    document,
    fetch(url: string, init: Record<string, unknown>) {
      if (over.fetchThrows) throw new Error('mreza');
      calls.push({ url, init, body: JSON.parse(String(init.body)) });
      return Promise.resolve();
    },
  }, { localStorage: forbidden('localStorage'), sessionStorage: forbidden('sessionStorage') });
  runInContext(script, createContext({ window, URL, URLSearchParams }));
  return calls;
}

/** Popis krsenja privatnosti jednog posjeta s osjetljivom adresom; prazan niz je cisto. */
export function visitPrivacyProblems(script: string): string[] {
  let calls: VisitCall[];
  try {
    calls = runVisitScript(script, {
      search: '?ref=TAJNA1&session=TAJNA2&utm_source=osoba%40primjer.hr&utm_campaign=ljeto', hash: '#refresh_token=TAJNA3',
      referrer: 'https://primjer.hr/TAJNA4?q=TAJNA5',
    });
  } catch (e) {
    return [String((e as Error).message)];
  }
  if (calls.length !== 1) return [`zahtjeva: ${calls.length}`];
  const { init, body } = calls[0];
  const out: string[] = [];
  const sent = JSON.stringify(body);
  for (const s of ['TAJNA1', 'TAJNA2', 'TAJNA3', 'TAJNA4', 'TAJNA5', 'osoba']) if (sent.includes(s)) out.push(`salje ${s}`);
  const keys = Object.keys(body.payload).sort().join();
  if (keys !== 'hostname,referrer,salt,url,website') out.push(`polja: ${keys}`);
  if (init.credentials !== 'omit') out.push('salje kolacice');
  if (init.referrerPolicy !== 'no-referrer') out.push('salje punu adresu kao referrer');
  return out;
}
