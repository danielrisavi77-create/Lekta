// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import type { Check } from '../src/scoring/checks';
import { allConformanceCases, buildComposedProfile } from './helpers/conformance';
import { buildDocxFile } from './helpers/docx-builder';
import { body, heading, line } from './corpus/builder/baseline';

const url = 'https://example.org/2025/03/15/izvjesce';
const entry = 'Kovač, A. (2022). Izvješće objavljeno 15. 3. 2022.';
const pass = { status: 'pass', earned: 5, max: 5 };
const warn = { status: 'warn', earned: 4, max: 5 };

async function analyzeDate(parts: string[], profileId: string, citationStyle?: string) {
  const c = allConformanceCases().find(x => x.profileId === profileId)!;
  const profile = buildComposedProfile({ ...c, citationStyle });
  const settings = { profileId, workType: c.workType, citationStyle: citationStyle ?? profile.recommendedCitation,
    citationStyleExplicit: citationStyle !== undefined,
    language: 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {} };
  const doc = buildDocxFile({ paragraphs: [
    heading('Uvod'), ...body(80), heading('Literatura'), ...parts.map(p => line(p)),
  ] });
  const result = await analyzeDocx(doc, profile, settings, () => {}, { skipFinalDelay: true });
  const matches = (result.checks as Check[]).filter(x => x.id === 'reference.access-date');
  expect(matches).toHaveLength(1);
  const refs = result.details.references as { raw: string; p: number }[];
  expect(refs.map(r => r.raw).join(' ')).toBe(parts.join(' '));
  return { check: matches[0], checks: result.checks as Check[], score: result.score, categories: result.categories };
}

async function checkDate(parts: string[], profileId = 'agr-diplomski') {
  return (await analyzeDate(parts, profileId)).check;
}

describe('DAN-1617: datum pristupa u stvarnoj analizi DOCX-a', () => {
  it.each([
    'Pristupljeno', 'Pristupljeno [DATUM]', 'Pristupljeno 31. veljače 2025.',
    'Accessed. Published on 5 May 2023.', 'Retrieved from https://example.org/2025-03-15',
  ])('datum objave ili brojke u URL-u ne nadopunjuju "%s"', async marker => {
    expect(await checkDate([`${entry} ${url} ${marker}`])).toMatchObject(warn);
  });

  it.each([
    [`${entry} ${url} (pristupljeno 29. veljače 2024.).`],
    [`${entry} ${url}`, 'Pristupljeno: 5. 10. 2026.'],
    [`${entry} Retrieved August 4, 2025, from ${url}`],
    [`${entry} [cited 2026 Jan 5]. Available from: ${url}`],
  ].map(parts => ({ parts })))('prihvaća označeni datum $parts', async ({ parts }) => {
    expect(await checkDate(parts)).toMatchObject(pass);
  });

  it('ne prenosi datum susjednog zapisa i ne traži datum za DOI', async () => {
    const found = await checkDate([
      `${entry} ${url} (Pristupljeno [DATUM]).`,
      'Marić, I. (2023). Članak. https://doi.org/10.1234/abc.',
      'Horvat, B. (2020). Izvješće. https://example.org/izvor (Accessed 2024-06-05).',
    ], 'fpzg-politologija-diplomski');
    expect(found).toMatchObject(warn);
    expect(found.issue?.detail).toMatch(/^odlomak \d+$/);
  });

  it('izuzeti DOI ne može pridonijeti 5/5 ni promijeniti ocjenu nakon pretvaranja u poveznicu', async () => {
    const raw = await analyzeDate([`${entry} doi:10.1234/abc.`], 'fpzg-politologija-diplomski');
    const linked = await analyzeDate([`${entry} https://doi.org/10.1234/abc.`], 'fpzg-politologija-diplomski');
    expect(linked.check).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0, scored: false, issue: null });
    expect(linked.check.detail).toContain('DOI');
    expect(linked.categories.citations).toEqual(raw.categories.citations);
    const others = linked.checks.filter(c => c.id !== 'reference.access-date' && c.scored);
    const earned = others.reduce((sum, c) => sum + c.earned, 0);
    const max = others.reduce((sum, c) => sum + c.max, 0);
    expect(linked.score).toBe(Math.round(100 * earned / max));
    expect(linked.score).toBe(raw.score);
  });

  it('čuva izostanak URL-a i profil bez obveze', async () => {
    expect(await checkDate([entry])).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0 });
    expect(await checkDate([`${entry} ${url}`], 'bak-diplomski')).toMatchObject({ status: 'informational', earned: 0, max: 0 });
    expect(await checkDate([`${entry} https://doi.org/10.1234/abc.`], 'bak-diplomski')).toMatchObject({ status: 'informational', max: 0 });
  });

  it.each(['geof-diplomski', 'geof-doktorski'])('priznaje završni datum u zagradi prema Naputku 2026. na %s', async id => {
    expect(await checkDate([`${entry} ${url} , (10. 7. 2026.).`], id)).toMatchObject(pass);
    expect(await checkDate([`${entry} ${url}, (31. 4. 2026.).`], id)).toMatchObject(warn);
  });

  it('ne prenosi pravilo GEOF-a drugom profilu', async () => {
    expect(await checkDate([`${entry} ${url} , (10. 7. 2026.).`], 'fpzg-politologija-diplomski')).toMatchObject(warn);
  });

  it('prepoznaje oznaku iza datuma iz primjera FSB-a samo kad se datum već traži', async () => {
    const record = [`${entry} www.example.org/x, 6. 10. 2003. (datum pristupa toj internet stranici)`];
    const withHarvard = (parts: string[]) => analyzeDate(parts, 'fsb-opci-akademski-rad', 'harvard');
    expect((await withHarvard(record)).check).toMatchObject(pass);
    expect((await withHarvard([record[0].replace('6. 10.', '32. 10.')])).check).toMatchObject(warn);
    expect(await checkDate(record, 'fsb-diplomski')).toMatchObject({ status: 'informational', max: 0 });
  });
});
