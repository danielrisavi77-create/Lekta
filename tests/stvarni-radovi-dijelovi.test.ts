// @vitest-environment node
/** Lazni nalazi izmjereni na stvarnim radovima (2026-12-24). Svi primjeri su izmisljeni. */
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { ANY_CAPTION, IMAGE_CAPTION, TABLE_CAPTION, countSources } from '../src/analysis/element-captions';
import { detectHeadingStructure } from '../src/analysis/heading-structure';
import { manualHeadingCandidates } from '../src/analysis/manual-heading-candidates';
import { detectScoredSections } from '../src/analysis/scored-sections';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import type { Check } from '../src/scoring/checks';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import { HEADINGS, NOT_HEADINGS } from './helpers/non-heading-problems';

const found = (term: string, texts: string[], label = term) => {
  const [entry] = detectScoredSections(texts.map((text, i) => ({ text, index: i + 1 })), 'hr', [{ label, terms: [term] }]).required;
  return entry.found;
};
const BOTH = 'Sažetak i ključne riječi na hrvatskom i engleskom jeziku';
const STATEMENT = 'Izjavljujem da sam ovaj rad izradila samostalno i uz navedenu literaturu.';

describe('pojam iz profila i naslov u radu', () => {
  it.each([
    ['Popis literature', ['6. Literatura']],
    ['Literatura', ['11. POPIS LITERATURE']],
    ['popis oznaka i mjernih jedinica', ['POPIS OZNAKA']],
    ['Sažetak i ključne riječi', ['Sažetak', 'Tekst sažetka.', 'Ključne riječi: more, otok']],
    [BOTH, ['13. SAŽETAK', 'Ključne riječi: more', '14. SUMMARY', 'Key words: sea']],
    [BOTH, ['Sažetak i ključne riječi', 'Abstract', 'Keywords: sea']],
    ['Izjava o autorstvu', ['IZMIŠLJENI FAKULTET', STATEMENT]],
    ['izjava studenta o samostalnosti', ['Izjavljujem s punom odgovornošću da je rad rezultat mojeg rada.']],
  ])('%s: %j', (term, texts) => expect(found(term, texts)).toBe(true));

  it.each([
    ['Popis literature', ['3. Literatura i film']],
    ['Literatura', ['Pregled literature']],
    ['popis oznaka i mjernih jedinica', ['Popis slika']],
    ['Sažetak i ključne riječi', ['Sažetak', 'Tekst sažetka.']],
    ['Sažetak i ključne riječi', ['Ključne riječi: more, otok']],
    [BOTH, ['Sažetak', 'Ključne riječi: more', 'Summary']],
    [BOTH, ['Sažetak', 'Ključne riječi: more']],
    ['Izjava o autorstvu', ['Ovime izjavljujem veliku zahvalnost mentoru na pomoći.']],
    ['Izjava o autorstvu', ['Autori su samostalno izradili upitnik.']],
    ['Izjava o korištenju autorskog djela', [STATEMENT]],
  ])('i dalje nedostaje %s: %j', (term, texts) => expect(found(term, texts)).toBe(false));

  it('opis stranice ili cjeline ne traži se kao naslov, a stvarni dijelovi se i dalje traže', () => {
    const measurable = (label: string, terms = [label]) => detectScoredSections([], 'hr', [{ label, terms }]).required[0].measurable;
    for (const label of ['Naslovna stranica', 'Unutarnja naslovna stranica', 'Naslovnica (korice)', 'Glavni dio', 'Središnji dio rada']) expect(measurable(label), label).toBe(false);
    for (const label of ['Naslov rada', 'Teorijski dio', 'Zaključni dio', 'Rasprava', 'Sažetak']) expect(measurable(label), label).toBe(true);
    expect(measurable('Uvod', ['naslovnica', 'uvod'])).toBe(true);
  });
});

