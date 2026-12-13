// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { parseXml, ZipReader } from '../src/docx/parser';
import type { SectionMeasurement } from '../src/scoring/evaluate/measurements';
import { buildComposedProfile } from './helpers/conformance';
import { buildDocxFile } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

const cases = [
  [null, null], ['', null], ['  ', null], ['5', 5], ['001', 1],
  ['abc', null], ['1e0', null], ['1.5', null], ['9007199254740993', null],
] as const;

async function problems(analyze: typeof analyzeDocx) {
  const file = buildDocxFile({
    paragraphs: [
      ...cases.map(([start]) => ({
        text: '',
        raw: '<w:p><w:pPr><w:sectPr><w:pgNumType w:fmt="lowerRoman"' +
          (start === null ? '' : ' w:start="' + start + '"') + '/></w:sectPr></w:pPr></w:p>',
      })),
      { text: '1. Uvod', styleId: 'Heading1' },
      { text: 'Probni odlomak za provjeru numeriranja.' },
    ],
    pageNumberStart: 0,
    footer: { page: true },
  });
  // Dokaz da je graditelj stvarno upisao nulu i zadržao razliku između praznog i izostalog atributa.
  const xml = parseXml(await new ZipReader(await file.arrayBuffer()).text('word/document.xml'));
  const starts = Array.from(xml.getElementsByTagName('w:pgNumType'), (el) =>
    el.hasAttribute('w:start') ? el.getAttribute('w:start') : null);
  expect(starts).toEqual([...cases.map(([start]) => start), '0']);

  const profileId = 'vuka-strojarski-diplomski';
  const workType = 'graduate';
  const profile = buildComposedProfile({ id: profileId, profileId, workType });
  const result = await analyze(file, profile, {
    profileId, workType, citationStyle: profile.recommendedCitation || 'fpzg', language: 'hr',
    strictness: 'standard', methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  const sections: SectionMeasurement[] = result.details.measurements.sections;
  expect(sections).toHaveLength(starts.length);
  const expected = [...cases.map(([, start]) => start), 0];
  return sections.flatMap(({ pageNumbering }, index) =>
    pageNumbering?.start === expected[index] ? [] : [starts[index]]);
}

const relative = 'src/analysis/analyze-docx.ts';

describe('DAN-1619: početni broj po sekcijama DOCX-a', () => {
  it('čita nulu i ne zaključuje broj iz nepoznate vrijednosti', async () => {
    expect(await problems(analyzeDocx)).toEqual([]);
    expect(await withMutants([{ relative }], m => problems(m.analyzeDocx))).toEqual([]);
  });

  it('otkriva gubitak nule i pogrešno čitanje brojeva u starom parseru', async () => {
    const mutate = (src: string) => once(src, 'readPageStart(pn)', "Number(attr(pn,'w:start')||0)||null");
    expect(await withMutants([{ relative, mutate }], m => problems(m.analyzeDocx)))
      .toEqual(['1e0', '1.5', '9007199254740993', '0']);
  });
});
