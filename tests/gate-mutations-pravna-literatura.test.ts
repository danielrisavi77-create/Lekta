// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { unmeasuredLegalBibliography } from '../src/analysis/legal-bibliography-coverage';
import { legalBibliographyProblems } from './helpers/legal-bibliography-coverage';
import { once, withMutants } from './helpers/source-mutant';

const relative = 'src/analysis/legal-bibliography-coverage.ts';

function mutated(from: string, to: string) {
  return withMutants([{ relative, mutate: src => once(src, from, to) }],
    mod => legalBibliographyProblems(mod.unmeasuredLegalBibliography));
}

describe('DAN-1614: mutacije potpunosti pravne literature', () => {
  it('razlikuje prepoznate zapise i slučajeve za ručnu provjeru', () => {
    expect(legalBibliographyProblems(unmeasuredLegalBibliography)).toEqual([]);
  });

  it('otkriva povratak na prolaz svih dugih zapisa', async () => {
    expect(await mutated('if (!unknown) return null;', 'return null;'))
      .toEqual(['nepoznato', 'redni broj nije oznaka propisa', 'samo naziv suda', 'uputnica', 'bez poveznice']);
  });

  it('otkriva prijenos provjere godine s knjige na pravne izvore', async () => {
    expect(await mutated('return /\\d/.test(text);', 'return legalYears(text).length > 0;'))
      .toEqual(['propis']);
  });
});
