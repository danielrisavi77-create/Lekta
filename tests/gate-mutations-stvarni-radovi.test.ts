// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as lines from '../src/repair/non-heading-lines';
import { nonHeadingProblems } from './helpers/non-heading-problems';
import { once, withMutants } from './helpers/source-mutant';

const problems = (from: string, to: string) => withMutants([{
  relative: 'src/repair/non-heading-lines.ts', mutate: (source) => once(source, from, to),
}], (mod) => nonHeadingProblems(mod as unknown as typeof lines));

describe('mutacije: numerirani retci koji nisu naslov', () => {
  it('čista kontrola izvora i izdvojene kopije', async () => {
    expect(nonHeadingProblems(lines)).toEqual([]);
    expect(await problems('around === 2', 'around === 2')).toEqual([]);
  });
  it.each([
    ['mjera', 'MEASUREMENT.test(text) ||', 'false ||', 'propušten: 120 KS (90 kW)'],
    ['izračun s riječima', '&& !WORD.test(text)', '', 'odbijen: 3. W = snaga motora 2 generacije'],
    ['isto', 'SAME_SOURCE.test(text)', 'false', 'propušten: 7 Isto'],
    ['godina bez interpunkcije', String.raw`\s*[.,:]/iu`, '/iu', 'odbijen: 3 Kriza eura (2010)'],
    ['prvi naslov iza sadržaja', 'around === 2 ||', 'around >= 1 ||', 'sadržaj: 1,4,5,7'],
  ])('%s', async (_name, from, to, expected) => {
    expect(await problems(from, to)).toContain(expected);
  });
});
