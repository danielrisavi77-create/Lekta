/**
 * Dorada popravka nakon audita placenog popravka (2026-12-09), cetiri nalaza:
 *   1. "1.<tab>Uvod" uz Word numeraciju zadrzavao je rucni broj (dvostruka numeracija);
 *   2. polozaj obveznog dijela ovisio je o polozaju postojecih dijelova u dokumentu, ne o redu profila;
 *   3. kljuc profila "keywordsEn" nije se prepoznavao, pa se engleske kljucne rijeci nisu trazile;
 *   4. prilozi s polozajem `after` zavrsavali su iza sazetka ili ispred zadnjeg zapisa literature;
 *   uz to `heading-style-fixer` vise ne dira tekstualne okvire.
 * Negativna kontrola: `tests/gate-mutations-repair-dorada.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { headingStyleFixer } from '../src/repair/fixers';
import { analyzeRequiredSectionsStructure } from '../src/analysis/required-sections-structure';
import { requiredSectionFixer } from '../src/repair/required-section-fixer';
import { headingDoradaProblems, placementProblems } from './helpers/repair-dorada';

describe('dorada popravka', () => {
  it('heading-style-fixer: rucni broj s tabulatorom i tekstualni okviri', () => {
    expect(headingDoradaProblems(headingStyleFixer)).toEqual([]);
  });

  it('required-section: polozaj po redu profila, prilozi na kraju, keywordsEn', () => {
    expect(placementProblems(analyzeRequiredSectionsStructure, requiredSectionFixer)).toEqual([]);
  });
});
