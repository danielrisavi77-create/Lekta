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

async function checkDate(parts: string[], profileId = 'agr-diplomski') {
  const c = allConformanceCases().find(x => x.profileId === profileId)!;
  const profile = buildComposedProfile(c);
  const settings = { profileId, workType: c.workType, citationStyle: profile.recommendedCitation,
    language: 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {} };
  const doc = buildDocxFile({ paragraphs: [
    heading('Uvod'), ...body(80), heading('Literatura'), ...parts.map(p => line(p)),
  ] });
  const result = await analyzeDocx(doc, profile, settings, () => {}, { skipFinalDelay: true });
  const matches = (result.checks as Check[]).filter(x => x.id === 'reference.access-date');
  expect(matches).toHaveLength(1);
  const refs = result.details.references as { raw: string; p: number }[];
  expect(refs.map(r => r.raw).join(' ')).toBe(parts.join(' '));
  return matches[0];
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

  it('čuva izuzeće za DOI, izostanak URL-a i profil bez obveze', async () => {
    expect(await checkDate([`${entry} https://doi.org/10.1234/abc.`])).toMatchObject(pass);
    expect(await checkDate([entry])).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0 });
    expect(await checkDate([`${entry} ${url}`], 'bak-diplomski')).toMatchObject({ status: 'informational', earned: 0, max: 0 });
  });
});