const p = (text: string): ParaSpec => ({ text });
const h = (text: string): ParaSpec => ({ text, styleId: 'Heading1' });
const image: ParaSpec = { text: '', raw: '<w:p><w:r><w:drawing/></w:r></w:p>' };
const table: ParaSpec = { text: '', raw: '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>300 KS (224 kW)</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' };
const PAGE = '<w:r><w:br w:type="page"/></w:r>';
const COVER: ParaSpec[] = [p('Izmišljeni fakultet'), p('Završni rad'), { text: '', raw: `<w:p><w:r><w:t>Zagreb, 2025.</w:t></w:r>${PAGE}</w:p>` }];
const TEXT = 'Ovo je izmišljena rečenica rada koja stoji između dvaju elemenata i ništa ne prikazuje.';

async function run(paragraphs: ParaSpec[], over: Record<string, unknown> = {}) {
  const profile = { ...composeAnalysisProfile({ definition: null, family: 'fpzg', unitId: 'fpzg', workType: 'final', citationStyle: 'apa7' } as never), ...over };
  const result = await analyzeDocx(buildDocxFile({ paragraphs }), profile, {
    profileId: null, workType: 'final', language: 'hr', citationStyle: 'apa7', strictness: 'standard', methodology: 'auto', selectionIds: {},
  } as never, () => {}, { skipFinalDelay: true });
  return (title: string) => (result.checks as Check[]).find((c) => c.title === title);
}

describe('dijelovi profila u cijeloj analizi', () => {
  it('opisni dio nije nalaz, izostao sažetak jest', async () => {
    const requiredSections = ['Naslovna stranica', 'Glavni dio', 'Popis literature', 'Sažetak'].map((label) => ({ label, terms: [label] }));
    const get = await run([h('1. Uvod'), p(TEXT), h('2. Literatura')], { requiredSections });
    expect(get('Dijelovi verificiranog profila')).toMatchObject({ earned: 6, detail: 'Nije prepoznato: Sažetak' });
    const none = await run([h('1. Uvod'), p(TEXT)], { requiredSections: requiredSections.slice(0, 2) });
    expect(none('Dijelovi verificiranog profila')).toBeUndefined();
  });
});

describe('sažeci', () => {
  const work = (...extra: ParaSpec[]) => [h('Sažetak'), p(TEXT), p('Ključne riječi: more, otok, brod'), ...extra, h('1. Uvod'), p(TEXT)];
  const abstracts = 'Sažeci u samom radu';
  it('Summary je engleski sažetak, a bez zahtjeva profila engleski se ne traži', async () => {
    expect((await run(work(h('Summary'), p('Short made up text.')), { requireBilingualAbstracts: true }))(abstracts)).toMatchObject({ status: 'pass' });
    expect((await run(work(), { abstractMaxWordsHr: 300 }))(abstracts)).toMatchObject({ status: 'pass' });
  });
  it('izostanak kad ga profil traži i predug sažetak ostaju nalaz', async () => {
    for (const over of [{ requireBilingualAbstracts: true }, { abstractMaxWordsHr: 300, abstractMaxWordsEn: 300 }, { abstractMaxWordsHr: 3 }]) {
      expect((await run(work(), over))(abstracts), JSON.stringify(over)).toMatchObject({ status: 'warn' });
    }
    expect((await run(work(h('Summary'), p('One two three four.')), { requireBilingualAbstracts: true, abstractMaxWordsEn: 3 }))(abstracts)).toMatchObject({ status: 'warn' });
  });
});

