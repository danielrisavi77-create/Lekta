// @vitest-environment node
/** MUTACIJA (B7): razlog neumetanja se izgubi, ponovi ili dopise gdje mu nije mjesto. Mutant daje TOCAN popis. */
import { describe, expect, it } from 'vitest';
import { reasonProblems } from './helpers/required-section-reason';
import { once, withMutants } from './helpers/source-mutant';

const problems = (from?: string, to = '') => withMutants(
  [{ relative: 'src/analysis/required-section-reason.ts', mutate: from === undefined ? undefined : (s) => once(s, from, to) }],
  (m) => reasonProblems(m.addMissingPlaceReason).map((p) => p.split(':')[0]),
);

describe('mutacija: razlog neumetanja obveznog dijela', () => {
  it('nemutirana kopija je cista', async () => expect(await problems()).toEqual([]));

  it.each<[string, string, string, string[]]>([
    ['razlog se ne upise', 'issue.detail = [issue.detail, ...text].filter(Boolean).join(\' \');', '', ['dva dijela, isti razlog', 'jedan dio, vise uvoda', 'dva razlicita razloga']],
    ['razlog i kad dio ima mjesto', 'if (missing.some((c) => c.insertionAnchor)) return;', '', ['jedan dio ima mjesto']],
    ['razlog i bez ponude u profilu', 'if (profile.sectionInsertOffered !== true) return;', '', ['profil ne nudi umetanje']],
    ['imenuje dio kojeg nalaz ne spominje', '.filter((c) => listed.includes(c.label))', '', ['dio kojeg nalaz ne spominje']],
    ['imenuje i dio koji postoji', '.filter((c) => !c.present)', '', ['jedan dio, vise uvoda']],
    ['isti razlog se ponavlja', 'byReason.set(reason, [', 'byReason.set(reason + " ".repeat(byReason.size), [', ['dva dijela, isti razlog', 'dva razlicita razloga']],
  ])('%s', async (_name, from, to, expected) => expect(await problems(from, to)).toEqual(expected));
});
