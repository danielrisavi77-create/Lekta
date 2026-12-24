// @vitest-environment node
/** Redak rucnog sadrzaja nije rucno oblikovan naslov; numerirani naslov i dalje jest. */
import { describe, expect, it } from 'vitest';
import { manualHeadingCandidates } from '../src/analysis/manual-heading-candidates';

const nadjeni = (tekstovi: string[]) => manualHeadingCandidates(tekstovi.map((text) => ({ text })), 'hr').candidates.map((p) => p.text);

describe('rucni sadrzaj', () => {
  it('retci s tockicama ili tabulatorom i brojem stranice nisu naslovi', () => {
    expect(nadjeni(['1. Uvod ........................ 3', '2.1. Okvir\t12', '3. Prilozi\u2026\u2026\u2026 iv'])).toEqual([]);
  });
  it('NEGATIVNA KONTROLA: naslovi istog teksta, i oni koji zavrsavaju brojem, ostaju nalaz', () => {
    const naslovi = ['1. Uvod', '2. Izbori 2024', '3. Zakljucak...'];
    expect(nadjeni(naslovi)).toEqual(naslovi);
  });
});
