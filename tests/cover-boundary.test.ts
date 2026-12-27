// @vitest-environment node
/**
 * Granica naslovnice kroz cijeli popravak: vrsta prijeloma x Wordov trag x izvor centriranja x raspored
 * prednjih stranica. Kvar koji cuva: naslov rada je tiho presao ulijevo cim granica nije bila `w:br`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { auditHeadingRules } from '../src/audits/structure';
import { ZipReader } from '../src/docx/parser';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests, defaultSelectedItems } from '../src/repair/default-selection';
import { verifiedOutcomeFrom } from '../src/repair/repair-outcome-verified';
import { coverIndicesOfXml } from '../src/repair/xml-patch';
import { coverParagraphIndices, titlePageParagraphs, uncertainHeadingIndices, type FrontParagraph } from '../src/shared/cover-section';
import { buildFindingViewModels } from '../src/ui/finding-view-model';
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

interface Para { text: string; heading?: boolean; center?: boolean; numbered?: boolean; level2?: boolean }

/** Slaze stranice u odlomke; `brk` odvaja svaku stranicu od prethodne. */
function build(pages: Para[][], brk: Break, trace: boolean, fromStyle: boolean): DocSpec {
  const paragraphs = pages.flatMap((page, n) => page.map((p, i) => {
    const starts = n > 0 && i === 0;
    const ends = n < pages.length - 1 && i === page.length - 1;
    const before = starts && brk === 'before' ? '<w:pageBreakBefore/>'
      : starts && brk === 'before-style' && !p.heading ? '<w:pageBreakBefore/>'
        : !starts && brk === 'before-style' && p.heading ? '<w:pageBreakBefore w:val="0"/>' : '';
    const pPr = `${p.heading ? `<w:pStyle w:val="Heading${p.level2 ? 2 : 1}"/>` : ''}${before}${p.numbered ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}`
      + `${p.center && !(p.heading && fromStyle) ? JC : ''}`
      + (ends && brk === 'section' ? '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/></w:sectPr>' : '');
    return {
      text: p.text,
      raw: `<w:p><w:pPr>${pPr}</w:pPr><w:r>${starts && trace ? '<w:lastRenderedPageBreak/>' : ''}<w:t>${p.text}</w:t></w:r>${ends && brk === 'br' ? '<w:r><w:br w:type="page"/></w:r>' : ''}</w:p>`,
    };
  }));
  const level2 = pages.flat().some((p) => p.level2) ? '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/></w:style>' : '';
  return { stylesXml: stylesFor(brk, fromStyle).replace('</w:styles>', `${level2}</w:styles>`), paragraphs };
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

describe('naslovnica, poglavlje ili nesigurno', () => {
  const CLAUSE = 'Diplomski rad predložen Geološkom odsjeku Prirodoslovno-matematičkog fakulteta Sveučilišta u Zagrebu radi stjecanja akademskog stupnja sveučilišni magistar geologije.';
  const [F, T, Z] = pagesOf('naslovnica').pages[0];
  const short = { text: 'Pojam prava je širok.' };
  const LED = { text: 'Rad je izrađen pod vodstvom prof. dr. sc. Ive Uzorak.' };
  const EN = H(`${TITLE} (EN)`);
  const THESIS = { text: 'Thesis submitted to the department in partial fulfilment of the degree.' };
  // Zastavica `fixed`: naslov koji popravak mora poravnati lijevo. `doubt`: naslov rada je nesiguran, dakle rucna provjera.
  const cases: Array<[string, Para[][], Break, string, boolean]> = [
    ['recenica ispod naslova rada', [[F, T, { text: CLAUSE }, Z], CHAPTER], 'br', '1. UVOD', false],
    ['recenica iznad naslova rada', [[F, { text: CLAUSE }, T, Z], CHAPTER], 'br', '1. UVOD', false],
    ['poglavlje s kratkim prvim odlomkom', [[F, T, Z], [H('TEORIJSKI OKVIR'), short, ...text(6)]], 'br', 'TEORIJSKI OKVIR', false],
    ['poglavlje s uvodom u popis', [[F, T, Z], [H('TEORIJSKI OKVIR'), { text: 'Obrađuju se sljedeća važna pitanja:' }, { text: 'pojam ustava' }, ...text(6)]], 'section', 'TEORIJSKI OKVIR', false],
    ['poglavlje pa podnaslov 1.1', [[F, T, Z], [H('TEORIJSKI OKVIR'), H('1.1. Pojam'), ...text(6)]], 'br', 'TEORIJSKI OKVIR', false],
    ['kratko poglavlje bez prijeloma', [[F, T, Z], [H('TEORIJSKI OKVIR'), short, ...text(6)]], 'none', 'TEORIJSKI OKVIR', false],
    ['izjava pa druga naslovnica', [[F, T, Z], [{ text: 'Izjavljujem pod punom moralnom odgovornošću da sam ovaj rad izradio samostalno.' }, { text: 'Potpis' }], [F, T, Z], CHAPTER], 'br', '1. UVOD', false],
    ['sadrzaj ispred naslovnice', [[H('Sadržaj'), { text: '1. Uvod 3' }, F, T, Z], CHAPTER], 'br', '1. UVOD', true],
    ...['Zagreb', 'rujan 2026.', 'Akademska godina 2025./2026.'].map((last): [string, Para[][], Break, string, boolean] => (
      [`recenica iznad naslova, zadnji redak "${last}"`, [[F, { text: CLAUSE }, T, C(last)], CHAPTER], 'br', '1. UVOD', true])),
    ['cetiri kratke recenice iznad naslova', [[F, ...['Katedri za ustavno pravo', 'mentorici u rujnu', 'odboru za ocjenu', 'knjižnici na čuvanje'].map((x) => ({ text: `Rad je predan ${x}.` })), T, Z], CHAPTER], 'section', '1. UVOD', true],
    ['engleska naslovna stranica bez ustanove i godine', [[F, T, Z], [H(`${TITLE} (EN)`), C('Ana Primjer')], [H('TEORIJSKI OKVIR'), ...text(6)]], 'br', 'TEORIJSKI OKVIR', true],
    ...([['w:numPr', true, TITLE], ['rucni broj', false, `1. ${TITLE}`]] as const).flatMap(([kind, numbered, name]): Array<[string, Para[][], Break, string, boolean]> => [
      [`${kind}, naslovnica bez godine`, [[F, H(name, numbered), C('Zagreb')], CHAPTER], 'br', '1. UVOD', true],
      [`${kind}, recenica ispod naslova, bez godine`, [[F, H(name, numbered), { text: CLAUSE }, C('Zagreb')], CHAPTER], 'section', '1. UVOD', true],
      [`${kind}, opsirna naslovnica bez godine`, [[F, H(name, numbered), ...text(5), C('Zagreb')], CHAPTER], 'br', '1. UVOD', true],
      [`${kind}, naslov u prvom retku`, [[H(name, numbered), C('Ana Primjer')], [H('TEORIJSKI OKVIR'), ...text(6)]], 'before', 'TEORIJSKI OKVIR', true],
      [`${kind}, bez prijeloma i bez godine`, [[F, H(name, numbered), C('Zagreb')], [H('TEORIJSKI OKVIR'), ...text(6)]], 'none', 'TEORIJSKI OKVIR', true],
    ]),
    ...([['w:numPr', true, TITLE], ['rucni broj', false, `1. ${TITLE}`]] as const).flatMap(([kind, numbered, name]) => {
      const sub: Para = { ...H('Studija slučaja'), level2: true };
      return ['Zagreb', 'Zagreb, 2026.'].flatMap((last): Array<[string, Para[][], Break, string, boolean]> => [
        [`${kind}, korice i unutarnja stranica, "${last}"`, [[F, H(name, numbered), C(last)], [F, H(name, numbered), C('Mentor: Iva Uzorak'), C(last)], CHAPTER], 'br', '1. UVOD', true],
        [`${kind}, korice s obicnim naslovom, "${last}"`, [[F, C(name), C(last)], [F, H(name, numbered), C(last)], CHAPTER], 'section', '1. UVOD', true],
        [`${kind}, engleska stranica s autorom i mjestom, "${last}"`, [[F, H(name, numbered), C(last)], [H(`${name} (EN)`, numbered), C('Ana Primjer'), C('Zagreb')], CHAPTER], 'br', '1. UVOD', true],
        [`${kind}, engleska stranica s izjavom o predaji, "${last}"`, [[F, T, C(last)], [H(`${name} (EN)`, numbered), THESIS, C('Ana Primjer'), C('Zagreb')], CHAPTER], 'before', '1. UVOD', true],
        [`${kind}, podnaslov druge razine, "${last}"`, [[F, H(name, numbered), sub, C(last)], CHAPTER], 'br', '1. UVOD', true],
        [`${kind}, podnaslov druge razine na obje stranice, "${last}"`, [[F, H(name, numbered), sub, C(last)], [F, H(name, numbered), sub, C(last)], CHAPTER], 'br', '1. UVOD', true],
      ]);
    }),
    ['bez prijeloma: numerirani naslov s podnaslovom, ponovljen', [[F, H(`1. ${TITLE}`), { ...H('Studija slučaja'), level2: true }, Z, F, H(`1. ${TITLE}`), Z, H('TEORIJSKI OKVIR'), ...text(6)]], 'none', 'TEORIJSKI OKVIR', true],
    ['bez prijeloma: engleski numerirani naslov', [[F, H(`1. ${TITLE}`), Z, H(`1. ${TITLE} (EN)`), C('Ana Primjer'), C('Zagreb'), H('TEORIJSKI OKVIR'), ...text(6)]], 'none', 'TEORIJSKI OKVIR', true],
    ['podnaslov druge razine, zadnji redak je mjesec i godina', [[F, H(`1. ${TITLE}`), { ...H('Studija slučaja'), level2: true }, C('rujan 2026.')], CHAPTER], 'br', '1. UVOD', true],
    ['redni broj bez tocke, bez naslovnice', [[H('1 OKVIR'), short], [H('2 RAZRADA'), ...text(6)]], 'br', '1 OKVIR', false],
    ['dva automatski numerirana poglavlja bez naslovnice', [[H('OKVIR', true), short], [H('RAZRADA', true), ...text(6)]], 'br', 'OKVIR', false],
    ['poglavlje iza naslovnice istog naziva kao naslov rada', [[F, T, Z], [H(`1. ${TITLE.slice(0, 9)}`), ...text(6)]], 'br', `1. ${TITLE.slice(0, 9)}`, false],
    ['sazetak u prvom retku naslovnice', [[H('Sažetak'), short, H(TITLE), ...text(1), C('Ana Primjer')], CHAPTER], 'br', '1. UVOD', true],
    ['sazetak u prvom retku, bez prijeloma', [[H('Sažetak'), short, H(TITLE), C('Ana Primjer')], [H('TEORIJSKI OKVIR'), ...text(6)]], 'none', 'TEORIJSKI OKVIR', true],
    ['sazetak i abstract na stranicama ispred naslovnice', [[H('Sažetak'), ...text(1)], [H('Abstract'), ...text(1)], [F, T, Z], CHAPTER], 'br', '1. UVOD', false],
    ['kratko prvo poglavlje na svojoj stranici', [[H('1. OKVIR'), short], [H('2. RAZRADA'), ...text(6)]], 'br', '1. OKVIR', false],
    ['kratko prvo poglavlje iza naslovnice bez prijeloma', [[F, C(TITLE), C('Zagreb'), H('1. OKVIR'), short, H('2. RAZRADA'), ...text(6)]], 'none', '1. OKVIR', false],
    ['poglavlje s podnaslovom na prvoj stranici', [[F, C(TITLE), C('Zagreb'), H('1. OKVIR'), H('1.1. Pojam'), ...text(3)], [H('2. RAZRADA'), ...text(6)]], 'br', '1. OKVIR', false],
    ['poglavlje s tekstom na prvoj stranici', [[F, C(TITLE), C('Zagreb'), H('OKVIR RADA', true), ...text(4)], [H('RAZRADA', true), ...text(6)]], 'br', 'OKVIR RADA', false],
    ...['Zagreb', 'rujan 2026.', 'Ana Primjer'].map((last): [string, Para[][], Break, string, boolean] => (
      [`recenica iznad i ispod naslova, zadnji redak "${last}"`, [[F, { text: CLAUSE }, T, LED, C(last)], CHAPTER], 'br', '1. UVOD', true])),
    ['tri recenice iznad i jedna ispod naslova', [[F, ...['Katedri za ustavno pravo', 'mentorici u rujnu', 'odboru za ocjenu'].map((x) => ({ text: `Rad je predan ${x}.` })), T, LED, C('Zagreb 2026')], CHAPTER], 'section', '1. UVOD', true],
    ...['Zagreb, 2026.', 'Zagreb, rujan 2026.', 'Zagreb', 'Mentor: prof. dr. sc. Iva Uzorak'].map((last): [string, Para[][], Break, string, boolean] => (
      [`opsirna naslovnica s cetiri recenice ispod naslova, zadnji redak "${last}"`, [[F, { text: CLAUSE }, T, LED, ...text(3), C(last)], CHAPTER], 'br', '1. UVOD', true])),
    ...['____________________', '(vlastoručni potpis studentice)'].map((last): [string, Para[][], Break, string, boolean] => (
      [`opsirna naslovnica s potpisom ispod mjesta i godine: "${last}"`, [[F, { text: CLAUSE }, T, LED, ...text(3), C('Zagreb, 2026.'), { text: last }], CHAPTER], 'br', '1. UVOD', true])),
    ['engleska stranica s ustanovom i cetiri recenice', [[F, T, Z], [C('University of Zagreb'), EN, THESIS, ...text(3), C('Zagreb')], CHAPTER], 'br', '1. UVOD', true],
    ['naslov i podnaslov kao naslovi medju recenicama', [[F, { text: CLAUSE }, T, H(`${TITLE}: podnaslov`), LED, C('Zagreb')], [H('TEORIJSKI OKVIR'), ...text(6)]], 'before', 'TEORIJSKI OKVIR', true],
    ['recenica iznad i ispod naslova bez retka ustanove', [[{ text: CLAUSE }, T, LED, C('Zagreb')], CHAPTER], 'br', '1. UVOD', true],
    ['engleska stranica s ustanovom i recenicom', [[F, T, Z], [C('University of Zagreb'), EN, THESIS, C('Zagreb')], CHAPTER], 'br', '1. UVOD', true],
    ['engleska stranica s recenicom, bez ustanove', [[F, T, Z], [EN, THESIS, C('Ana Primjer')], [H('TEORIJSKI OKVIR'), ...text(6)]], 'section', 'TEORIJSKI OKVIR', true],
    ['engleska stranica s nepoznatom recenicom i autorom s naslovnice', [[F, T, C('Ana Primjer'), Z], [EN, { text: 'This work was written under the guidance of Iva Uzorak.' }, C('Ana Primjer')], CHAPTER], 'br', '1. UVOD', true],
    ['kratko poglavlje spominje mentora i fakultet', [[F, T, Z], [H('TEORIJSKI OKVIR'), { text: 'Mentor i Pravni fakultet Sveučilišta u Zagrebu određuju okvir rada.' }], [H('REZULTATI'), ...text(6)]], 'br', 'TEORIJSKI OKVIR', false],
    ['poglavlje s retkom ustanove i mentora na svojoj stranici', [[F, T, Z], [H('TEORIJSKI OKVIR'), ...text(2), { text: 'Pravni fakultet' }, { text: 'Mentor: uloga i odgovornost' }, ...text(3)], [H('REZULTATI'), ...text(6)]], 'br', 'TEORIJSKI OKVIR', false],
    ['poglavlje iza naslovnice na istoj omedjenoj stranici', [[F, T, C('Zagreb'), { text: CLAUSE }, H('TEORIJSKI OKVIR'), ...text(6)], [H('REZULTATI'), ...text(6)]], 'br', 'TEORIJSKI OKVIR', true],
    ['numerirani naslov, engleski naslov i recenica na istoj stranici', [[F, H(`1. ${TITLE}`), EN, THESIS, C('Ana Primjer')], CHAPTER], 'br', '1. UVOD', true],
    ['naslov bez naslovnice', [[H(TITLE), short, ...text(2), H('ANALIZA PRAKSE'), ...text(6)]], 'none', 'ANALIZA PRAKSE', true],
  ];
  it.each(cases)('%s', async (_name, pages, brk, chapter, doubt) => {
    const bytes = buildDocx(build(pages, brk, false, false));
    const before = await analyze(bytes);
    const items = buildAllRepairableItems({ result: before, profile: resolveProfile(PROFILE), entries: repairEntriesFor(PROFILE), titleTemplate: null });
    const requests = buildDefaultRepairRequests(items);
    const applied = await applyFixers(bytes, requests);
    expect((await applyFixers(applied.docxBytes, requests)).changelog).toEqual([]);
    const xml = await part(applied.docxBytes, 'word/document.xml');
    const after = await analyze(applied.docxBytes);
    expect(verifiedOutcomeFrom({ before: before.checks, after: after.checks, selected: defaultSelectedItems(items), skippedRuleIds: [], integrity: 'passed' }).regressedIds).toEqual([]);
    for (const p of blocks(xml).filter((x) => x.includes(TITLE))) expect(p).toContain(JC);
    expect(blocks(xml).find((p) => p.includes(chapter))).not.toContain(JC);
    expect(score(after, 'structure.heading.align')).toEqual([3, 3]);
    await coverOf(before, bytes);
    for (const r of [before, after]) {
      const card = buildFindingViewModels(r).find((f) => f.checkId === 'structure.heading.uncertain');
      expect(card && [card.fixability, card.autoRepairable, card.explanation.includes(TITLE)]).toEqual(doubt ? ['manual', false, true] : undefined);
    }
  });
});

it('stranica s cetiri recenice nije naslovnica ciji se raspored boduje', () => {
  const page = (sentences: number) => [row(1, 'Sveučilište Sjever'), row(2, 'UPUTE', { headingLevel: 1 }),
    ...Array.from({ length: sentences }, (_, i) => row(3 + i, BODY, { pageEnd: i === sentences - 1 })), row(20, '1. UVOD', { headingLevel: 1 })];
  expect([3, 4].map((n) => titlePageParagraphs(page(n)).confident)).toEqual([true, false]);
});

describe('kartica za nesiguran naslov', () => {
  const heading = (text: string, run: Record<string, unknown> = {}, pProps: Record<string, unknown> = {}) => ({ index: 2, text, headingLevel: 1, pProps, runs: [{ text, size: 12, ...run }] });
  const card = (audit: typeof auditHeadingRules, rules: object, h: object) => {
    const checks = audit([h, { ...heading('1. UVOD', { bold: true, italic: true }), index: 9 }], rules, new Set([2]), new Set([2]));
    expect(checks.filter((c: any) => c.max > 0 && c.earned < c.max)).toEqual([]);
    return checks.some((c: any) => c.title === 'Naslov nesigurnog položaja');
  };
  const RULES: Array<[string, object, object, object]> = [
    ['velika slova', { levels: { 1: { uppercase: true } } }, heading('Ustav'), heading('USTAV')],
    ['podebljano', { levels: { 1: { bold: true } } }, heading('Ustav'), heading('Ustav', { bold: true })],
    ['kurziv', { levels: { 1: { italic: true } } }, heading('Ustav'), heading('Ustav', { italic: true })],
    ['velicina', { size: 12 }, heading('Ustav', { size: 18 }), heading('Ustav')],
    ['broj', { numberRequired: true }, heading('Ustav'), heading('Ustav', {}, { num: { id: '1' } })],
    ['zavrsna tocka', { trailingDot: true }, heading('1 Ustav'), heading('1. Ustav')],
    ['poravnanje', { align: 'left' }, heading('Ustav', {}, { align: 'center' }), heading('Ustav')],
    ['poravnanje koje profil ne propisuje', { size: 12 }, heading('Ustav', { size: 18 }), heading('Ustav', {}, { align: 'center' })],
  ];
  it.each(RULES)('%s: izlazi samo kad naslov odstupa', (_name, rules, wrong, right) => {
    expect([card(auditHeadingRules, rules, wrong), card(auditHeadingRules, rules, right)]).toEqual([true, false]);
  });
  it.each([['isticanje', '(meta.total > 0 && !formatOk) || ', '', 0], ['numeriranje', '|| !numberOk ||', '||', 4]] as const)('MUTANT: %s', async (_name, from, to, row) => {
    const [, rules, wrong] = RULES[row];
    expect(await withMutants([{ relative: 'src/audits/structure.ts', mutate: (s) => once(s, from, to) }], (mod) => card(mod.auditHeadingRules, rules, wrong))).toBe(false);
  });
});

describe('istovjetnost granice u analizi i popravku', () => {
  it('za svaki .docx u repozitoriju', async () => {
    const files = execFileSync('git', ['ls-files', '*.docx'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    // Domaci dokumenti fakulteta su od 2026-12-27 u repou kao tekst; ostaje 91 .docx, usporedi se 90.
    expect(files.length).toBeGreaterThan(80);
    const different: string[] = [];
    let compared = 0;
    for (const file of files) {
      const bytes = new Uint8Array(readFileSync(file));
      const result = await analyze(bytes).catch(() => null);
      if (!result || result.preview.truncated) continue; // namjerno pokvaren paket ili skracen pregled
      compared++;
      const xml = [...coverIndicesOfXml(await part(bytes, 'word/document.xml'), await part(bytes, 'word/styles.xml'))];
      if (JSON.stringify(xml) !== JSON.stringify([...coverParagraphIndices(result.preview.paragraphs)])) different.push(file);
    }
    expect(different).toEqual([]);
    expect(compared).toBeGreaterThan(80);
  }, 300000);

  it('w:numPr bez w:numId nije numeracija, a razina se ne nasljeduje kroz w:basedOn', async () => {
    const spec = build([[C('Fakultet'), H(TITLE), C('Zagreb')], [{ text: 'OKVIR' }, { text: 'Kratko.' }]], 'br', false, false);
    spec.paragraphs[1].raw = spec.paragraphs[1].raw!.replace('<w:jc', '<w:numPr><w:ilvl w:val="0"/></w:numPr><w:jc');
    spec.paragraphs[3].raw = spec.paragraphs[3].raw!.replace('<w:pPr>', '<w:pPr><w:pStyle w:val="Potomak"/>');
    spec.stylesXml = spec.stylesXml!.replace('</w:styles>', '<w:style w:type="paragraph" w:styleId="Predak"><w:name w:val="Predak"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>'
      + '<w:style w:type="paragraph" w:styleId="Potomak"><w:name w:val="Potomak"/><w:basedOn w:val="Predak"/></w:style></w:styles>');
    const bytes = buildDocx(spec);
    expect(await coverOf(await analyze(bytes), bytes)).toEqual([1, 2, 3]);
  });
});

const row = (index: number, rowText: string, extra: Partial<FrontParagraph> = {}): FrontParagraph => ({ index, text: rowText, headingLevel: null, ...extra });
const h = { headingLevel: 1 };
const NUMBERED = [row(1, 'Fakultet'), row(2, '1. SVJETSKI RAT', { headingLevel: 1 }), row(3, 'Zagreb', { pageEnd: true }), row(4, '1. UVOD', { headingLevel: 1 })];
const LONG = Array(10).fill(BODY).join(' ');
const BETWEEN = [row(1, 'Fakultet'), row(2, BODY), row(3, 'NASLOV', { headingLevel: 1 }), row(4, BODY, { pageEnd: true }), row(5, '1. UVOD', { headingLevel: 1 })];
const COVER = [row(1, 'Fakultet'), row(2, 'NASLOV', h), row(3, 'Zagreb')];

describe('pocetak rada', () => {
  it.each<[string, FrontParagraph[], number[]]>([
    ['naslov koji pocinje s "Uvod" nije uvod', [row(1, 'Fakultet'), row(2, 'Uvođenje eura u Hrvatskoj', h), row(3, 'Uvod u pravo', h), row(4, '1. Uvod', h)], [1, 2, 3]],
    ['rimska oznaka i broj', [...COVER, row(4, 'II. RAZRADA', h)], [1, 2, 3]],
    ['godina na pocetku naslova nije broj poglavlja', [row(1, '1990. i poslije', {}), row(2, '25 GODINA USTAVA', h), row(3, 'Uvod', h)], [1, 2]],
    ['naslov iznad teksta na pocetku rada bez naslovnice je nesiguran', [row(1, 'TEORIJSKI OKVIR', h), row(2, BODY), row(3, 'REZULTATI', h)], [1, 2]],
    ['naslov na zasebnoj stranici ne pripada tekstu ispod', [row(1, 'Fakultet'), row(2, 'NASLOV', h), row(3, BODY, { pageStart: true })], [1, 2]],
    ['centrirana recenica na naslovnici nije tekuci tekst', [row(1, BODY, { align: 'center' }), row(2, 'NASLOV', h), row(3, 'Sadržaj')], [1, 2]],
    ['zahvala ispred sazetka', [...COVER, row(4, 'ZAHVALA', { ...h, pageStart: true }), row(5, BODY), row(6, 'SAŽETAK', h)], [1, 2, 3, 4, 5]],
    ['bez prepoznatog pocetka vrijedi prva stranica', [...COVER, row(4, 'OKVIR', { ...h, pageStart: true }), row(5, 'Kratko.')], [1, 2, 3]],
    ['bez pocetka i bez prijeloma naslovi su nesigurni', [...COVER, row(4, 'OKVIR', h)], [2, 4]],
    ['naslov iza mjesta i godine je poglavlje i bez prijeloma', [...COVER.slice(0, 2), row(3, 'Zagreb, 2026.'), row(4, 'OKVIR', h), row(5, 'Kratko.')], [1, 2, 3]],
    ['unutarnja naslovna stranica bez mjesta: isti naslov', [...COVER, row(4, 'NASLOV', { ...h, pageStart: true }), row(5, 'Ime Prezime', { pageEnd: true }), row(6, 'OKVIR', h)], [1, 2, 3, 4, 5]],
  ])('%s', (_name, paragraphs, expected) => {
    expect([...coverParagraphIndices(paragraphs)]).toEqual(expected);
    const page = titlePageParagraphs(paragraphs);
    expect(expected).toEqual(expect.arrayContaining([...uncertainHeadingIndices(paragraphs)]));
    if (page.confident) expect(expected).toEqual(expect.arrayContaining(page.map((p) => p.index)));
  });

  it.each<[string, string, string, FrontParagraph[]]>([
    ['pocetak stranice', 'if (p.pageStart && nonempty >= 2)', 'if (false)', [...COVER, row(4, 'OKVIR', { ...h, pageStart: true })]],
    ['kraj stranice', 'if (endsPage(p) && nonempty >= 2)', 'if (false)', [...COVER.slice(0, 2), row(3, 'Zagreb', { pageEnd: true }), row(4, 'OKVIR', h)]],
    ['automatska numeracija', 'p.numbered === true || ', '', [row(1, 'OKVIR', { ...h, numbered: true }), row(2, 'Kratko.'), row(3, 'Sažetak', h)]],
    ['tekst iza naslova', 'prose < 0 ? -1 : firstChapter(prose, to, true, body)', '-1', [row(1, 'OKVIR', h), row(2, BODY), row(3, 'REZULTATI', h)]],
    ['prednji dijelovi', '&& !PRELIMINARY.test(sectionName(p.text))', '', [...COVER, row(4, 'ZAHVALA', { ...h, pageStart: true }), row(5, BODY), row(6, 'SAŽETAK', h)]],
    ['sazetak i sadrzaj', 'FRONT_SECTIONS.has(name) || ', '', [...COVER, row(4, 'Sadržaj'), row(5, 'OKVIR', h), row(6, '1. UVOD', h)]],
    ['recenica medju elementima naslovnice', 'if (last < 0) start', 'if (page.some(isProse)) start', [row(1, 'Fakultet'), row(2, BODY), row(3, 'NASLOV', h), row(4, 'Zagreb, 2026.'), row(5, LONG, { pageEnd: true }), row(6, '1. UVOD', h)]],
    ['prvi naslov iza naslovnice', 'if (heading >= 0) return', 'if (false) return', [...COVER, row(4, 'OKVIR', { ...h, pageStart: true }), row(5, 'Kratko.'), row(6, '1.1. Pojam', h)]],
    ['naslov bez teksta do kraja stranice', 'if (p.pageStart || endsPage(paragraphs[i - 1])) return false;', '', [...COVER, row(4, 'TITLE', { ...h, pageStart: true }), row(5, 'Ana Primjer', { pageEnd: true }), row(6, 'OKVIR', h), row(7, BODY)]],
    ['druga naslovnica', 'const cover = bounded &&', 'const cover = false &&', [...COVER, row(4, 'NASLOV', { ...h, pageStart: true }), row(5, 'Zagreb, 2026.'), row(6, LONG, { pageEnd: true }), row(7, 'OKVIR', h)]],
    ['tekst duzi od naslovnice', 'if (!body || prose', 'if (true || prose', BETWEEN],
    ['redak naslovnice na dnu stranice', 'if (body && closedByCoverLine(heading)) return false;', '', [...BETWEEN.slice(0, 3), row(4, LONG), row(5, 'Zagreb', { pageEnd: true }), row(6, '1. UVOD', h)]],
    ['recenica ispod retka naslovnice', '|| isProse(p)) closed = false', ') closed = false', [...BETWEEN.slice(0, 3), row(4, 'Zagreb'), row(5, LONG, { pageEnd: true }), row(6, '1. UVOD', h)]],
    ['broj recenica poglavlja', 'prose >= MAX_COVER_PROSE || words', 'words', [...BETWEEN.slice(0, 3), ...[4, 5, 6, 7].map((i) => row(i, 'Ovo je jedna kratka recenica.', { pageEnd: i === 7 })), row(8, '1. UVOD', h)]],
    ['duljina recenica poglavlja', ' || words > MAX_COVER_WORDS', '', [...BETWEEN.slice(0, 3), row(4, LONG, { pageEnd: true }), row(5, '1. UVOD', h)]],
    ['redak ustanove na sljedecoj stranici', 'bounded && (evidence.last >= 0 || ', 'bounded && (', [...COVER, row(4, 'TITLE', { ...h, pageStart: true }), row(5, 'University of Zagreb'), row(6, BODY, { pageEnd: true }), row(7, 'OKVIR', h)]],
    ['izjava o predaji na engleskom', 'isSubmission(p.text) || ', '', [...COVER, row(4, 'TITLE', { ...h, pageStart: true }), row(5, 'Thesis submitted to the department for the degree.', { pageEnd: true }), row(6, 'OKVIR', h)]],
    ['autor s prve stranice', 'coverLines.has(normalize(p.text))', 'false', [...COVER.slice(0, 2), row(3, 'Ana Primjer', { pageEnd: true }), row(4, 'TITLE', h), row(5, BODY), row(6, 'Ana Primjer', { pageEnd: true }), row(7, 'OKVIR', h)]],
    ['sadrzaj ispred naslovnice', 'ambiguous = after.last >= 0;', 'ambiguous = false;', [row(1, 'Pravni fakultet'), row(2, 'Sadržaj', h), row(3, 'NASLOV', h), row(4, 'Zagreb, 2026.', { pageEnd: true }), row(5, '1. UVOD', h)]],
    ['naslov rada nalik poglavlju', 'ambiguous = front.confident && after.placeYear >= 0', 'ambiguous = false', [row(1, 'Fakultet'), row(2, 'RATOVI', h), row(3, '1. SVJETSKI RAT', h), row(4, 'Zagreb, 2026.', { pageEnd: true }), row(5, '1. UVOD', h)]],
    ['numerirani naslov rada bez godine', 'ambiguous = isLoneTitle(', 'ambiguous = false && isLoneTitle(', NUMBERED],
    ['poglavlje iza naslova rada u polju', "if (!ambiguous && !titled && !INTRO", 'if (!ambiguous && !INTRO', [...COVER, row(4, '1. OKVIR', { ...h, pageEnd: true }), row(5, 'OKVIR', h)]],
    ['opsirna naslovnica numeriranog naslova', 'pageEnd >= 0 && before.last >= 0 && closedByCoverLine(mark)', 'false', [...NUMBERED.slice(0, 2), row(3, LONG), row(4, 'Zagreb', { pageEnd: true }), row(5, '1. UVOD', h)]],
    ['ponovljena stranica s numeriranim naslovom', 'if (!foreign && !(repeated && (closed || short))) break;', 'if (!foreign) break;', [...NUMBERED.slice(0, 3), row(4, 'Sveučilište'), row(5, '1. SVJETSKI RAT', h), row(6, 'autorica rada', { pageEnd: true }), row(7, '1. UVOD', h)]],
    ['engleska stranica s numeriranim naslovom', 'if (!foreign && !(', 'if (!(', [...NUMBERED.slice(0, 3), row(4, '1. WORLD WAR', h), row(5, 'Zagreb', { pageEnd: true }), row(6, '1. UVOD', h)]],
    ['datum na dnu naslovnice', ' || isDateLine(p.text)) closed', ') closed', [...NUMBERED.slice(0, 2), row(3, 'Studija', { headingLevel: 2 }), row(4, 'rujan 2026.', { pageEnd: true }), row(5, '1. UVOD', h)]],
    ['engleska stranica bez prijeloma', ': restarts);', ': false);', [row(1, 'Fakultet'), row(2, '1. SVJETSKI RAT', h), row(3, 'Zagreb'), row(4, '1. WORLD WAR', h), row(5, 'Zagreb'), row(6, '1. UVOD', h)]],
    ['podnaslov bez prijeloma', 'front.confident || prose < 0 ? closedByCoverLine(mark)', 'front.confident || prose < 0 ? false', [...NUMBERED.slice(0, 2), row(3, 'Studija', { headingLevel: 2 }), row(4, 'Zagreb'), row(5, '1. UVOD', h)]],
    ['podnaslov na naslovnici', '!(closed && isSubtitle(p, paragraphs[mark]))', 'true', [...NUMBERED.slice(0, 2), row(3, 'Studija', { headingLevel: 2 }), row(4, 'Zagreb'), row(5, '1. UVOD', h)]],
    ['dva automatski numerirana poglavlja', 'if ((!covered || ', 'if ((false || ', [row(1, 'OKVIR', { ...h, numbered: true }), row(2, 'Kratko.', { pageEnd: true }), row(3, 'RAZRADA', { ...h, numbered: true })]],
    ['redni broj bez tocke', '(?:(\\d+)\\.?|', '(?:(\\d+)\\.|', [row(1, '1 OKVIR', h), row(2, 'Kratko.', { pageEnd: true }), row(3, '2 RAZRADA', h)]],
    ['nastavak brojeva', 'number > 1 && number === ordinal(paragraphs[mark].text) + 1 || ', '', [row(1, '1. OKVIR', h), row(2, 'Kratko.', { pageEnd: true }), row(3, '2. RAZRADA', h)]],
    ['automatski numeriran naslov rada s recenicom ispred uvoda', '!INTRO.has(sectionName(following.text)) && prose', 'prose', [row(1, 'Pravni fakultet'), row(2, 'Ustavni sud', { ...h, numbered: true }), row(3, 'Rad je izrađen u okviru kolegija Ustavno pravo.'), row(4, 'Autor: Ana Primjer', { pageEnd: true }), row(5, 'Uvod', { ...h, numbered: true }), row(6, BODY)]],
    ['redni broj malim rimskim slovom', '${value.toUpperCase()}. ', '${value}. ', [row(1, 'Poglavlje i. Okvir', h), row(2, 'Kratko.', { pageEnd: true }), row(3, 'Poglavlje ii. Razrada', h)]],
    ['nastavak brojeva uz rijec poglavlje', "(?:poglavlje|chapter)\\s+(\\d+", "(?:nista)\\s+(\\d+", [row(1, 'Poglavlje 1. OKVIR', h), row(2, 'Kratko.', { pageEnd: true }), row(3, 'Poglavlje 2. RAZRADA', h)]],
    ['automatski numerirana poglavlja iza korica', 'prose.length > 0 && !coverBelow', 'false && !coverBelow', [row(1, 'Fakultet'), row(2, 'Seminarski rad'), row(3, 'OKVIR', { ...h, numbered: true }), row(4, BODY), row(5, 'RAZRADA', { ...h, numbered: true }), row(6, BODY)]],
    ['podnaslov', '|| /^\\s*\\d+\\.\\d/.test(following.text)) return false;', ') return false;', [row(1, 'Fakultet'), row(2, '1. OKVIR', h), row(3, '1.1. Pojam', h), row(4, BODY)]],
    ['dublja razina', 'if (deeper && ', 'if (false && ', [row(1, 'Fakultet'), row(2, 'OKVIR', { ...h, numbered: true }), row(3, 'Pojam', { headingLevel: 2, numbered: true }), row(4, BODY)]],
    ['redak naslovnice bez prijeloma', 'return covered;', 'return true;', [row(1, 'OKVIR', { ...h, numbered: true }), row(2, 'Kratko.'), row(3, 'ANALIZA', h), row(4, BODY)]],
    ['tekst poglavlja na prvoj stranici', 'prose.length >= MAX_COVER_PROSE || ', '', [row(1, '1. OKVIR', h), ...[2, 3, 4, 5].map((i) => row(i, 'Ovo je jedna kratka recenica.', { pageEnd: i === 5 })), row(6, 'OKVIR', h)]],
    ['duljina recenica na prvoj stranici', '0) > MAX_COVER_WORDS', '0) > 9999', [row(1, '1. OKVIR', h), row(2, LONG, { pageEnd: true }), row(3, 'OKVIR', h)]],
    ['sazetak ispred naslova rada', 'if (!ambiguous && !titled && before.last < 0 && ', 'if (false && ', [row(1, 'Sažetak', h), row(2, 'Kratko.'), row(3, 'NASLOV', h), row(4, BODY), row(5, '1. UVOD', h)]],
    ['sazetak iza naslova rada', 'if (!ambiguous && !titled && before.last < 0 && ', 'if (!ambiguous && ', [row(1, 'NASLOV', h), row(2, 'Sažetak', h), row(3, BODY), row(4, 'OKVIR', h), row(5, BODY)]],
    ['naslov i autor kao obicni reci ispred sazetka', ' && paragraphs.slice(0, mark).filter((p) => p.text).length <= 1', '', [row(1, 'Ustavno sudovanje'), row(2, 'Ana Primjer'), row(3, 'Sažetak', h), row(4, BODY), row(5, 'OKVIR', h), row(6, BODY)]],
    ['poglavlje iza nesigurnog naslova na istoj stranici', 'else if (end < firstPageEnd)', 'else if (false)', [row(1, 'Fakultet'), row(2, '1. SVJETSKI RAT', h), row(3, 'Zagreb'), row(4, 'OKVIR', h), row(5, BODY)]],
    ['abstract na stranici ispred naslovnice', "startKind(p) !== 'section' && hasText(", 'hasText(', [row(1, 'Sažetak', h), row(2, BODY, { pageEnd: true }), row(3, 'Abstract', h), row(4, BODY, { pageEnd: true }), ...COVER.map((p) => ({ ...p, index: p.index + 4 })), row(8, '1. UVOD', { ...h, pageStart: true })]],
  ])('MUTANT: %s', async (_name, from, to, paragraphs) => {
    const mutated = await withMutants([{ relative: 'src/shared/cover-section.ts', mutate: (s) => once(s, from, to) }], (mod) => [...mod.coverParagraphIndices(paragraphs)]);
    expect(mutated).not.toEqual([...coverParagraphIndices(paragraphs)]);
  });
});

describe('kratko prvo poglavlje iza potpune naslovnice', () => {
  const front = [row(1, 'Fakultet'), row(2, 'NASLOV', h), row(3, 'Zagreb, 2026.', { pageEnd: true })];
  const paragraphs = (next: string) => [...front, row(4, '1. POPIS KRATICA', h), row(5, 'Ustavni sud'), row(6, 'Europska unija', { pageEnd: true }), row(7, next, h), row(8, BODY)];

  it('nastavak brojeva znaci poglavlje, a uvod iza njega naslovnu stranicu', () => {
    expect([...uncertainHeadingIndices(paragraphs('2. RAZRADA'))]).toEqual([]);
    expect([...uncertainHeadingIndices(paragraphs('1.1. POJAM'))]).toEqual([]);
    expect([...uncertainHeadingIndices(paragraphs('1. UVOD'))]).toEqual([4]);
  });

  it('MUTANT bez provjere nastavka brojeva', async () => {
    const mutated = await withMutants([{ relative: 'src/shared/cover-section.ts', mutate: (s) => once(s, '!continued && ', '') }], (mod) => [...mod.uncertainHeadingIndices(paragraphs('2. RAZRADA'))]);
    expect(mutated).toEqual([4]);
  });
});

describe('granica u XML zapisu za svaku vrstu prijeloma', () => {
  const xmlOf = (brk: Break, trace: boolean) => {
    const spec = build([[...pagesOf('naslovnica').pages[0].slice(0, 2), C('Zagreb')], [H('OKVIR'), { text: 'Kratko.' }]], brk, trace, false);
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

  it('MUTANT: velika slova bez izuzetka za naslov rada', async () => {
    const [documentXml, stylesXml] = xmlOf('br', false);
    const parts = { documentXml: documentXml.replace(TITLE, 'Ustavno sudovanje').replace('OKVIR', 'Okvir'), stylesXml };
    const run = (mutate: (s: string) => string) => withMutants([{ relative: 'src/repair/fixers.ts', mutate }], (mod) => visible(mod.headingCaseFixer(parts, [1]).parts.documentXml));
    expect(await run((s) => s)).toContain('Ustavno sudovanjeZagrebOKVIR');
    expect(await run((s) => once(s, ', coverTitleStarts(parts.documentXml, parts.stylesXml))', ')'))).toContain('USTAVNO SUDOVANJE');
  });

  it('vrstu prijeloma odredjuje sljedeci odjeljak: continuous ne zavrsava stranicu', () => {
    const [xml, styles] = xmlOf('section', false);
    expect([...coverIndicesOfXml(xml.replace('<w:sectPr/></w:body>', '<w:sectPr><w:type w:val="continuous"/></w:sectPr></w:body>'), styles)]).toEqual([2, 4]);
  });
});
