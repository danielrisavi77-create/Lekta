/**
 * Polozaj i redoslijed dijelova koje umece `required-section-fixer` (audit placenog popravka).
 *
 * GOLDEN biljezi vidljivi tekst body-level odlomaka nakon primjene, kako se fixer ponasao PRIJE
 * popravka. Scenariji su u `tests/helpers/repair-required-section-order.ts`.
 */
import { describe, expect, it } from 'vitest';
import { requiredSectionFixer } from './required-section-fixer';
import { ORDER_SCENARIOS, runOrderScenario } from '../../tests/helpers/repair-required-section-order';

describe('required-section-fixer: polozaj umetnutog dijela', () => {
  it('GOLDEN: zateceno ponasanje prije popravka (2026-12-09)', () => {
    expect(ORDER_SCENARIOS.map((s) => [s.name, runOrderScenario(requiredSectionFixer, s).texts])).toEqual([
      ['sidro je naslov sazetka, polozaj after', ['Sazetak', 'Ključne riječi', 'Tijelo sazetka.', '1. Uvod', 'Tijelo uvoda.']],
      ['sidro je zadnji naslov, polozaj after', ['1. Uvod', 'Tijelo uvoda.', 'Abstract', 'Keywords', 'Abstract body.']],
      ['sidro je odlomak tijela, polozaj after', ['1. Uvod', 'Tijelo uvoda.', 'Abstract', 'Zavrsni odlomak.']],
      ['dva dijela na istom sidru before', ['ključne riječi / keywords', 'sažetak / abstract', 'Uvod', 'Tijelo uvoda.']],
    ]);
  });
});
