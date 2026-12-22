// @vitest-environment node
/**
 * Granica naslovnice kroz cijeli popravak: vrsta prijeloma x Wordov trag x izvor centriranja x raspored
 * prednjih stranica. Kvar koji cuva: naslov rada je tiho presao ulijevo cim granica nije bila `w:br`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { ZipReader } from '../src/docx/parser';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests, defaultSelectedItems } from '../src/repair/default-selection';
import { verifiedOutcomeFrom } from '../src/repair/repair-outcome-verified';
import { coverIndicesOfXml } from '../src/repair/xml-patch';
import { coverParagraphIndices, titlePageParagraphs, type FrontParagraph } from '../src/shared/cover-section';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { buildDocx, type DocSpec } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

beforeAll(() => ensureRepairMapHeavy());

const PROFILE = 'pravo-integrirani-diplomski';
const BREAKS = ['br', 'section', 'before', 'before-style', 'none'] as const;
const LAYOUTS = ['naslovnica', 'korice', 'bez naslovnice', 'sazetak na prvoj'] as const;
type Break = typeof BREAKS[number];
type Layout = typeof LAYOUTS[number];
const JC = '<w:jc w:val="center"/>';
const TITLE = 'USTAVNO SUDOVANJE U NOVIJOJ PRAKSI';
const BODY = 'Ovaj odlomak rada opisuje razvoj ustavnog sudovanja i njegove posljedice za tumačenje temeljnih prava građana.';

function stylesFor(brk: Break, fromStyle: boolean): string {
  return '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>'
    + `<w:pPr>${brk === 'before-style' ? '<w:pageBreakBefore/>' : ''}${fromStyle ? JC : ''}</w:pPr><w:rPr><w:sz w:val="36"/></w:rPr></w:style></w:styles>`;
}

interface Para { text: string; heading?: boolean; center?: boolean; numbered?: boolean }

/** Slaze stranice u odlomke; `brk` odvaja svaku stranicu od prethodne. */
function build(pages: Para[][], brk: Break, trace: boolean, fromStyle: boolean): DocSpec {
  const paragraphs = pages.flatMap((page, n) => page.map((p, i) => {
    const starts = n > 0 && i === 0;
    const ends = n < pages.length - 1 && i === page.length - 1;
    const before = starts && brk === 'before' ? '<w:pageBreakBefore/>'
      : starts && brk === 'before-style' && !p.heading ? '<w:pageBreakBefore/>'
        : !starts && brk === 'before-style' && p.heading ? '<w:pageBreakBefore w:val="0"/>' : '';
    const pPr = `${p.heading ? '<w:pStyle w:val="Heading1"/>' : ''}${before}${p.numbered ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}`
      + `${p.center && !(p.heading && fromStyle) ? JC : ''}`
      + (ends && brk === 'section' ? '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/></w:sectPr>' : '');
    return {
      text: p.text,
      raw: `<w:p><w:pPr>${pPr}</w:pPr><w:r>${starts && trace ? '<w:lastRenderedPageBreak/>' : ''}<w:t>${p.text}</w:t></w:r>${ends && brk === 'br' ? '<w:r><w:br w:type="page"/></w:r>' : ''}</w:p>`,
    };
  }));
  return { stylesXml: stylesFor(brk, fromStyle), paragraphs };
}

const H = (text: string, numbered = false): Para => ({ text, heading: true, center: true, numbered });
const C = (text: string): Para => ({ text, center: true });
const text = (n: number): Para[] => Array.from({ length: n }, () => ({ text: BODY }));
const CHAPTER = [H('1. UVOD'), ...text(6)];

function pagesOf(layout: Layout): { pages: Para[][]; chapter: string } {
  const cover = [C('Sveučilište u Zagrebu, Pravni fakultet'), H(TITLE), C('Zagreb, 2026.')];
  if (layout === 'naslovnica') return { pages: [cover, CHAPTER], chapter: '1. UVOD' };
  if (layout === 'korice') return { pages: [cover, [H(TITLE), C('Mentor: prof. dr. sc. Ime Prezime'), C('Zagreb, 2026.')], CHAPTER], chapter: '1. UVOD' };
  if (layout === 'bez naslovnice') return { pages: [[H('TEORIJSKI OKVIR', true), ...text(30)], [H('ANALIZA PRAKSE', true), ...text(3)]], chapter: 'TEORIJSKI OKVIR' };
  return { pages: [[...cover, H('SAŽETAK'), ...text(1)], CHAPTER], chapter: '1. UVOD' };
}

const blocks = (xml: string) => xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*<\/w:p>/g) ?? [];
const visible = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
const part = async (bytes: Uint8Array, name: string) => String(await new ZipReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer).text(name));
const analyze = (bytes: Uint8Array): Promise<any> => analyzeFixture(new File([bytes as BlobPart], 'rad.docx'), { profileId: PROFILE });
const score = (r: any, id: string) => { const c = r.checks.find((x: any) => x.id === id); return [c.earned, c.max]; };
const coverOf = async (r: any, bytes: Uint8Array) => {
  const own = [...coverParagraphIndices(r.preview.paragraphs)];
  expect([...coverIndicesOfXml(await part(bytes, 'word/document.xml'), await part(bytes, 'word/styles.xml'))]).toEqual(own);
  return own;
};

