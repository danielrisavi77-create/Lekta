// @vitest-environment node
import { expect, it } from 'vitest';
import { analyzeRequiredSectionsStructure } from '../src/analysis/required-sections-structure';
import { detectScoredSections } from '../src/analysis/scored-sections';
import { inlineLabelProblems, inlineScoredProblems } from './helpers/required-section-inline';

it('ponuda umetanja: oznaka u istom retku', () => expect(inlineLabelProblems(analyzeRequiredSectionsStructure)).toEqual([]));

it('bodovana provjera nad istim odlomcima', () => expect(inlineScoredProblems(detectScoredSections)).toEqual([]));
