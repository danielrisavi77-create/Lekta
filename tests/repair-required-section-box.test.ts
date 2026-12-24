// @vitest-environment node
/**
 * B7: obvezni dio se uz Wordov tekstualni okvir (zapisan dvaput, `mc:Choice` i `mc:Fallback`) tiho
 * umetao na krivo mjesto: "Sazetak" ispred zahvale umjesto ispred uvoda. Sidro se racunalo iz istog
 * krivog odlomka, pa se samo potvrdilo.
 */
import { describe, expect, it } from 'vitest';
import { analyzeRequiredSectionsStructure } from '../src/analysis/required-sections-structure';
import { applyFixers } from '../src/repair/apply-fixers';
import { anchorProblems, BOX_CASES, LEGACY_CASES, legacyProblems, requiredSectionBoxProblems } from './helpers/required-section-box';

describe('B7: obvezni dio uz tekstualni okvir', () => {
  it.each(BOX_CASES)('$name', async (scenario) => {
    expect(await requiredSectionBoxProblems(applyFixers, scenario)).toEqual([]);
  });

  it.each(LEGACY_CASES)('zahtjev starijeg klijenta: $name', async (scenario) => {
    expect(await legacyProblems(applyFixers, scenario)).toEqual([]);
  });

  it('sidro mora dokazati odlomak koji je analiza vidjela, ne samo onaj na istom indeksu', () => {
    expect(anchorProblems(analyzeRequiredSectionsStructure)).toEqual([]);
    expect(anchorProblems(analyzeRequiredSectionsStructure, 'Uvod')).toEqual([]);
  });
});