const CASES = LAYOUTS.flatMap((layout) => BREAKS.flatMap((brk) => [false, true].flatMap((trace) => [false, true].map((fromStyle) => ({ layout, brk, trace, fromStyle })))));

describe('granica naslovnice kroz cijeli popravak', () => {
  it.each(CASES)('$layout, prijelom $brk, trag $trace, centriranje iz stila $fromStyle', async ({ layout, brk, trace, fromStyle }) => {
    const { pages, chapter } = pagesOf(layout);
    const bytes = buildDocx(build(pages, brk, trace, fromStyle));
    const before = await analyze(bytes);
    const items = buildAllRepairableItems({ result: before, profile: resolveProfile(PROFILE), entries: repairEntriesFor(PROFILE), titleTemplate: null });
    const requests = buildDefaultRepairRequests(items);
    const applied = await applyFixers(bytes, requests);
    expect(applied.integrityFailure ?? null).toBeNull();
    expect((await applyFixers(applied.docxBytes, requests)).changelog).toEqual([]);

    const xml = await part(applied.docxBytes, 'word/document.xml');
    expect(visible(xml)).toBe(visible(await part(bytes, 'word/document.xml')));
    const after = await analyze(applied.docxBytes);
    expect(verifiedOutcomeFrom({ before: before.checks, after: after.checks, selected: defaultSelectedItems(items), skippedRuleIds: [], integrity: 'passed' }))
      .toMatchObject({ regressedIds: [], recommendRepairedCopy: true });

    const titles = blocks(xml).filter((p) => p.includes(TITLE));
    expect(titles).toHaveLength(layout === 'bez naslovnice' ? 0 : layout === 'korice' ? 2 : 1);
    for (const p of titles) { expect(p).toContain(JC); expect(p).toContain('<w:sz w:val="36"/>'); }
    const fixed = blocks(xml).find((p) => p.includes(chapter))!;
    expect(fixed).not.toContain(JC);
    expect(fixed).not.toContain('<w:sz ');
    expect(score(before, 'structure.heading.align')).toEqual([1, 3]);
    expect(score(after, 'structure.heading.align')).toEqual([3, 3]);

    const cover = await coverOf(before, bytes);
    expect(cover).toHaveLength(layout === 'bez naslovnice' ? 0 : layout === 'korice' ? 6 : 3);
    expect(await coverOf(after, applied.docxBytes)).toEqual(cover);
    const scored = layout !== 'bez naslovnice' && (brk !== 'none' || trace);
    for (const r of [before, after]) expect(score(r, 'title.layout')).toEqual(scored ? [3, 3] : [0, 0]);
  });
});

describe('jedini naslov je na naslovnici', () => {
  it('oblikovanje, numeriranje i poravnanje nisu bodovani', async () => {
    const [cover] = pagesOf('naslovnica').pages;
    const r = await analyze(buildDocx(build([cover, text(6)], 'br', false, false)));
    for (const id of ['structure.heading.format', 'structure.heading.numbering', 'structure.heading.align']) expect(score(r, id)).toEqual([0, 0]);
  });
});

describe('automatska numeracija iz stila', () => {
  it('numerirani naslov je poglavlje, a naslov rada s ugasenom numeracijom nije', async () => {
    const spec = build([pagesOf('naslovnica').pages[0], [H('TEORIJSKI OKVIR'), { text: 'Kratko.' }, H('SAŽETAK')]], 'none', false, false);
    spec.stylesXml = spec.stylesXml!.replace('<w:pPr></w:pPr>', '<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>');
    spec.paragraphs[1].raw = spec.paragraphs[1].raw!.replace('<w:jc', '<w:numPr><w:numId w:val="0"/></w:numPr><w:jc');
    const bytes = buildDocx(spec);
    expect(await coverOf(await analyze(bytes), bytes)).toEqual([1, 2, 3]);
  });
});

const row = (index: number, rowText: string, extra: Partial<FrontParagraph> = {}): FrontParagraph => ({ index, text: rowText, headingLevel: null, ...extra });
const h = { headingLevel: 1 };
const COVER = [row(1, 'Fakultet'), row(2, 'NASLOV', h), row(3, 'Zagreb')];