describe('slike, tablice i izvori', () => {
  const figures = 'Naslovi slika i grafikona';
  it.each<[string, ParaSpec[], string]>([
    ['potpis i obrazac ispred uvoda', [...COVER, image, p('Potpis studenta'), h('1. Uvod'), p(TEXT), image, p('Slika 1. Otok')], '1 grafičkih elemenata · 1 '],
    ['dvije slike, jedan natpis', [h('1. Uvod'), image, image, p('Slika 1 i 2. Otok'), p(TEXT), image, p('Slika 3. Brod')], '2 grafičkih elemenata · 2 '],
    ['prelomljena stavka popisa slika nije natpis', [h('1. Uvod'), image, p('Slika 1. Otok'), h('Popis slika'), p('Slika 1. Otok s vrlo dugim'), p('nazivom ..... 3'), p('Slika 2. Brod ..... 4')], '1 grafičkih elemenata · 1 '],
  ])('%s', async (_name, body, detail) => {
    const check = (await run(body))(figures);
    expect(check).toMatchObject({ status: 'pass' });
    expect(check?.detail).toContain(detail);
  });
  it.each<[string, ParaSpec[]]>([
    ['slika u radu bez natpisa', [...COVER, h('1. Uvod'), p(TEXT), image, p(TEXT)]],
    ['dvije slike razdvojene tekstom', [h('1. Uvod'), image, p(TEXT), image, p('Slika 1. Otok')]],
    ['dvije uzastopne slike bez natpisa uz natpis drugdje', [h('1. Uvod'), image, image, p(TEXT), image, p('Slika 1. Otok')]],
  ])('i dalje nalaz: %s', async (_name, body) => {
    expect((await run(body))(figures)).toMatchObject({ status: 'warn' });
  });

  it('izvor u natpisu vrijedi, a natpis bez izvora ostaje nalaz', async () => {
    const sources = async (...body: ParaSpec[]) => (await run([h('1. Uvod'), ...body], { requireElementSources: true }))('Izvori ispod slika i tablica');
    for (const caption of ['Slika 1. Otok [autorski rad]', 'Slika 1. Otok (izvor: Statistika, 2020)', 'Slika 1. Otok. Izvor: Statistika']) {
      expect(await sources(image, p(caption), p(TEXT)), caption).toMatchObject({ status: 'pass' });
    }
    expect(await sources(p('Tablica 1. Snage (izrada autora)'), table, p(TEXT), image, p('Slika 1. Otok'), p(TEXT)))
      .toMatchObject({ status: 'warn', detail: '1 oznaka Izvor/Source za 2 elemenata', issue: { paragraphs: [5] } });
    expect(await sources(image, p('Slika 1. Izvor energije na otoku'), p(TEXT))).toMatchObject({ status: 'warn' });
  });
  it('natpis s izvorom i redak ispod njega jedan su izvor', () => {
    const ps = ['Slika 1. Otok [autorski rad]', 'Izvor: autor', 'Slika 2. Brod', 'Dostupno: https://primjer.hr', 'Dostupno: https://drugi.hr'].map((text, i) => ({ text, index: i + 1 }));
    expect(countSources(ps, ps)).toBe(2);
  });

  it('rečenica o tablici nije natpis', () => {
    for (const text of ['Tablica 3. prikazuje snage motora.', 'Tablica 3 i 4 pokazuju razlike.', 'Slika 2.1 jasno prikazuje otok.', 'Table 2 shows the results.']) expect(ANY_CAPTION.test(text), text).toBe(false);
    for (const text of ['Tablica 3. Prikaz snaga', 'Tablica 3. struktura uzorka', 'Tablica 1 : Elementi', 'Tablica 4. Jedinice']) expect(TABLE_CAPTION.test(text), text).toBe(true);
    for (const text of ['Slika 16 i 17. Stranice', 'Slika 2.1 Otok']) expect(IMAGE_CAPTION.test(text), text).toBe(true);
  });
});

describe('ručno oblikovani naslovi', () => {
  const texts = [...HEADINGS, ...NOT_HEADINGS, '6. Praktični dio ... 22'];
  const paragraphs = texts.map((text, i) => ({ index: i + 1, text, runs: [{ text, size: 14, bold: true }] }));
  it('provjera i popravak vide iste naslove', () => {
    expect(manualHeadingCandidates(paragraphs, 'hr').candidates.map((c) => c.text)).toEqual(HEADINGS);
    expect(detectHeadingStructure(paragraphs).candidates.map((c) => c.text)).toEqual(HEADINGS);
  });
  it('ćelija tablice nije naslov, isti redak izvan nje jest', () => {
    const list = [{ index: 1, text: '2 Motor broda', cell: { tableId: 0 } }, { index: 2, text: '2 Motor broda' }];
    expect(manualHeadingCandidates(list, 'hr').candidates.map((c) => c.index)).toEqual([2]);
  });
});
