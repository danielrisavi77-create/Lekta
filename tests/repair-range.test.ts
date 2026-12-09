// @vitest-environment node
/**
 * Popravak postuje raspon, popis, minimum i maksimum pravila (2026-11-29).
 *
 * Do ovog datuma popravak je uzimao PRVU vrijednost popisa: 14 pt pod "10, 11 ili 12 pt" dobivao je
 * 10 pt, a sire margine pod "najmanje 2,5 cm" spustale su se na 2,5 cm. Ispravno: vrijednost koju
 * analiza prihvaca ostaje netaknuta, vrijednost izvan ide na NAJBLIZU granicu, minimum samo dize,
 * maksimum samo spusta, tocno pravilo ostaje tocno. Mutacije su u
 * tests/gate-mutations-repair-raspon.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { resolveTarget } from '../src/repair/target-constraint';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildRepairableItems, footnoteTypographyRepairableItem, paramsForCheck } from '../src/ui/repair-items';
import { resolveParams } from '../src/repair/param-authority';
import { RANGE_SCENARIOS, rangeRepairProblems } from './helpers/repair-range';

describe('resolveTarget: raspon, popis, minimum, maksimum, tocno', () => {
  it('raspon: unutar se ne dira, izvan ide na najblizu granicu', () => {
    const r = { kind: 'range', min: 10, max: 12 } as const;
    expect(resolveTarget(14, r)).toBe(12);
    expect(resolveTarget(9, r)).toBe(10);
    expect(resolveTarget(11, r)).toBeNull();
    expect(resolveTarget(10, r)).toBeNull();
    expect(resolveTarget(12, r)).toBeNull();
    // Granice zadane obrnutim redom vrijede jednako.
    expect(resolveTarget(14, { kind: 'range', min: 12, max: 10 })).toBe(12);
  });

  it('popis: clan se ne dira, ostalo ide na najblizi clan, ne na prvi', () => {
    const s = { kind: 'set', values: [10, 11, 12] } as const;
    expect(resolveTarget(14, s, 0.1)).toBe(12);
    expect(resolveTarget(9, s, 0.1)).toBe(10);
    expect(resolveTarget(11, s, 0.1)).toBeNull();
    expect(resolveTarget(11.05, s, 0.1)).toBeNull();
    expect(resolveTarget(10, { kind: 'set', values: [12, 11] }, 0.1)).toBe(11);
    // Jednako udaljeni: pobjeduje raniji clan u redoslijedu profila.
    expect(resolveTarget(11, { kind: 'set', values: [12, 10] }, 0)).toBe(12);
    expect(resolveTarget(11, { kind: 'set', values: [10, 12] }, 0)).toBe(10);
  });

  it('minimum samo dize, maksimum samo spusta', () => {
    expect(resolveTarget(2, { kind: 'min', value: 2.5 })).toBe(2.5);
    expect(resolveTarget(3, { kind: 'min', value: 2.5 })).toBeNull();
    expect(resolveTarget(2.5, { kind: 'min', value: 2.5 })).toBeNull();
    expect(resolveTarget(14, { kind: 'max', value: 12 })).toBe(12);
    expect(resolveTarget(10, { kind: 'max', value: 12 })).toBeNull();
  });

  it('tocno pravilo ostaje tocno', () => {
    expect(resolveTarget(14, { kind: 'exact', value: 12 })).toBe(12);
    expect(resolveTarget(10, { kind: 'exact', value: 12 })).toBe(12);
    expect(resolveTarget(12, { kind: 'exact', value: 12 })).toBeNull();
  });
});

describe('zahtjev popravka nosi cijelo pravilo, ne samo prvu vrijednost', () => {
  it('popis velicina i fontova putuje uz prvu vrijednost; jednoznacno pravilo ostaje kakvo je bilo', () => {
    expect(paramsForCheck('font-size', { size: [10, 11, 12] })).toEqual({ fontSizePt: 10, fontSizeAllowedPt: [10, 11, 12] });
    expect(paramsForCheck('font-size', { size: [12] })).toEqual({ fontSizePt: 12 });
    expect(paramsForCheck('font', { font: ['Times New Roman', 'Arial'] })).toEqual({ fontName: 'Times New Roman', fontNameAllowed: ['Times New Roman', 'Arial'] });
    expect(paramsForCheck('font', { font: ['Times New Roman'] })).toEqual({ fontName: 'Times New Roman' });
    expect(paramsForCheck('font-size', { size: [12, 11] })).toEqual({ fontSizePt: 12, fontSizeAllowedPt: [12, 11] });
  });

  it('minimum margina putuje uz margine samo kad ga profil propisuje', () => {
    const margins = { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 };
    expect(paramsForCheck('margins', { margins, marginsMinimum: true })).toEqual({ ...margins, minimum: true });
    expect(paramsForCheck('margins', { margins })).toEqual(margins);
  });

  it('popis velicina fusnota vise ne nestaje kao NaN', () => {
    expect(footnoteTypographyRepairableItem([], { footnoteSize: [10, 12] })[0]?.params).toMatchObject({ fontSizePt: 10, fontSizeAllowedPt: [10, 12] });
    const single = footnoteTypographyRepairableItem([], { footnoteSize: [10] })[0]?.params;
    expect(single).toMatchObject({ fontSizePt: 10 });
    expect(single).not.toHaveProperty('fontSizeAllowedPt');
  });
});

describe('popravak nad stvarnim dokumentom: stvarna analiza mjeri ishod', () => {
  it('tablica scenarija pokriva raspon, popis, minimum, tocno i netaknuto (gard nije vakuumski)', () => {
    expect(RANGE_SCENARIOS.length).toBe(16);
    expect(RANGE_SCENARIOS.filter((s) => 'untouched' in s.expect).length).toBe(6);
    expect(new Set(RANGE_SCENARIOS.map((s) => s.checkId))).toEqual(new Set(['font-size', 'font', 'margins', 'footnote-size']));
  });

  it('BASELINE: nijedan scenarij nema problema', async () => {
    expect(await rangeRepairProblems({ applyFixers, paramsForCheck, buildRepairableItems, footnoteTypographyRepairableItem })).toEqual([]);
  }, 120_000);
});

describe('serverski autoritet nosi popis i minimum (pecena mapa koju server stvarno koristi)', () => {
  it('za poznat par (profil, pravilo) server salje popis velicina, popis fontova i minimum margina', () => {
    const server = (profileId: string, check: string, fixerId: string) => resolveParams(profileId, `${profileId}--${check}`, fixerId, {});
    expect(server('fbf-specijalisticki', 'font-size', 'font-fixer')).toEqual({ source: 'profile', params: { fontSizePt: 10, fontSizeAllowedPt: [10, 11, 12] } });
    expect(server('ptfos-diplomski', 'font-size', 'font-fixer')).toEqual({ source: 'profile', params: { fontSizePt: 11, fontSizeAllowedPt: [11, 12] } });
    expect(server('efzg-zavrsni', 'font', 'font-fixer')).toEqual({ source: 'profile', params: { fontName: 'Times New Roman', fontNameAllowed: ['Times New Roman', 'Arial'] } });
    expect(server('forenzika-diplomski', 'margins', 'margins-fixer')).toEqual({ source: 'profile', params: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5, minimum: true } });
    // Zapis nosi samo cilj [12], a analiza prihvaca "12 ili 11": popis putuje iz profila uz cilj iz zapisa.
    expect(server('fesb-zavrsni', 'font-size', 'font-fixer')).toEqual({ source: 'profile', params: { fontSizePt: 12, fontSizeAllowedPt: [12, 11] } });
    // Jednoznacno pravilo ostaje bez popisa.
    expect(server('efzg-zavrsni', 'font-size', 'font-fixer').params).not.toHaveProperty('fontSizeAllowedPt');
  });
});
