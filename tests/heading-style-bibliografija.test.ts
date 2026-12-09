/**
 * `heading-style-fixer`: zapis literature, stavka rucnog sadrzaja i godina kao broj nisu naslov
 * (audit placenog popravka 2026-12-09).
 *
 * Prije popravka (commit 10d52401) detektor je na `effectus` odlomcima predodabirao
 * "2. Barise, Nikola. ...", "5. Freeman, R. Edward. ..." i "6. Grgic, Luka. ..." uz pravi naslov.
 * Scenariji i ocekivani odabir su u `tests/helpers/repair-heading-guard.ts`.
 */
import { describe, expect, it } from 'vitest';
import { detectHeadingStructure } from '../src/analysis/heading-structure';
import { headingGuardProblems } from './helpers/repair-heading-guard';

describe('heading-style-fixer: lazni kandidati', () => {
  it('GOLDEN: predodabrani su samo stvarni naslovi', () => {
    expect(headingGuardProblems(detectHeadingStructure)).toEqual([]);
  });
});
