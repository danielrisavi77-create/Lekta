// @vitest-environment node
import { expect, it } from 'vitest';
import { analyzeRequiredSectionsStructure } from '../src/analysis/required-sections-structure';
import { safePlaceProblems } from './helpers/required-section-safe-place';

it('obvezni dio se nudi samo uz dokazano mjesto, inace korisnik vidi razlog', () => {
  expect(safePlaceProblems(analyzeRequiredSectionsStructure)).toEqual([]);
});
