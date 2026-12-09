/**
 * Polozaj i redoslijed dijelova koje umece `required-section-fixer` (audit placenog popravka).
 *
 * Prije popravka (commit d66cd58a) dio usidren iza naslova "Sazetak" upadao je izmedju naslova i
 * njegova tijela, a "kljucne rijeci / keywords" na istom sidru zavrsavao je ispred
 * "sazetak / abstract". Scenariji i ocekivani tekst su u `tests/helpers/repair-required-section-order.ts`.
 */
import { describe, expect, it } from 'vitest';
import { requiredSectionFixer } from './required-section-fixer';
import { requiredSectionOrderProblems } from '../../tests/helpers/repair-required-section-order';

describe('required-section-fixer: polozaj umetnutog dijela', () => {
  it('GOLDEN: dio ide na kraj odjeljka i redom iz zahtjeva, a druga primjena je no-op', () => {
    expect(requiredSectionOrderProblems(requiredSectionFixer)).toEqual([]);
  });
});
