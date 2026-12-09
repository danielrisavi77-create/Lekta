/**
 * Ugovor vidljivog teksta za hrvatski tehnicko-tipografski cistac (audit placenog popravka,
 * 2026-12-09). Popravak FORME smije mijenjati razmake; znakove mijenja samo uz izricit odabir
 * korisnika, a zasticene oblike (decimalni zarez, Vancouver, kratice, inicijali, domene,
 * ekstenzije, oznake, sadrzaj, naslovnica, kod) ne dira nikad.
 *
 * Helper vraca POPIS PROBLEMA nad tablicom scenarija (prazan je cisto), a ovisnosti prima izvana,
 * pa ga mutacije u `tests/gate-mutations-repair-tipografija.test.ts` vrte s mutiranim izvorom.
 */
import type { TypographyStructure, TypographyAnalysisOptions } from '../../src/analysis/typography-structure';
import type { DocxXmlParts, FixerOutput } from '../../src/repair/fixers';

export interface TypographyContractDeps {
  analyzeTypographyStructure: (documentXml: string, options?: TypographyAnalysisOptions) => TypographyStructure;
  croatianTypographyFixer: (parts: DocxXmlParts, params: any) => FixerOutput;
  /** Graditelj stavke iz sucelja: on odreduje ZADANI odabir. */
  croatianTypographyRepairableItem: (result: any) => Array<{ params: any; croatianTypographyForm?: any }>;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** Jednostavan odlomak s jednim runom; `\t` i `\n` u tekstu postaju `<w:tab/>` i `<w:br/>`. */
export function para(text: string, pPr = '', rPr = ''): string {
  const runs = text.split(/(\t|\n)/).filter((piece) => piece !== '').map((piece) => {
    if (piece === '\t') return `<w:r>${rPr}<w:tab/></w:r>`;
    if (piece === '\n') return `<w:r>${rPr}<w:br/></w:r>`;
    const escaped = piece.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<w:r>${rPr}<w:t xml:space="preserve">${escaped}</w:t></w:r>`;
  });
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs.join('')}</w:p>`;
}

export function docXml(paragraphs: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${paragraphs.join('')}<w:sectPr/></w:body></w:document>`;
}

const STYLES = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

/** Vidljivi tekst izravnih body odlomaka: spojeni `w:t`, tabulator kao `\t`, rucni prijelom kao `\n`. */
export function visibleBodyTexts(documentXml: string): string[] {
  const out: string[] = [];
  for (const match of documentXml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const inner = match[1].replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/g, '');
    let text = '';
    for (const token of inner.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>/g)) {
      if (token[0].startsWith('<w:tab')) text += '\t';
      else if (token[0].startsWith('<w:br')) text += '\n';
      else text += token[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    out.push(text);
  }
  return out;
}

type Selection = 'zadano' | 'sve';

function paramsFor(deps: TypographyContractDeps, documentXml: string, selection: Selection, options?: TypographyAnalysisOptions): any | null {
  const structure = deps.analyzeTypographyStructure(documentXml, options);
  const items = deps.croatianTypographyRepairableItem({ details: { typographyStructure: structure } });
  const item = items[0];
  if (!item) return null;
  if (selection === 'zadano') return item.params;
  const form = item.croatianTypographyForm;
  const all = { ...form, categories: form.categories.map((c: any) => ({ ...c, selected: true })), occurrences: form.occurrences.map((o: any) => ({ ...o, selected: true })) };
  return form.buildParams(all);
}

/** Jedan prolaz: analiza, odabir (zadani ili sve), primjena stvarnim fixerom. */
export function applyOnce(deps: TypographyContractDeps, documentXml: string, selection: Selection, options?: TypographyAnalysisOptions): { xml: string; operations: number } {
  const params = paramsFor(deps, documentXml, selection, options);
  if (!params || !params.operations?.length) return { xml: documentXml, operations: 0 };
  const out = deps.croatianTypographyFixer({ documentXml, stylesXml: STYLES }, params);
  return { xml: out.parts.documentXml, operations: out.applied ? params.operations.length : 0 };
}

export interface TypographyScenario {
  name: string;
  paragraphs: string[];
  options?: TypographyAnalysisOptions;
  /** Ocekivani vidljivi tekst nakon ZADANOG odabira; izostavljeno znaci "nepromijenjen". */
  zadano?: string[];
  /** Ocekivani vidljivi tekst kad korisnik odabere SVE ponudeno; izostavljeno znaci "nepromijenjen". */
  sve?: string[];
}

const TOC_TAB = '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9061"/></w:tabs>';

/**
 * Tablica scenarija. Zasticeni oblici su izmjereni na stvarnom korpusu (audit nad d340aca9):
 * 193 decimalna zareza u 24 od 87 radova, Vancouver zapis, kratice, inicijali, domene, ekstenzije,
 * `<!DOCTYPE`, 418 tabulatora i prijeloma u 31 radu (sadrzaj, numerirani naslovi, naslovnica, kod).
 */
export const TYPOGRAPHY_SCENARIOS: TypographyScenario[] = [
  { name: 'decimalni zarez', paragraphs: [para('Vrijednost je porasla za 1,5 posto.')] },
  { name: 'Vancouver zapis', paragraphs: [para('Horvat A. Naslov. Lijec Vjesn. 2019;24(2):100-5.')] },
  {
    name: 'decimalna tocka u zarez bez razbijanja',
    paragraphs: [para('Vrijednost je porasla za 1.5 posto.')],
    options: { rules: { decimalSeparator: ',' }, profileRulesVerified: true },
    sve: ['Vrijednost je porasla za 1,5 posto.'],
  },
  { name: 'kratica d.o.o.', paragraphs: [para('Tvrtka Primjer d.o.o. posluje u Zagrebu.')] },
  { name: 'kratica n.d.', paragraphs: [para('Navedeno prema (Horvat, n.d.) i drugima.')] },
  { name: 'inicijali', paragraphs: [para('Autor je I.B. Horvat iz Splita.')] },
  { name: 'domena', paragraphs: [para('Podaci su sa stranice Cancer-Pain.org i drugih.')] },
  { name: 'ekstenzija', paragraphs: [para('Datoteku rad.docx predaj na vrijeme.')] },
  { name: 'oznaka DOCTYPE', paragraphs: [para('Datoteka pocinje s <!DOCTYPE html> zaglavljem.')] },
  { name: 'razmak ispred ekstenzije', paragraphs: [para('Spremi rad u .doc ili .pdf formatu.')] },
  { name: 'niz od pet tocaka', paragraphs: [para('Popuni crtu..... i potpisi.')] },
  { name: 'tabulator u stilu sadrzaja', paragraphs: [para('Uvod\t3', '<w:pStyle w:val="TOC1"/>')] },
  { name: 'tabulator u rucnom sadrzaju', paragraphs: [para('Sadržaj'), para('1. Uvod\t3'), para('2. Metode\t7')] },
  { name: 'tabulator u numeriranom naslovu', paragraphs: [para('1.\tUvod', '<w:pStyle w:val="Heading1"/>')] },
  { name: 'tabulator uz tab-stop', paragraphs: [para('Mentor:\tStudent:', TOC_TAB)] },
  {
    name: 'prijelom na naslovnici',
    paragraphs: [
      para('Sveučilište u Zagrebu\nFakultet političkih znanosti', '<w:jc w:val="center"/>'),
      para('Ime Prezime\nZavršni rad'),
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
      para('Uvod u rad koji slijedi.'),
    ],
  },
  { name: 'kod', paragraphs: [para('int a,b;\tif(x.Count)return;', '<w:pStyle w:val="Code"/>')] },
  { name: 'kod u monospace fontu', paragraphs: [para('var x=a,b;\tcall(y.Value);', '', '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr>')] },
  // Pozitivne kontrole: pravila i dalje rade tamo gdje smiju.
  {
    name: 'razmaci se popravljaju po zadanom',
    paragraphs: [para('Ovo  je tekst,bez razmaka. Kraj rečenice.Sljedeća rečenica , ovdje.')],
    zadano: ['Ovo je tekst, bez razmaka. Kraj rečenice. Sljedeća rečenica, ovdje.'],
    sve: ['Ovo je tekst, bez razmaka. Kraj rečenice. Sljedeća rečenica, ovdje.'],
  },
  {
    name: 'znakovi se mijenjaju samo uz izricit odabir',
    paragraphs: [para('Čekaj... Zašto??')],
    sve: ['Čekaj… Zašto?'],
  },
  {
    name: 'tabulator u obicnom odlomku samo uz izricit odabir',
    paragraphs: [para('Prva riječ\tdruga riječ u rečenici.')],
    sve: ['Prva riječ druga riječ u rečenici.'],
  },
];

/**
 * Problemi ugovora nad tablicom. Za svaki scenarij: zadani odabir i odabir svega daju tocno
 * ocekivani tekst, a DRUGI prolaz nakon ponovne analize je no-op (fiksna tocka).
 */
export function typographyContractProblems(deps: TypographyContractDeps, scenarios: TypographyScenario[] = TYPOGRAPHY_SCENARIOS): string[] {
  const problems: string[] = [];
  for (const scenario of scenarios) {
    const xml = docXml(scenario.paragraphs);
    const original = visibleBodyTexts(xml);
    // Izravan signal analize, neovisan o drugoj brani u graditelju stavke: `high` samo za razmak.
    const highCharacter = deps.analyzeTypographyStructure(xml, scenario.options).occurrences
      .filter((occurrence) => occurrence.confidence === 'high' && !['multiple-spaces', 'punctuation-spacing', 'missing-space-after-punctuation'].includes(occurrence.category))
      .map((occurrence) => occurrence.category);
    if (highCharacter.length) problems.push(`${scenario.name}: high za kategoriju koja mijenja znakove (${[...new Set(highCharacter)].join(', ')})`);
    for (const selection of ['zadano', 'sve'] as const) {
      const expected = scenario[selection] ?? original;
      const first = applyOnce(deps, xml, selection, scenario.options);
      const got = visibleBodyTexts(first.xml);
      if (JSON.stringify(got) !== JSON.stringify(expected)) {
        problems.push(`${scenario.name} (${selection}): ocekivano ${JSON.stringify(expected)}, dobiveno ${JSON.stringify(got)}`);
        continue;
      }
      const second = applyOnce(deps, first.xml, selection, scenario.options);
      if (second.operations > 0 || second.xml !== first.xml) {
        problems.push(`${scenario.name} (${selection}): drugi prolaz nije no-op (${JSON.stringify(visibleBodyTexts(second.xml))})`);
      }
    }
  }
  return problems;
}

const ALL_CATEGORIES = [
  'multiple-spaces', 'punctuation-spacing', 'missing-space-after-punctuation', 'quotation-marks',
  'dash-consistency', 'ellipsis', 'nonbreaking-spaces', 'decimal-comma', 'percent-format',
  'date-format', 'nested-quotes', 'ordinal-numbers', 'number-unit-spacing', 'abbreviation-consistency',
  'repeated-punctuation', 'text-tabs', 'manual-line-breaks',
] as const;
const WHITESPACE_ONLY = new Set(['multiple-spaces', 'punctuation-spacing', 'missing-space-after-punctuation']);

/**
 * Druga brana u sucelju: i kad rezultat analize (npr. zastario iz predmemorije ili starije verzije
 * workera) oznaci kategoriju koja mijenja znakove kao `high`, graditelj stavke je NE predodabire.
 * Vraca popis predodabranih kategorija koje mijenjaju znakove; prazan je cisto.
 */
export function typographyPreselectionProblems(build: TypographyContractDeps['croatianTypographyRepairableItem']): string[] {
  const occurrences = ALL_CATEGORIES.map((category, index) => ({
    id: `typo-${index}`, category, paragraphIndex: 1, textNodeIndex: 0, start: index, end: index + 1,
    rawText: 'x', proposedText: 'y', confidence: 'high', evidence: [], anchorFingerprint: 'typo-0', safe: true,
  }));
  const item = build({ details: { typographyStructure: { occurrences, summary: { text: '' } } } })[0];
  if (!item) return ['stavka nije izgradena'];
  const problems: string[] = [];
  const selected = new Set<string>((item.params?.operations ?? []).map((operation: any) => String(operation.category)));
  for (const category of ALL_CATEGORIES) {
    if (!WHITESPACE_ONLY.has(category) && selected.has(category)) problems.push(`${category}: predodabrano iako mijenja znakove`);
    if (WHITESPACE_ONLY.has(category) && !selected.has(category)) problems.push(`${category}: razmak nije predodabran`);
  }
  if ((item as any).requiresConfirmation !== true) problems.push('stavka ne trazi potvrdu');
  return problems;
}

/**
 * Mentorova iznimka u graditelju stavki (nalaz 5 audita): slozeni profil s mentorovim vrijednostima
 * i fakultetska pravila s drugim vrijednostima. Popravak mora ciljati mentorovu vrijednost.
 */
export type BuildRepairableItems = (checks: any[], profile: any, entries: any[], opts?: { includeNonViolated?: boolean }) => Array<{ ruleId: string; params: any }>;

export const MENTOR_PROFILE = {
  font: ['Arial'], size: [11], spacing: 1, margins: { top: 3, right: 3, bottom: 3, left: 3 }, marginsMinimum: true,
  selection: { mentorOverride: true },
};

export const FACULTY_ENTRIES = [
  { ruleId: 'f--font', checkId: 'font', fixerId: 'font-fixer', value: ['Times New Roman'], status: 'verified', autoFixable: true },
  { ruleId: 'f--size', checkId: 'font-size', fixerId: 'font-size-fixer', value: [12], status: 'verified', autoFixable: true },
  { ruleId: 'f--spacing', checkId: 'line-spacing', fixerId: 'line-spacing-fixer', value: 1.5, status: 'verified', autoFixable: true },
  { ruleId: 'f--margins', checkId: 'margins', fixerId: 'margin-fixer', value: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 }, status: 'verified', autoFixable: true },
];

export function mentorOverrideProblems(build: BuildRepairableItems): string[] {
  const items = build([], MENTOR_PROFILE, FACULTY_ENTRIES, { includeNonViolated: true });
  const byRule = new Map(items.map((item) => [item.ruleId, item.params]));
  const expect: Array<[string, (p: any) => boolean, string]> = [
    ['f--font', (p) => p?.fontName === 'Arial', 'font Arial'],
    ['f--size', (p) => p?.fontSizePt === 11, 'velicina 11'],
    ['f--spacing', (p) => p?.multiplier === 1, 'prored 1'],
    ['f--margins', (p) => p?.top === 3 && p?.left === 3 && p?.minimum === undefined, 'margine tocno 3'],
  ];
  return expect.filter(([rule, ok]) => !ok(byRule.get(rule))).map(([rule, _ok, label]) => `${rule}: ocekivano ${label}, dobiveno ${JSON.stringify(byRule.get(rule) ?? null)}`);
}
