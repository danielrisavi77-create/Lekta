// @vitest-environment node
/**
 * DAN-1653: `issue.paragraphs` vodi na odlomak u kojem je kvar, u osnovi `preview.paragraphs[].index`.
 *
 * Najveci rizik je KRIVA osnova: tipografija broji samo izravnu djecu tijela, a oznake fusnota i
 * potisnutu `mc:Fallback` granu. Zato svaki dokument ispred kvara ima PREFIKS s tablicom, okvirom u dvije
 * grane i svim oblicima praznog odlomka, pa se osnove razilaze. Tvrdnja je potpuna: popis je jednak
 * skupu SVIH odlomaka pregleda koji nose kvar. Isti sud nad popisom pomaknutim za jedan mora pasti.
 *
 * Svi radovi su izmisljeni.
 */
import { describe, it, expect } from 'vitest';
import { buildDocxFile, type DocSpec, type ParaSpec } from './helpers/docx-builder';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { CHECK_ID_BY_TITLE } from '../src/scoring/check-id-registry';
import { atParagraphs, issue, MAX_ISSUE_PARAGRAPHS, type Issue } from '../src/scoring/checks';
import { buildReportRequest } from '../src/report/report';
import { sanitizeAnalyticsEventData } from '../src/analytics/event-sanitizer';
import { toSharedLektaResult } from '../src/integration/lekta-result-adapter';
import { buildFindingViewModels } from '../src/ui/finding-view-model';

interface Shown { index: number; text: string; cell?: unknown; markers?: Array<{ id: number }>; images?: unknown }

const TEXT = 'Ovo je izmišljena rečenica rada koja stoji ispred kvara i nema nikakvu pogrešku.';
const raw = (xml: string): ParaSpec => ({ text: '', raw: xml });
const h = (text: string, level = 1): ParaSpec => ({ text, styleId: `Heading${level}` });
const p = (text: string, over: Partial<ParaSpec> = {}): ParaSpec => ({ text, ...over });
const cell = (text: string) => `<w:tc><w:p>${text ? `<w:r><w:t>${text}</w:t></w:r>` : ''}</w:p></w:tc>`;
const table = (first: string): ParaSpec => raw(`<w:tbl><w:tr>${cell(first)}${cell('')}</w:tr></w:tbl>`);
const boxed = (text: string) => `<w:txbxContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:txbxContent>`;
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const TEXTBOX = raw(`<w:p><w:r><mc:AlternateContent ${MC}><mc:Choice Requires="wps">${boxed('Okvir')}</mc:Choice>`
  + `<mc:Fallback>${boxed('Okvir')}</mc:Fallback></mc:AlternateContent></w:r></w:p>`);
const image = (id = ''): ParaSpec => raw(`<w:p><w:r><w:t>${id}</w:t><w:drawing/></w:r></w:p>`);
/** Tablica, okvir s dvije grane i prazni odlomci: svaka osnova indeksa ovdje dobiva drugi broj. */
const PREFIX: ParaSpec[] = [table('Zaglavlje'), { text: '', empty: true }, raw('<w:p></w:p>'), TEXTBOX, { text: '', empty: true }];
const note = (id: number, before = TEXT, after = ' Nastavak rečenice', rPr = ''): ParaSpec =>
  raw(`<w:p><w:r><w:t xml:space="preserve">${before}</w:t></w:r><w:r>${rPr}<w:footnoteReference w:id="${id}"/></w:r><w:r><w:t xml:space="preserve">${after}</w:t></w:r></w:p>`);