describe('pocetak rada', () => {
  it.each<[string, FrontParagraph[], number[]]>([
    ['naslov koji pocinje s "Uvod" nije uvod', [row(1, 'Fakultet'), row(2, 'Uvođenje eura u Hrvatskoj', h), row(3, 'Uvod u pravo', h), row(4, '1. Uvod', h)], [1, 2, 3]],
    ['rimska oznaka i broj', [...COVER, row(4, 'II. RAZRADA', h)], [1, 2, 3]],
    ['godina na pocetku naslova nije broj poglavlja', [row(1, '1990. i poslije', {}), row(2, '25 GODINA USTAVA', h), row(3, 'Uvod', h)], [1, 2]],
    ['nenumerirano poglavlje iznad tekuceg teksta', [row(1, 'TEORIJSKI OKVIR', h), row(2, BODY), row(3, 'Sažetak', h)], []],
    ['naslov na zasebnoj stranici ne pripada tekstu ispod', [row(1, 'Fakultet'), row(2, 'NASLOV', h), row(3, BODY, { pageStart: true })], [1, 2]],
    ['centrirana recenica na naslovnici nije tekuci tekst', [row(1, BODY, { align: 'center' }), row(2, 'NASLOV', h), row(3, 'Sadržaj')], [1, 2]],
    ['zahvala ispred sazetka', [...COVER, row(4, 'ZAHVALA', { ...h, pageStart: true }), row(5, BODY), row(6, 'SAŽETAK', h)], [1, 2, 3, 4, 5]],
    ['bez prepoznatog pocetka vrijedi prva stranica', [...COVER, row(4, 'OKVIR', { ...h, pageStart: true }), row(5, 'Kratko.')], [1, 2, 3]],
    ['bez pocetka i bez prijeloma nema izuzeca', [...COVER, row(4, 'OKVIR', h)], []],
  ])('%s', (_name, paragraphs, expected) => {
    expect([...coverParagraphIndices(paragraphs)]).toEqual(expected);
    const page = titlePageParagraphs(paragraphs);
    if (page.confident) expect(expected).toEqual(expect.arrayContaining(page.map((p) => p.index)));
  });

  it.each<[string, string, string, FrontParagraph[]]>([
    ['pocetak stranice', 'if (p.pageStart && nonempty >= 2)', 'if (false)', [...COVER, row(4, 'OKVIR', { ...h, pageStart: true })]],
    ['kraj stranice', 'if (endsPage(p) && nonempty >= 2)', 'if (false)', [...COVER.slice(0, 2), row(3, 'Zagreb', { pageEnd: true }), row(4, 'OKVIR', h)]],
    ['automatska numeracija', 'p.numbered === true || ', '', [row(1, 'OKVIR', { ...h, numbered: true }), row(2, 'Kratko.'), row(3, 'Sažetak', h)]],
    ['tekuci tekst', 'if (!preliminary && isRunningText(p))', 'if (false)', [row(1, 'OKVIR', h), row(2, BODY), row(3, 'Sažetak', h)]],
    ['prednji dijelovi', '{ preliminary = true;', '{ preliminary = false;', [...COVER, row(4, 'ZAHVALA', h), row(5, BODY), row(6, 'SAŽETAK', h)]],
    ['sazetak i sadrzaj', 'BODY_SECTIONS.has(name) || ', '', [...COVER, row(4, 'Sadržaj'), row(5, 'OKVIR', h), row(6, '1. UVOD', h)]],
  ])('MUTANT: %s', async (_name, from, to, paragraphs) => {
    const mutated = await withMutants([{ relative: 'src/shared/cover-section.ts', mutate: (s) => once(s, from, to) }], (mod) => [...mod.coverParagraphIndices(paragraphs)]);
    expect(mutated).not.toEqual([...coverParagraphIndices(paragraphs)]);
  });
});

describe('granica u XML zapisu za svaku vrstu prijeloma', () => {
  const xmlOf = (brk: Break, trace: boolean) => {
    const spec = build([pagesOf('naslovnica').pages[0], [H('OKVIR'), { text: 'Kratko.' }]], brk, trace, false);
    return [`<w:body>${spec.paragraphs.map((p) => p.raw).join('')}<w:sectPr/></w:body>`, spec.stylesXml!] as const;
  };
  it.each<[string, Break, boolean, string, string]>([
    ['w:br', 'br', false, '<w:br\\b[^>]*w:type="page"|<w:lastRenderedPageBreak\\b/g', '<w:lastRenderedPageBreak\\b/g'],
    ['Wordov trag', 'none', true, '|<w:lastRenderedPageBreak\\b/g', '/g'],
    ['odjeljak', 'section', false, '(section >= 0 && !sections[section + 1]?.samePage)', 'false'],
    ['pageBreakBefore izravno', 'before', false, 'breakBefore ? !isOff(breakBefore) : ', ''],
    ['pageBreakBefore iz stila', 'before-style', false, 'flags.pageBreakBefore === true', 'false'],
  ])('%s, s mutantom', async (_name, brk, trace, from, to) => {
    const [xml, styles] = xmlOf(brk, trace);
    expect([...coverIndicesOfXml(xml, styles)]).toEqual([1, 2, 3]);
    const mutated = await withMutants([{ relative: 'src/repair/xml-patch.ts', mutate: (s) => once(s, from, to) }], (mod) => [...mod.coverIndicesOfXml(xml, styles)]);
    expect(mutated).not.toEqual([1, 2, 3]);
  });

  it('vrstu prijeloma odredjuje sljedeci odjeljak: continuous ne zavrsava stranicu', () => {
    const [xml, styles] = xmlOf('section', false);
    expect([...coverIndicesOfXml(xml.replace('<w:sectPr/></w:body>', '<w:sectPr><w:type w:val="continuous"/></w:sectPr></w:body>'), styles)]).toEqual([]);
  });
});
