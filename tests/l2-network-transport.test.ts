// @vitest-environment happy-dom
/**
 * L2 (DAN-1628): registar mreznog prijenosa (src/config/network.ts). Sam registar je zadano zatvoren (DAN-1660);
 * Lektini ulazi registriraju `globalThis.fetch` u trenutku poziva (network-browser.ts, pa se Lektino ponasanje ne
 * mijenja); postavljen prijenos preusmjerava poziv; `'disabled'` iskljucuje mrezu
 * i svaki pozivatelj radi kao Lekta bez mreze; eksplicitni `fetchImpl` ima prednost. Uz to gard izvora.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { networkEntryProblems, networkTransportProblems, realEntrySources, realNetworkSources } from './helpers/network-transport-guard';

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => { vi.resetModules(); localStorage.clear(); document.body.innerHTML = ''; });
afterEach(() => { vi.unstubAllGlobals(); });

describe('registar prijenosa', () => {
  it('Lektin ulaz: globalThis.fetch u trenutku poziva; null vraca zadano', async () => {
    const net = await import('../src/config/network');
    await import('../src/config/network-browser');
    const stub = vi.fn();
    vi.stubGlobal('fetch', stub);
    expect(net.getNetworkTransport('crossref-existence')).toBe(stub);
    const mine = vi.fn();
    net.setNetworkTransport('crossref-existence', mine as never);
    expect(net.getNetworkTransport('crossref-existence')).toBe(mine);
    net.setNetworkTransport('crossref-existence', 'disabled');
    expect(net.getNetworkTransport('crossref-existence')).toBeNull();
    net.setNetworkTransport('crossref-existence', null);
    expect(net.getNetworkTransport('crossref-existence')).toBe(stub);
  });
});

describe('zatvoreno zadano stanje (DAN-1660)', () => {
  const VRSTE = ['crossref-existence', 'crossref-enrichment', 'domestic-corpus', 'tool-analytics', 'buduca-vrsta'] as never[];

  it('bez Lektine registracije svaka je vrsta zatvorena i provjera javlja "unchecked"', async () => {
    const net = await import('../src/config/network');
    const { verifyReference } = await import('../src/citations/verify-existence');
    const global = vi.fn();
    vi.stubGlobal('fetch', global);
    for (const v of VRSTE) expect(net.getNetworkTransport(v)).toBeNull();
    expect((await verifyReference({ doi: '10.1/zatvoreno' })).verdict).toBe('unchecked');
    expect(global).not.toHaveBeenCalled();
  });

  it("setNetworkDefault('disabled') vrijedi i kad se Lektin ulaz ucita kasnije; izbor za vrstu ima prednost", async () => {
    const net = await import('../src/config/network');
    net.setNetworkDefault('disabled');
    await import('../src/config/network-browser');
    vi.stubGlobal('fetch', vi.fn());
    for (const v of VRSTE) expect(net.getNetworkTransport(v)).toBeNull();
    const mine = vi.fn();
    net.setNetworkTransport('domestic-corpus', mine as never);
    expect(net.getNetworkTransport('domestic-corpus')).toBe(mine);
    expect(net.getNetworkTransport('tool-analytics')).toBeNull();
    net.setNetworkDefault(null);
    expect(net.getNetworkTransport('tool-analytics')).toBe(globalThis.fetch);
  });
});

describe('provjera postojanja (crossref-existence)', () => {
  it('postavljen prijenos prima poziv; globalni fetch se ne zove', async () => {
    const net = await import('../src/config/network');
    const { verifyReference, _clearExistenceCache } = await import('../src/citations/verify-existence');
    _clearExistenceCache();
    const global = vi.fn();
    vi.stubGlobal('fetch', global);
    const transport = vi.fn(async () => ok({ message: { DOI: '10.1/x', title: ['T'] } }));
    net.setNetworkTransport('crossref-existence', transport as never);
    await verifyReference({ doi: '10.1/x' });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(String(transport.mock.calls[0]?.[0])).toContain('api.crossref.org');
    expect(global).not.toHaveBeenCalled();
  });

  it("'disabled': 'unchecked' bez ijednog mreznog poziva; eksplicitni fetchImpl i dalje vrijedi", async () => {
    const net = await import('../src/config/network');
    const { verifyReference, _clearExistenceCache } = await import('../src/citations/verify-existence');
    _clearExistenceCache();
    const global = vi.fn();
    vi.stubGlobal('fetch', global);
    net.setNetworkTransport('crossref-existence', 'disabled');
    expect((await verifyReference({ doi: '10.1/y' })).verdict).toBe('unchecked');
    expect(global).not.toHaveBeenCalled();
    const explicit = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }));
    await verifyReference({ doi: '10.1/z' }, { fetchImpl: explicit as never });
    expect(explicit).toHaveBeenCalledTimes(1);
  });
});

describe('obogacivanje literature (crossref-enrichment, domestic-corpus)', () => {
  it("'disabled' daje prazan popis bez mreze", async () => {
    const net = await import('../src/config/network');
    const { enrichWithCrossref, enrichWithDomesticCorpus } = await import('../src/citations/bibliography-enrichment');
    const global = vi.fn();
    vi.stubGlobal('fetch', global);
    net.setNetworkTransport('crossref-enrichment', 'disabled');
    net.setNetworkTransport('domestic-corpus', 'disabled');
    expect(await enrichWithCrossref([{ id: 'b', fields: { title: 'Naslov rada o necemu' } }], { consent: true })).toEqual([]);
    expect(await enrichWithDomesticCorpus('https://korpus.test/api', [{ id: 'b', fields: { title: 'Naslov' } }], { consent: true })).toEqual([]);
    expect(global).not.toHaveBeenCalled();
  });

  it('postavljen prijenos domaceg korpusa prima poziv', async () => {
    const net = await import('../src/config/network');
    const { enrichWithDomesticCorpus } = await import('../src/citations/bibliography-enrichment');
    const transport = vi.fn(async () => ok({ candidates: [] }));
    net.setNetworkTransport('domestic-corpus', transport as never);
    await enrichWithDomesticCorpus('https://korpus.test/api', [{ id: 'b', fields: { title: 'Naslov' } }], { consent: true });
    expect(transport).toHaveBeenCalledTimes(1);
  });
});

describe('analitika alata (tool-analytics)', () => {
  it("'disabled': ne salje ni uz privolu i ne prikazuje traku za privolu", async () => {
    localStorage.setItem('lekta.analytics-consent.v1', JSON.stringify('granted'));
    const global = vi.fn(async () => ok({}));
    vi.stubGlobal('fetch', global);
    const net = await import('../src/config/network');
    net.setNetworkTransport('tool-analytics', 'disabled');
    const { trackToolEvent } = await import('../src/tools/tool-analytics');
    expect(await trackToolEvent('x')).toBe(false);
    expect(global).not.toHaveBeenCalled();
    localStorage.clear();
    vi.resetModules();
    const net2 = await import('../src/config/network');
    net2.setNetworkTransport('tool-analytics', 'disabled');
    await import('../src/tools/tool-analytics');
    expect(document.getElementById('lekta-tool-consent-banner')?.classList.contains('is-visible') ?? false).toBe(false);
  });

  it('postavljen prijenos prima dogadjaj uz privolu', async () => {
    localStorage.setItem('lekta.analytics-consent.v1', JSON.stringify('granted'));
    const net = await import('../src/config/network');
    const transport = vi.fn(async () => ok({}));
    net.setNetworkTransport('tool-analytics', transport as never);
    const { trackToolEvent } = await import('../src/tools/tool-analytics');
    expect(await trackToolEvent('klik')).toBe(true);
    // Modul pri pokretanju moze poslati i vlastiti dogadjaj; bitno je da 'klik' ide kroz postavljeni prijenos.
    const events = transport.mock.calls.map((c) => JSON.parse(String((c as unknown as [string, RequestInit])[1]?.body ?? '{}')).event);
    expect(events).toContain('klik');
  });
});

describe('gard: Lektini ulazi registriraju preglednikov prijenos', () => {
  const real = realEntrySources();
  it('baseline: svaki ulaz uvozi network-browser prije analitike', () => {
    expect(networkEntryProblems(real)).toEqual([]);
  });
  it('MUTACIJA: panel rezultata bez registracije i stranica s krivim redom obaraju gard', () => {
    const panel = 'src/ui/results/language-panels.ts';
    const stranica = 'src/tools/citat-page.ts';
    const reg = "import '../config/network-browser';\n";
    const m = {
      ...real,
      [panel]: real[panel].replace("import '../../config/network-browser';\n", ''),
      [stranica]: real[stranica].replace(reg, '').replace("import './tool-analytics';\n", `import './tool-analytics';\n${reg}`),
    };
    expect(networkEntryProblems(m)).toEqual([
      `${stranica}: network-browser dolazi nakon analitike`,
      `${panel}: ne uvozi network-browser`,
    ]);
  });
});

describe('gard: mreza samo kroz registar', () => {
  const real = realNetworkSources();
  it('baseline: stvarni izvori nemaju nijedan problem', () => {
    expect(networkTransportProblems(real)).toEqual([]);
  });
  it('MUTACIJA: povratak na globalThis.fetch u provjeri postojanja obara gard', () => {
    const p = 'src/citations/verify-existence.ts';
    const m = { ...real, [p]: real[p].replace("getNetworkTransport('crossref-existence') as unknown as FetchImpl | null", 'globalThis.fetch as unknown as FetchImpl') };
    expect(m[p]).not.toBe(real[p]);
    expect(networkTransportProblems(m)).toEqual([
      'src/citations/verify-existence.ts: globalThis.fetch mimo registra prijenosa',
      "src/citations/verify-existence.ts: ne cita prijenos 'crossref-existence'",
    ]);
  });
  it('MUTACIJA: izravan fetch( u analitici obara gard', () => {
    const p = 'src/tools/tool-analytics.ts';
    const m = { ...real, [p]: real[p].replace('await send(endpoint, {', 'await fetch(endpoint, {') };
    expect(m[p]).not.toBe(real[p]);
    expect(networkTransportProblems(m)).toEqual(['src/tools/tool-analytics.ts: izravan fetch( mimo registra prijenosa']);
  });
  it('MUTACIJA: domaci korpus opet na globalThis.fetch obara gard', () => {
    const p = 'src/citations/bibliography-enrichment.ts';
    const m = { ...real, [p]: real[p].replace("getNetworkTransport('domestic-corpus')", 'globalThis.fetch') };
    expect(networkTransportProblems(m)).toEqual([
      'src/citations/bibliography-enrichment.ts: globalThis.fetch mimo registra prijenosa',
      "src/citations/bibliography-enrichment.ts: ne cita prijenos 'domestic-corpus'",
    ]);
  });
});
