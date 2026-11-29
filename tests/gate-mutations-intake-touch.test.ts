// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ULAZ_CSS, provjeriZamjenuNatpisa } from './helpers/intake-touch-hint-guard';

/** A-09: izvrseno ponasanje u pregledniku, cisti baseline i dvije mutacije izvora stila. */
describe('A-09 zamjena natpisa za ispustanje opisom za dodir', () => {
  const CSS = ULAZ_CSS();

  it('baseline: dodir vidi opis, mis vidi natpis za ispustanje', async () => {
    expect(await provjeriZamjenuNatpisa(CSS)).toEqual([]);
  }, 120_000);

  it('MUTACIJA: pravila izvan @media (pointer:coarse) skrivaju natpis i misu i dodiru', async () => {
    const mutant = CSS.replace('@media (pointer:coarse){', '@media all{');
    expect(mutant, 'mutacija se nije primila').not.toBe(CSS);
    expect(await provjeriZamjenuNatpisa(mutant)).toEqual([
      'mis: .intake-hint vidljiv=false, ocekivano true',
      'mis: .intake-hint-dodir vidljiv=true, ocekivano false',
    ]);
  }, 120_000);

  it('MUTACIJA: kasnije pravilo nadjacava skrivanje natpisa na dodiru', async () => {
    const mutant = CSS + '\n.intake-hint{display:block}\n';
    expect(await provjeriZamjenuNatpisa(mutant)).toEqual([
      'dodir: .intake-hint vidljiv=true, ocekivano false',
    ]);
  }, 120_000);
});
