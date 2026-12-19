// @vitest-environment node
/**
 * L2 (DAN-1628) E: tri Codex ispravka u src/citations iz Ducturine zakrpe nad Lektom
 * (Institution_front_web_chrome packages/lekta, ductura/codex-nalazi.test.ts). Promjena zadanog mreznog
 * prijenosa iz iste zakrpe NIJE ovdje: ide u zaseban PR s registrom prijenosa.
 */
import { describe, expect, it } from 'vitest';
import { enrichWithCrossref } from '../src/citations/bibliography-enrichment';


describe('enrichWithCrossref: bodovanje naslova cuva granice rijeci', () => {
  it('blizi naslov pobjedjuje nepovezani prvi rezultat', async () => {
    const item = (title: string, doi: string) => ({ DOI: doi, title: [title], issued: { 'date-parts': [[2020]] } });
    const fetchImpl = async () => ({
      ok: true, status: 200,
      json: async () => ({ message: { items: [item('Zbirka recepata za ljeto', '10.1/a'), item('Climate change impacts on coastal cities worldwide', '10.1/b')] } }),
    });
    const result = await enrichWithCrossref(
      [{ id: 'b-1', fields: { title: 'Climate change impacts on coastal cities' } }],
      { consent: true, fetchImpl: fetchImpl as never },
    );
    expect(result[0]?.fields.doi).toBe('10.1/b');
  });
});

describe('verifyReferences: rok prekida i poziv u tijeku', () => {
  it('prijenos koji nikad ne odgovori ne drzi seriju iza roka', async () => {
    const { verifyReferences, _clearExistenceCache } = await import('../src/citations/verify-existence');
    _clearExistenceCache();
    let signalSeen: AbortSignal | undefined;
    const fetchImpl = ((_url: string, init?: { signal?: AbortSignal }) => { signalSeen = init?.signal; return new Promise(() => {}); }) as never;
    const started = Date.now();
    const out = await verifyReferences([{ doi: '10.1234/spor' }, { doi: '10.1234/drugi' }], { fetchImpl, delayMs: 0, deadlineMs: 50 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(out.map((r) => r.verdict)).toEqual(['unchecked', 'unchecked']);
    expect(signalSeen?.aborted).toBe(true);
  });
});

describe('parseReferenceFile (CSL): datum pristupa u hrvatskom redoslijedu', () => {
  it('[[2026, 7, 3]] daje "3. 7. 2026.", djelomican datum ostaje ispravan', async () => {
    const { parseReferenceFile } = await import('../src/citations/import-references');
    const csl = (parts: unknown[]) => JSON.stringify([{ type: 'webpage', title: 'Izmisljena stranica', URL: 'https://primjer.hr/a', accessed: { 'date-parts': [parts] } }]);
    expect(parseReferenceFile(csl([2026, 7, 3]), 'csl')[0].fields.accessed).toBe('3. 7. 2026.');
    expect(parseReferenceFile(csl(['2026', '07', '03']), 'csl')[0].fields.accessed).toBe('3. 7. 2026.');
    expect(parseReferenceFile(csl([2026, 7]), 'csl')[0].fields.accessed).toBe('7. 2026.');
    expect(parseReferenceFile(csl([2026]), 'csl')[0].fields.accessed).toBe('2026.');
  });
});
