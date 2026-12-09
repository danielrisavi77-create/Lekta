// @vitest-environment node
/**
 * Mutacije garda "popravak postuje raspon i minimum" (tests/helpers/repair-range.ts, 2026-11-29).
 *
 * Svaki mutant vraca IZVOR u stanje prije popravka i podmece se kroz vi.doMock samo za svjeze
 * ucitan lanac (apply-fixers, fixers, repair-items, repair-accepted-values); stvarni dokument, stvarni applyFixers i stvarna
 * analiza ostaju. Test tvrdi TOCAN popis problema koji mutant izaziva.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TargetConstraint } from '../src/repair/target-constraint';
import { rangeRepairProblems, type RangeRepairDeps } from './helpers/repair-range';

async function realDeps(): Promise<RangeRepairDeps> {
  const { applyFixers } = await import('../src/repair/apply-fixers');
  const { paramsForCheck, buildRepairableItems, footnoteTypographyRepairableItem } = await import('../src/ui/repair-items');
  return { applyFixers, paramsForCheck, buildRepairableItems, footnoteTypographyRepairableItem };
}

afterEach(() => {
  vi.doUnmock('../src/repair/target-constraint');
  vi.doUnmock('../src/ui/repair-accepted-values');
  vi.doUnmock('../src/repair/run-level');
  vi.doUnmock('../src/ui/repair-items');
  vi.resetModules();
});

describe('mutacije: popravak raspona, popisa i minimuma', () => {
  it('MUTANT "prva vrijednost": razrjesivac cilja uvijek bira prvu vrijednost i minimum tretira kao tocno', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: fixers.ts do 2026-11-29 upisivao je prvu vrijednost popisa
    // (fontSizePt = size[0]) i margine kao tocan cilj, bez obzira na zateceno stanje.
    vi.doMock('../src/repair/target-constraint', () => ({
      resolveTarget: (current: number, c: TargetConstraint, tolerance = 0): number | null => {
        const first = c.kind === 'set' ? c.values[0] : c.kind === 'range' ? c.min : c.value;
        return first === undefined || Math.abs(current - first) <= tolerance ? null : first;
      },
    }));
    expect(await rangeRepairProblems(await realDeps())).toEqual([
      'fbf 14 pt pod 10-12: ocekivano 12, dobiveno 10',
      'fbf 11 pt pod 10-12: dokument koji analiza prihvaca je promijenjen (11 -> 10)',
      'fbf 11 pt iz stila pod 10-12: dokument koji analiza prihvaca je promijenjen (11 -> 10)',
      'fesb 11 pt pod 12 ili 11: dokument koji analiza prihvaca je promijenjen (11 -> 12)',
      'fesb 10 pt pod 12 ili 11: ocekivano 11, dobiveno 12',
      'forenzika margine 3/3/2/3 pod najmanje 2,5: ocekivano {"top":3,"right":3,"bottom":2.5,"left":3}, dobiveno {"top":2.5,"right":2.5,"bottom":2.5,"left":2.5}',
      'forenzika margine 3 pod najmanje 2,5: dokument koji analiza prihvaca je promijenjen ({"top":3,"right":3,"bottom":3,"left":3} -> {"top":2.5,"right":2.5,"bottom":2.5,"left":2.5})',
      'fusnote 12 pt pod 10 ili 12: dokument koji analiza prihvaca je promijenjen (12 -> 10)',
      'fusnote 14 pt pod 10 ili 12: ocekivano 12, dobiveno 10',
    ]);
  }, 180_000);

  it('MUTANT "samo prva vrijednost u zahtjevu": repair-items ne salje popis ni minimum', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: paramsForCheck do 2026-11-29 vracao je { fontSizePt: size[0] },
    // { fontName: font[0] } i margine bez `minimum`, pa fixer nije ni znao za ostale vrijednosti.
    const strip = (params: Record<string, unknown> | null) => {
      if (!params) return params;
      const { fontSizeAllowedPt: _s, fontNameAllowed: _f, minimum: _m, ...rest } = params;
      return rest;
    };
    vi.doMock('../src/ui/repair-items', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../src/ui/repair-items')>();
      return {
        ...orig,
        paramsForCheck: (checkId: string, profile: any) => strip(orig.paramsForCheck(checkId, profile)),
        buildRepairableItems: (...args: Parameters<typeof orig.buildRepairableItems>) =>
          orig.buildRepairableItems(...args).map((item) => ({ ...item, params: strip(item.params) ?? {} })),
        footnoteTypographyRepairableItem: (checks: any[], profile: any) =>
          orig.footnoteTypographyRepairableItem(checks, profile).map((item) => ({ ...item, params: strip(item.params) ?? {} })),
      };
    });
    expect(await rangeRepairProblems(await realDeps())).toEqual([
      'fbf 14 pt pod 10-12: ocekivano 12, dobiveno 10',
      'fbf 11 pt pod 10-12: dokument koji analiza prihvaca je promijenjen (11 -> 10)',
      'fbf 11 pt iz stila pod 10-12: dokument koji analiza prihvaca je promijenjen (11 -> 10)',
      'fesb 11 pt pod 12 ili 11: dokument koji analiza prihvaca je promijenjen (11 -> 12)',
      'fesb 10 pt pod 12 ili 11: ocekivano 11, dobiveno 12',
      'efzg Arial pod TNR ili Arial: dokument koji analiza prihvaca je promijenjen (Arial -> Times New Roman)',
      'forenzika margine 3/3/2/3 pod najmanje 2,5: ocekivano {"top":3,"right":3,"bottom":2.5,"left":3}, dobiveno {"top":2.5,"right":2.5,"bottom":2.5,"left":2.5}',
      'forenzika margine 3 pod najmanje 2,5: dokument koji analiza prihvaca je promijenjen ({"top":3,"right":3,"bottom":3,"left":3} -> {"top":2.5,"right":2.5,"bottom":2.5,"left":2.5})',
      'fusnote 12 pt pod 10 ili 12: dokument koji analiza prihvaca je promijenjen (12 -> 10)',
      'fusnote 14 pt pod 10 ili 12: ocekivano 12, dobiveno 10',
    ]);
  }, 180_000);

  it('MUTANT "zapis pobjeduje profil": cilj iz zapisa pravila putuje bez popisa koji analiza prihvaca', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: buildRepairableItems do 2026-11-29 uzimao je samo vrijednost zapisa
    // (fesb-zavrsni `[12]`), pa je pecena mapa slala tocnih 12 pt iako analiza prihvaca "12 ili 11".
    vi.doMock('../src/ui/repair-accepted-values', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../src/ui/repair-accepted-values')>()),
      withAnalysisAccepted: (_checkId: string, params: Record<string, unknown> | null) => params,
    }));
    expect(await rangeRepairProblems(await realDeps())).toEqual([
      'fesb 11 pt pod 12 ili 11: dokument koji analiza prihvaca je promijenjen (11 -> 12)',
      'fesb 10 pt pod 12 ili 11: ocekivano 11, dobiveno 12',
    ]);
  }, 180_000);

  it('MUTANT "naslijedjeno se ne zbraja": mjerenje zatecene velicine broji tekst iz stila odvojeno', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: dominantBodyRunProperty do nalaza pregleda PR-a #403 nije primao
    // vrijednost stila, pa je manjinska izravna velicina pobjedjivala djelotvornu dominantu.
    vi.doMock('../src/repair/run-level', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../src/repair/run-level')>();
      return {
        ...orig,
        dominantBodyRunProperty: (xml: string, allowed: string | readonly string[], property: 'size' | 'font') => orig.dominantBodyRunProperty(xml, allowed, property),
      };
    });
    expect(await rangeRepairProblems(await realDeps())).toEqual([
      'fesb mijesano 14 iz stila i izravno, 11 izravno pod 12 ili 11: ocekivano 12, dobiveno 14',
    ]);
  }, 180_000);
});
