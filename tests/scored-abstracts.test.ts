// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { detectScoredSections } from '../src/analysis/scored-sections';
import type { Check } from '../src/scoring/checks';
import { buildComposedProfile } from './helpers/conformance';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const hr = 'sažetak na hrvatskom';
const en = 'sažetak na engleskom';
const heading = (text: string): ParaSpec => ({ text, styleId: 'Heading1' });

async function analyze(profileId: string, workType: string, sections: ParaSpec[]) {
  const profile = buildComposedProfile({ id: profileId, profileId, workType });
  const result = await analyzeDocx(buildDocxFile({ paragraphs: sections }), profile, {
    profileId, workType, language: 'hr', citationStyle: profile.recommendedCitation || 'fpzg',
    strictness: 'standard', methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  const checks = result.checks as Check[];
  const required = checks.filter(c => c.id === 'structure.sections.profile');
  expect(required).toHaveLength(1);
  expect(required[0]).toMatchObject({ max: 7, scored: true });
  return required[0];
}

// Na ovoj provjeri boduju se naslovi, ne stvarni jezik ni sadržaj sažetaka.
const ffzg = (extra: ParaSpec[]) => analyze('ffzg-svedski-zavrsni', 'final', [
  ...['Uvod', 'Razrada', 'Zaključak', 'Literatura'].map(heading), ...extra,
]);

describe('DAN-1616: odvojeni naslovi za hrvatski i engleski sažetak', () => {
  it.each([
    ['Sažetak', 'Abstract'],
    ['4. SAŽETAK', '5. ABSTRACT'],
    ['Sažetak na hrvatskom', 'Sažetak na engleskom'],
    ['Sažetak na hrvatskom jeziku', 'Abstract'],
    ['Sažetak', 'Sažetak na engleskom jeziku'],
  ])('FFZG prihvaća %s i %s', async (first, second) => {
    expect(await ffzg([heading(first), heading(second)])).toMatchObject({ earned: 7, status: 'pass' });
  });

  it.each([
    { titles: ['Sažetak'], missing: en },
    { titles: ['Abstract'], missing: hr },
    { titles: ['Sažetak na engleskom'], missing: hr },
    { titles: ['Sažetak na hrvatskom i engleskom'], missing: en },
    { titles: ['Sažetak', 'Sažetak na hrvatskom'], missing: en },
    { titles: ['Abstract', 'Abstract'], missing: hr },
    { titles: ['Sažetak na njemačkom', 'Abstract'], missing: hr },
    { titles: ['Sažetak', 'Abstract algebra'], missing: en },
  ])('FFZG razlikuje naslove $titles', async ({ titles, missing }) => {
    expect(await ffzg(titles.map(heading))).toMatchObject({ earned: 6, status: 'warn', detail: `Nije prepoznato: ${missing}` });
  });

  it('ne priznaje stavke sadržaja ni obične rečenice kao odvojene sažetke', async () => {
    const field = '<w:p><w:fldSimple w:instr=" TOC "><w:r><w:t>Abstract</w:t></w:r></w:fldSimple></w:p>';
    const check = await ffzg([
      { text: 'Sažetak', styleId: 'TOC1' }, { text: 'Abstract ..... 14' },
      { text: '', raw: field }, { text: 'Sažetak nedostaje.' }, { text: 'Abstract unavailable.' },
    ]);
    expect(check).toMatchObject({ earned: 5, status: 'warn' });
  });

  it('na Forenzici jedan engleski naslov ne može potvrditi i hrvatski sažetak', async () => {
    const base = ['Uvod', 'Cilj rada', 'Izvori podataka i metode', 'Rezultati', 'Rasprava', 'Zaključci',
      'Sažetak na engleskom jeziku', 'Literatura', 'Životopis'].map(heading);
    const run = (titles: ParaSpec[]) => analyze('forenzika-diplomski', 'graduate', titles);
    expect(await run(base)).toMatchObject({ earned: 6, detail: 'Nije prepoznato: Sažetak na hrvatskom jeziku' });
    expect(await run([...base, heading('Sažetak')])).toMatchObject({ earned: 7, status: 'pass' });
    const english = base.findIndex(p => p.text === 'Sažetak na engleskom jeziku');
    expect(await run([...base.slice(0, english), heading('Sažetak'), heading('Summary'), ...base.slice(english + 1)]))
      .toMatchObject({ earned: 7, status: 'pass' });
  });

  it('ne proširuje jedini zahtjev, alternative u istom zahtjevu ili drukčiji par jezika', () => {
    const titles = [{ text: 'Sažetak', index: 1 }, { text: 'Abstract', index: 2 }];
    const found = (...groups: string[][]) => detectScoredSections(titles, 'hr',
      groups.map(terms => ({ label: terms[0], terms }))).required.map(r => r.found);
    expect(found([hr])).toEqual([false]);
    expect(found([en])).toEqual([false]);
    expect(found([hr, en])).toEqual([false]);
    expect(found([hr], ['sažetak na švedskom'])).toEqual([false, false]);
    expect(found(['sažetak na francuskom'], [en])).toEqual([false, false]);
    expect(found([en], [hr])).toEqual([true, true]);
  });
});