const STYLES = '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
  + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>'
  + [1, 2, 3].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/></w:style>`).join('')
  + '<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/></w:style></w:styles>';

const AUTHOR_YEAR = 'fpzg-politologija-zavrsni';
const LEGAL = 'pravo-integrirani-diplomski';

interface Case {
  id: string;
  profile?: Record<string, unknown>;
  legal?: true;
  spec: Partial<DocSpec> & { paragraphs: ParaSpec[] };
  /** Nosi li odlomak pregleda kvar. */
  defect: (x: Shown, all: readonly Shown[]) => boolean;
}

const has = (needle: string) => (x: Shown): boolean => x.text.includes(needle);
const marks = (...ids: number[]) => (x: Shown): boolean => !!x.markers?.some((m) => ids.includes(m.id));
const HEADING_RULES = { headingRules: { levels: { 1: { bold: true } }, align: 'left', numberRequired: true } };
const okHeading = (text: string, over: Partial<ParaSpec> = {}): ParaSpec => ({ ...h(text), bold: true, ...over });
const REFS = {
  a: 'Anić, A. (2019). Digitalne kompetencije mladih. Rijeka: Izdavač.',
  b: 'Babić, B. (2020). Medijska pismenost u školi. Zagreb: Naklada.',
};
const work = (body: ParaSpec[], refs: string[] = [REFS.a, REFS.b]): { paragraphs: ParaSpec[] } => ({
  paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), p('Kako navode autori (Anić, 2019) i (Babić, 2020), teza stoji.'), ...body,
    h('Literatura'), ...refs.map((r) => p(r))],
});
const legalWork = (footnotes: string[], refs: string[] = []): Case['spec'] => ({
  paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), ...footnotes.map((_f, i) => note(i + 1)), h('Literatura'), ...refs.map((r) => p(r))],
  footnotes,
});
const BOOK = 'Kovač, A., Ustavno pravo, Školska knjiga, Zagreb, 2019., str. 25.';
/** Naslovnica s prijelomom stranice iza zadnjeg retka, pa uvod. */
const cover = (lines: ParaSpec[]): { paragraphs: ParaSpec[] } => ({
  paragraphs: [...PREFIX, ...lines, raw('<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Ožujak 2024.</w:t></w:r><w:r><w:br w:type="page"/></w:r></w:p>'), h('1. Uvod'), p(TEXT)],
});

const CASES: Case[] = [
  // --- oblikovanje ---
  { id: 'format.spacing.paragraph', profile: { checkParagraphSpacingZero: true }, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, p(TEXT, { before: 0, after: 0 }), p(`KVAR ${TEXT}`, { before: 12 }), p(TEXT, { before: 0 }), p(`KVAR ${TEXT}`, { after: 6 })] } },
  { id: 'format.typography.consistency', defect: (x) => /\S {2,}\S/.test(x.text),
    spec: { paragraphs: [...PREFIX, p(TEXT), p('Ovdje je  dvostruki razmak.'), table('Druga'), p(TEXT), p('I ovdje je  dvostruki razmak.')] } },
  { id: 'footnote.marker', profile: { checkFootnoteMarkerPosition: true }, defect: marks(2, 3),
    spec: { paragraphs: [...PREFIX, note(1), note(2, TEXT, ' Dalje', '<w:rPr><w:i/></w:rPr>'), p(TEXT), note(3, 'Tekst bez točke', '. Dalje')], footnotes: ['Prva.', 'Druga.', 'Treća.'] } },
  { id: 'footnote.spacing', profile: { checkFootnoteParagraphSpacingZero: true }, defect: marks(2),
    spec: { paragraphs: [...PREFIX, note(1), p(TEXT), note(2)], footnotes: [{ text: 'Prva dovoljno duga bilješka.', before: 0 }, { text: 'Druga dovoljno duga bilješka.', before: 12 }] } },

  // --- naslovi ---
  { id: 'structure.heading.hierarchy', defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), h('KVAR preskok', 3), p(TEXT), h('2. Razrada'), h('2.1. Uredan', 2)] } },
  { id: 'structure.announcements', defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), p('U osmom poglavlju iznose se rezultati istraživanja (KVAR).'), h('2. Istraživanje'), p(TEXT), h('3. Zaključak'), p(TEXT)] } },
  { id: 'structure.abstract.figures', defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('Sažetak'), p(TEXT), p('KVAR: sudjelovalo je 120 ispitanika.'), h('1. Uvod'), ...Array.from({ length: 8 }, () => p(TEXT)), h('2. Zaključak'), p(TEXT)] } },
  { id: 'citation.conclusion-new-source', defect: has('KVAR'),
    spec: work([h('2. Zaključak'), p(TEXT), p('KVAR: isto tvrdi i treći izvor (Vuković, 2018).')], [REFS.a, REFS.b, 'Vuković, V. (2018). Škola i mediji. Split: Naklada.']) },
  { id: 'structure.heading.depth', profile: { maxDecimalLevels: 3 }, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), p('1.1.1 Dopušteno'), p('1.1.1.1 KVAR preduboko')] } },
  { id: 'structure.heading.format', profile: HEADING_RULES, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, okHeading('1. Uvod'), p(TEXT), h('2. KVAR'), p(TEXT), okHeading('3. Rasprava')] } },
  { id: 'structure.heading.format', profile: HEADING_RULES, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, raw('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:vanish/></w:rPr><w:t>1. KVAR skriveni naslov</w:t></w:r></w:p>'), p(TEXT)] } },
  { id: 'structure.heading.numbering', profile: HEADING_RULES, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, okHeading('1. Uvod'), p(TEXT), okHeading('KVAR bez broja'), p(TEXT)] } },
  { id: 'structure.heading.align', profile: HEADING_RULES, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, okHeading('1. Uvod'), p(TEXT), okHeading('2. KVAR', { jc: 'center' }), p(TEXT)] } },
  // Drugi naslov nema propisani broj ni isticanje, pa i on trazi rucnu provjeru.
  { id: 'structure.heading.uncertain', profile: HEADING_RULES, defect: (x) => /KVAR|Drugi naslov/.test(x.text),
    spec: { paragraphs: [...PREFIX, okHeading('KVAR naslov nejasnog položaja', { jc: 'center' }), h('Drugi naslov'), p(TEXT), okHeading('1. Uvod'), p(TEXT)] } },
  // Mjesto su sva glavna poglavlja koja se broje: uvod i zakljucak nisu medju njima.
  { id: 'structure.chapters.count', profile: { maxMainChapters: 1 }, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), h('2. KVAR prvo'), h('2.1. Potpoglavlje', 2), p(TEXT), h('3. KVAR drugo'), p(TEXT), h('4. Zaključak'), p(TEXT)] } },
  // Odstupa samo onaj dio kojemu je udio izvan raspona: najprije predug uvod, zatim predug zakljucak.
  { id: 'scope.intro-conclusion-ratio', profile: { checkSectionShares: true }, defect: (x) => x.text === '1. Uvod',
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), ...Array.from({ length: 5 }, () => p(TEXT)), h('2. Razrada'), ...Array.from({ length: 9 }, () => p(TEXT)), h('3. Zaključak'), p(TEXT)] } },
  { id: 'scope.intro-conclusion-ratio', profile: { checkSectionShares: true }, defect: (x) => x.text === '3. Zaključak',
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), h('2. Razrada'), ...Array.from({ length: 12 }, () => p(TEXT)), h('3. Zaključak'), ...Array.from({ length: 5 }, () => p(TEXT))] } },
  { id: 'structure.heading.word-styles', defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('1. Uvod'), p(TEXT), p('2. KVAR ručni naslov'), p(TEXT), p('2.1 KVAR ručni podnaslov')] } },

  // --- prednji listovi, sadrzaj i naslovnica ---
  { id: 'structure.abstract', profile: { abstractMaxWords: 12 }, defect: (x) => x.text === 'Sažetak',
    spec: { paragraphs: [...PREFIX, h('Sažetak'), p(`${TEXT} ${TEXT}`), h('Abstract'), p('Short text.'), h('1. Uvod'), p(TEXT)] } },
  { id: 'structure.abstract.length', profile: { abstractMaxCharsHr: 80 }, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, h('Sažetak'), p(`KVAR. ${TEXT} ${TEXT}`), p('Ključne riječi: more, otok'), h('1. Uvod'), p(TEXT)] } },
  { id: 'structure.keywords', profile: { keywordMin: 3, keywordMax: 5 }, defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, p('Ključne riječi:'), p('KVAR, samo dvije'), p('Keywords: one, two, three'), h('1. Uvod'), p(TEXT)] } },
  ...(['toc.format', 'toc.page-numbers', 'toc.coverage'] as const).map((id): Case => ({
    id, profile: { requireToc: true, tocDetailedCheck: true, tocFont: ['Times New Roman'], tocSize: 12, tocRequirePageNumbers: true, tocCompareHeadings: true },
    defect: has({ 'toc.format': 'Metodologija', 'toc.page-numbers': 'Rezultati', 'toc.coverage': 'KVAR' }[id]),
    spec: { paragraphs: [...PREFIX, h('Sadržaj'), p('1. Uvod\t1', { styleId: 'TOC1' }), p('2. Metodologija\t3', { styleId: 'TOC1', font: 'Arial' }), p('3. Rezultati', { styleId: 'TOC1' }),
      h('1. Uvod'), p(TEXT), h('4. KVAR izvan sadržaja'), p(TEXT)] },
  })),
  { id: 'title.layout', profile: { checkTitlePage: true, titlePageTypography: 'legal-centered' }, defect: has('KVAR'),
    spec: cover([p('Sveučilište u Zagrebu', { jc: 'center' }), p('KVAR Pravni fakultet', { jc: 'left' }), p('Naslov rada', { jc: 'center' })]) },
  { id: 'title.typography', profile: { checkTitlePage: true, titlePageTypography: 'social-work' }, defect: has('KVAR'),
    spec: cover([p('Sveučilište u Zagrebu', { jc: 'center', sizePt: 14, bold: true }), p('KVAR Pravni fakultet', { jc: 'left', sizePt: 14, bold: true }), p('KVAR NASLOV RADA O SOCIJALNOM RADU', { jc: 'center', sizePt: 12, bold: true })]) },
  { id: 'title.order', profile: { checkTitlePage: true, titlePageSequence: [{ label: 'Ustanova', terms: ['sveučilište'] }, { label: 'Student', terms: ['student'] }, { label: 'Naslov', terms: ['izmišljeni naslov'] }] },
    defect: has('Izmišljeni naslov'),
    spec: cover([p('Sveučilište u Zagrebu', { jc: 'center' }), p('Izmišljeni naslov', { jc: 'center' }), p('Student: I. H.', { jc: 'center' })]) },

  // --- citatnice i literatura ---
  { id: 'citation.author-year.missing-reference', defect: has('Novak'),
    spec: work([p('Novo istraživanje (Novak, 2018) kaže drukčije.'), p(TEXT), p('Ponovno (Novak, 2018).')]) },
  { id: 'reference.uncited', defect: has('Zorić'), spec: work([], [REFS.a, REFS.b, 'Zorić, Z. (2021). Nikad citirana knjiga. Split: Naklada.']) },
  { id: 'reference.completeness', defect: has('Zorić'), spec: work([], [REFS.a, REFS.b, '7. Zorić, Knjiga bez godine izdanja i izdavača.']) },
  { id: 'reference.alphabetical', profile: { checkAlphabeticalRefs: true }, defect: (x) => x.text === REFS.a, spec: work([], [REFS.b, REFS.a, 'Zorić, Z. (2021). Knjiga na kraju popisa. Split: Naklada.']) },
  { id: 'citation.author-year.suffix', profile: { checkDuplicateYears: true }, defect: (x) => x.text.startsWith('Zorić'),
    spec: work([], [REFS.a, 'Zorić, Z. (2021). Prva knjiga autora. Split: Naklada.', 'Zorić, Z. (2021). Druga knjiga autora. Split: Naklada.']) },
  { id: 'reference.access-date', profile: { accessDate: true }, defect: has('bez-datuma'),
    spec: work([], [REFS.a, 'Babić, B. (2020). Uredan izvor. https://primjer.hr/a (pristupljeno 1. 5. 2023.).', 'Zorić, Z. (2021). Neuredan izvor. https://primjer.hr/bez-datuma']) },
  { id: 'citation.direct-quote-locator', profile: { quoteLocatorRequired: true }, defect: has('KVAR'),
    spec: work([p('Autor kaže "pismenost je važna" (Anić, 2019, str. 5).'), p('KVAR kaže "pismenost je važna" (Babić, 2020).')]) },
  { id: 'citation.punctuation', defect: has('KVAR'), spec: work([p('KVAR u zapisu (Anić; 2019) i dalje.')]) },

  // --- pravne fusnote: mjesto je odlomak s oznakom ---
  { id: 'legal.source-classification', legal: true, defect: marks(1, 2, 3), spec: legalWork(['Nejasan tekst.', 'Još jedan nejasan tekst.', 'Treći nejasan tekst.', BOOK]) },
  { id: 'legal.first-citation-completeness', legal: true, defect: marks(2), spec: legalWork([BOOK, 'Zakon o radu, br. 93/14.']) },
  { id: 'legal.opcit', legal: true, defect: marks(2), spec: legalWork([BOOK, 'Kovač, op. cit. u bilj. 9, str. 40.']) },
  { id: 'legal.ibid', legal: true, defect: marks(1), spec: legalWork(['Ibid., str. 47.', BOOK]) },
  { id: 'legal.id-abbrev', legal: true, defect: marks(2), spec: legalWork([BOOK, 'Id., Drugo djelo, Zagreb, 2020., str. 4.']) },
  { id: 'legal.act-abbrev', legal: true, defect: marks(2), spec: legalWork([BOOK, 'Zakon o radu, NN, br. 93/14.']) },
  { id: 'legal.case-law', legal: true, defect: marks(2), spec: legalWork([BOOK, 'Vrhovni sud Republike Hrvatske, Rev-123/2019-2.']) },
  { id: 'legal.footnote-bibliography', legal: true, defect: (x) => marks(1)(x) || x.text.startsWith('Horvat'),
    spec: legalWork([BOOK], ['Horvat, I., Načelo razmjernosti, Zagreb, 2020.']) },

  // --- elementi ---
  { id: 'element.table.caption', defect: has('KVAR'),
    spec: { paragraphs: [p('Tablica 1. Prvi natpis'), ...PREFIX, p(TEXT), table('KVAR bez natpisa'), p(TEXT), p('Tablica 2. Drugi natpis'), table('Uredna'), p(TEXT)] } },
  { id: 'element.figure.caption', defect: has('KVAR'),
    spec: { paragraphs: [...PREFIX, image('uredna'), p('Slika 1. Natpis'), p(TEXT), image('KVAR'), p(TEXT)] } },
  { id: 'element.source', profile: { requireElementSources: true }, defect: (x) => ['Zaglavlje', 'KVAR'].includes(x.text),
    spec: { paragraphs: [...PREFIX, image('uredna'), p('Slika 1. Natpis'), p('Izvor: autor.'), p(TEXT), image('KVAR'), p('Slika 2. Natpis'), p(TEXT)] } },
  { id: 'element.link-form', defect: has('KVAR'), spec: { paragraphs: [...PREFIX, p(TEXT), p('KVAR http://primjer.hr/put<age> kraj.')] } },
  { id: 'element.empty-paragraphs', defect: (x, all) => !x.text && !x.cell && !['Okvir', 'Iza slike'].includes(all[x.index].text),
    spec: { paragraphs: [...PREFIX, image(), p('Iza slike'), { text: '', empty: true }, p(TEXT)] } },
];

/** Provjere bez mjesta i razlog. Nova provjera mora biti ili ovdje ili u `CASES`. */
const WITHOUT_PLACE: Record<string, string> = {
  ...Object.fromEntries(['format.font.dominant', 'format.size.body', 'format.spacing.body', 'format.justify.body', 'format.lines-per-page', 'footnote.format']
    .map((id) => [id, 'dominantna vrijednost cijelog rada'])),
  ...Object.fromEntries(['page.margins', 'page.size.a4', 'page.size.a4-list', 'page.size.project', 'page.numbers.present', 'page.numbers.position',
    'page.numbers.title-suppressed', 'page.numbers.start', 'page.numbers.scheme'].map((id) => [id, 'postavka sekcije ili podnozja, ne odlomka'])),
  ...Object.fromEntries(['footnote.present', 'legal.footnotes-present', 'structure.sections.basic', 'structure.sections.profile', 'toc.present', 'title.elements',
    'citation.recognized', 'method.structure', 'method.ethics', 'element.lists'].map((id) => [id, 'nedostaje, pa nema odlomka'])),
  ...Object.fromEntries(['scope.words', 'scope.cards', 'scope.pages', 'reference.min-count', 'method.variant']
    .map((id) => [id, 'opseg ili procjena cijelog rada'])),
  ...Object.fromEntries(['toc.field', 'manual.checks', 'citation.style-automation'].map((id) => [id, 'napomena o dosegu alata, bez nalaza'])),
};

async function analyze(c: Case) {
  const profile = { ...resolveProfile(c.legal ? LEGAL : AUTHOR_YEAR), ...c.profile };
  const result = await analyzeFixture(buildDocxFile({ stylesXml: STYLES, ...c.spec }, 'izmisljeno.docx'), { profile });
  const shown = result.preview.paragraphs as Shown[];
  const check = result.checks.find((x: { id: string }) => x.id === c.id);
  return { result, shown, check, paragraphs: (check?.issue as Issue | null)?.paragraphs };
}

/** Sud: popis mora biti jednak skupu svih odlomaka pregleda s kvarom. Prazno je cisto. */
function problems(paragraphs: readonly number[] | undefined, shown: readonly Shown[], defect: Case['defect']): string[] {
  const wanted = shown.filter((x) => defect(x, shown)).map((x) => x.index);
  if (!wanted.length) return ['dokument nema odlomak s kvarom'];
  if (!paragraphs) return ['nalaz nema mjesto'];
  return [
    ...paragraphs.filter((n) => !wanted.includes(n)).map((n) => `odlomak ${n} nema kvar: "${shown[n - 1]?.text}"`),
    ...wanted.filter((n) => !paragraphs.includes(n)).map((n) => `odlomak ${n} s kvarom nije naveden: "${shown[n - 1]?.text}"`),
  ];
}

describe('mjesto nalaza je odlomak s kvarom', () => {
  it.each(CASES)('$id', async (c) => {
    const { shown, check, paragraphs, result } = await analyze(c);
    expect(check?.issue, 'provjera mora dati nalaz').toBeTruthy();
    expect(shown.map((x) => x.index)).toEqual(shown.map((_x, i) => i + 1));
    expect(problems(paragraphs, shown, c.defect)).toEqual([]);
    expect(paragraphs).toEqual([...new Set(paragraphs)].sort((a, b) => a - b));
    // Popis nalaza nosi isto polje kao provjera (isti nalaz, dva puta do korisnika).
    expect(result.issues.find((i: Issue) => i.title === check.issue.title)?.paragraphs).toEqual(paragraphs);
    // Skok sa sucelja: kartica vodi na odlomak cijeli TEKST kojeg nosi kvar, uz broj ostalih.
    const scope = buildFindingViewModels(result).find((f) => f.title === check.issue.title)!.scope;
    expect(scope.kind).toBe('anchor');
    if (scope.kind === 'anchor' && scope.footnoteId == null) {
      expect(c.defect(shown[scope.paragraphIndex - 1], shown)).toBe(true);
      expect(1 + (scope.others ?? 0)).toBe(paragraphs!.length);
    }
    // Negativna kontrola: osnova pomaknuta za jedan, u oba smjera.
    for (const shift of [-1, 1]) expect(problems(paragraphs!.map((n) => n + shift), shown, c.defect)).not.toEqual([]);
  });

  it('svaka registrirana provjera ima ili dokaz mjesta ili razlog zasto ga nema', () => {
    const decided = [...new Set(CASES.map((c) => c.id)), ...Object.keys(WITHOUT_PLACE)].sort();
    expect(decided).toEqual([...new Set(Object.values(CHECK_ID_BY_TITLE))].sort());
  });
});

describe('strane osnove indeksa se prevode, ne prepisuju', () => {
  const byId = (id: string) => CASES.find((c) => c.id === id)!;

  it('tipografija: sirovi redni broj izravnog odlomka tijela pokazuje na krivi odlomak', async () => {
    const c = byId('format.typography.consistency');
    const { result, shown, paragraphs } = await analyze(c);
    const local = result.details.typographyStructure.occurrences.map((o: { paragraphIndex: number }) => o.paragraphIndex);
    expect(problems(local, shown, c.defect)).not.toEqual([]);
    expect(paragraphs).toHaveLength(local.length);
  });

  it('oznake fusnota: redni broj koji broji i potisnutu granu pokazuje na krivi odlomak', async () => {
    const c = byId('footnote.marker');
    const { result, shown } = await analyze(c);
    const local = result.details.measurements.footnotes.markers.map((m: { paragraph: number }) => m.paragraph).slice(1);
    expect(problems(local, shown, c.defect)).not.toEqual([]);
  });

  it('komentar s oznakom odlomka čini redni broj nepouzdanim: nalaz ostaje bez mjesta', async () => {
    const base = byId('format.typography.consistency');
    const { check, paragraphs } = await analyze({ ...base, spec: { paragraphs: [raw('<!-- <w:p> -->'), ...base.spec.paragraphs] } });
    expect(check.issue).toBeTruthy();
    expect(paragraphs).toBeUndefined();
  });
});

describe('bez pogadanja kad mjesto nije jednoznacno', () => {
  const run = async (id: string, paragraphs: ParaSpec[], profile = {}) => {
    const { check, paragraphs: got } = await analyze({ id, profile, spec: { paragraphs }, defect: () => false });
    expect(check.issue).toBeTruthy();
    return got;
  };

  it('jedan natpis izmedju dviju slika moze pripadati objema', async () => {
    expect(await run('element.figure.caption', [image('A'), p('Slika 1. Natpis'), image('B')])).toBeUndefined();
  });
  it('natpis koji nije uz nijednu sliku', async () => {
    expect(await run('element.figure.caption', [image('A'), p(TEXT), p(TEXT), p('Slika 1. Natpis'), p(TEXT), image('B')])).toBeUndefined();
  });
  it('izvor koji nije uz nijedan element', async () => {
    expect(await run('element.source', [image('A'), p(TEXT), p('Izvor: autor.'), p(TEXT), image('B')], { requireElementSources: true })).toBeUndefined();
  });
  it('sazetak kojeg nema nema ni mjesto', async () => {
    expect(await run('structure.abstract', [...PREFIX, h('1. Uvod'), p(TEXT)], { abstractMaxWords: 12 })).toBeUndefined();
  });
  it('fusnota bez oznake u tijelu nema mjesto', async () => {
    const { check, paragraphs } = await analyze({ id: 'legal.opcit', legal: true, defect: () => false,
      spec: { paragraphs: [p(TEXT)], footnotes: [BOOK, 'Kovač, op. cit. u bilj. 9, str. 40.'] } });
    expect(check.issue).toBeTruthy();
    expect(paragraphs).toBeUndefined();
  });
});

describe('oblik polja i granice izvoza', () => {
  const base = issue('warning', 'structure', 'Naslov', 'detalj');

  it('sortirano, bez duplikata i nevaljanih, ograniceno; prazno ne dodaje polje', () => {
    expect(atParagraphs(base, [7, 3, 7, 0, -1, 2.5, NaN, null, undefined]).paragraphs).toEqual([3, 7]);
    expect(atParagraphs(base, Array.from({ length: 5000 }, (_x, i) => 5000 - i)).paragraphs).toEqual(Array.from({ length: MAX_ISSUE_PARAGRAPHS }, (_x, i) => i + 1));
    expect(Object.keys(atParagraphs(base, [undefined]))).toEqual(Object.keys(base));
    expect(base).not.toHaveProperty('paragraphs');
  });

  it('prezivi granicu workera i zahtjev za izvjestaj, a zajednicki ugovor prema Katedri ga nema', async () => {
    const { result, check, paragraphs } = await analyze(CASES[0]);
    expect(paragraphs?.length).toBeGreaterThan(0);
    expect(structuredClone(result.issues)).toEqual(result.issues);
    const request = JSON.parse(JSON.stringify(buildReportRequest({ headings: [] }, result, 'diplomski')));
    const at = (issues: Issue[]) => issues.find((i) => i.title.startsWith('Razmak prije i poslije odlomka'))?.paragraphs;
    expect(at(request.analysisResult.issues)).toEqual(paragraphs);
    const shared = toSharedLektaResult(result, { analysisId: 'a', rulesetId: 'r', analyzedAt: '2026-01-01T00:00:00Z' });
    expect(JSON.stringify(shared)).not.toContain('"paragraphs"');
    expect(sanitizeAnalyticsEventData(check!.issue)).not.toHaveProperty('paragraphs');
  });
});

it('does not count explicit layout breaks as empty lines', async () => {
  const file = buildDocxFile({paragraphs:[p(TEXT),raw('<w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>'),
    raw('<w:p><w:r><w:lastRenderedPageBreak/></w:r></w:p>'),raw('<w:p/>'),p(TEXT)]}, 'breaks.docx');
  const r = await analyzeFixture(file, {profileId:'fer-zavrsni', profile:resolveProfile('fer-zavrsni')});
  expect(r.details.measurements.structure.emptyParagraphs).toBe(1);
});
