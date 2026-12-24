/**
 * Fixeri koji odlomak nalaze po indeksu analize, uz tekstualni okvir (B7). Tvrdnja: isti rad s okvirom
 * ispred cilja daje BAJTOVNO isti popravak kao rad bez okvira. Radovi su izmisljeni; prazan popis je cisto.
 */
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import type { FixerRequest } from '../../src/repair/apply-fixers';
import { bibliographyRepairableItem, citationBibliographySyncRepairableItem, elementCaptionRepairableItem, legalFootnoteRepairableItem } from '../../src/ui/repair-items';
import { documentXmlOf, wordTextBox, type ApplyFixers } from './heading-enumeration';
import { documentXml, packageDoc, paragraph } from './repair-templates';
import { visibleParagraphs } from './visible-text-contract';

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const STYLES = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
const heading = (text: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const box = (...lines: string[]) => `<w:p><w:r>${wordTextBox(lines.map((line) => paragraph(line)).join(''))}</w:r></w:p>`;
const table = (inner: string) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${inner}</w:tc></w:tr></w:tbl>`;
const rule = (checkId: string, value: unknown) => ({ checkId, status: 'verified', sourceId: 'test', sourcePage: '1', quote: 'izmisljeno pravilo za test', value });

/** Sto stoji ispred rada: `box` su oblici koje popravak ne smije osjetiti. */
export const PREFIXES: Record<string, string> = {
  'okvir s jednim odlomkom': box('Mentor Ivo Ivic'),
  'okvir s dva odlomka': box('Mentor Ivo Ivic', 'Rijeka, 2026.'),
  'okvir u content controlu': `<w:sdt><w:sdtPr><w:id w:val="77"/></w:sdtPr><w:sdtContent>${box('Mentor Ivo Ivic', 'Rijeka', '2026.')}</w:sdtContent></w:sdt>`,
  'prazni odlomci': '<w:p/><w:p></w:p>',
};

export interface FixerCase {
  name: string;
  profile: Record<string, unknown>;
  body: string;
  footnotesXml?: string;
  item: (result: any, profile: any) => any[];
  /** Potvrda korisnika u obrascu stavke. */
  select?: (item: any) => void;
  /** Vidljivi odlomci iza naslovnice nakon popravka, bez okvira. */
  expected: string[];
  /** Dodatna provjera isporucenog XML-a. */
  check?: (xml: string) => string[];
}

const TEXT = 'Izmisljeno tijelo rada koje ostaje obican odlomak (Anic, 2020; Babic, 2019).';
const BABIC = 'Babic, B. (2019). Druga izmisljena knjiga. Zagreb: Izmisljena naklada.';
const CARIC = 'Caric, C. (2021). Treca izmisljena knjiga. Zagreb: Izmisljena naklada.';
const CARIC_TEXT = 'Druga tvrdnja u izmisljenom radu nosi citat (Caric, 2021).';
const SYNC = { mode: 'author-year', allowMissingEntryInsertion: true };
const MARKERS = { mode: 'legal-notes', marker: { convertManualNumbers: true } };
const ANIC = 'Anic, A. (2020). Prva izmisljena knjiga. Zagreb: Izmisljena naklada.';

export const FIXER_CASES: FixerCase[] = [
  {
    name: 'bibliography-repair-fixer',
    profile: { ruleEntries: [rule('bibliography-rules', { sort: 'alphabetical', hangingIndentCm: 1.25 })] },
    body: heading('Uvod') + paragraph(TEXT) + heading('Literatura') + paragraph(BABIC) + paragraph(ANIC),
    item: bibliographyRepairableItem,
    expected: ['Uvod', TEXT, 'Literatura', ANIC, BABIC],
  },
  {
    name: 'citation-bibliography-sync-fixer',
    profile: { citationSyncRules: SYNC, ruleEntries: [rule('citation-sync-rules', SYNC)] },
    body: heading('Uvod') + paragraph(TEXT) + paragraph(CARIC_TEXT) + heading('Literatura') + paragraph(ANIC) + paragraph(BABIC),
    item: citationBibliographySyncRepairableItem,
    select: (item) => { for (const missing of item.citationBibliographySyncForm.missingEntries) Object.assign(missing, { selected: true, text: CARIC }); },
    expected: ['Uvod', TEXT, CARIC_TEXT, 'Literatura', ANIC, BABIC, CARIC],
  },
  {
    // Natpis prve tablice se UMECE ispred upute, pa se uputa ne smije traziti nakon umetanja.
    name: 'element-caption-fixer',
    profile: {},
    body: heading('Uvod') + table(paragraph('Podatak')) + paragraph('Prethodni odlomak bez upute, s brojem 8 usput i jos teksta iza njega.')
      + paragraph('Rezultati su prikazani u Tablici 2 i ondje objasnjeni.') + paragraph('Tablica 2. Izmisljeni podaci') + table(paragraph('Vrijednost')),
    item: elementCaptionRepairableItem,
    select: (item) => { for (const row of [...item.elementCaptionForm.candidates, ...item.elementCaptionForm.references]) row.selected = true; },
    // `visibleParagraphs` ne ispisuje rezultat polja; sam broj provjerava `check`.
    expected: ['Uvod', 'Tablica 1.', 'Podatak', 'Prethodni odlomak bez upute, s brojem 8 usput i jos teksta iza njega.', 'Rezultati su prikazani u Tablici  i ondje objasnjeni.', 'Tablica 2. Izmisljeni podaci', 'Vrijednost'],
    check: (xml) => {
      const linked = [...xml.matchAll(/([^<>]*)<\/w:t><\/w:r><w:hyperlink[\s\S]*?REF (\w+)[\s\S]*?<w:t>([^<]*)<\/w:t>/g)].map((m) => `${m[1]}[${m[3]}]`);
      return JSON.stringify(linked) === JSON.stringify(['Rezultati su prikazani u Tablici [2]']) ? [] : [`upute ${JSON.stringify(linked)}`];
    },
  },
  {
    name: 'legal-footnote-repair-fixer',
    profile: { citationMode: 'legal-notes', legalFootnoteRepairRules: MARKERS, ruleEntries: [rule('legal-footnote-repair-rules', MARKERS)] },
    body: `${heading('Uvod')}<w:p><w:r><w:t>Tvrdnja iz zakona</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>1</w:t></w:r><w:r><w:t> i nastavak.</w:t></w:r></w:p>`,
    footnotesXml: '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:r><w:t>Zakon o izmisljenim odnosima, Narodne novine, br. 1/2020, cl. 5.</w:t></w:r></w:p></w:footnote></w:footnotes>',
    item: legalFootnoteRepairableItem,
    select: (item) => { for (const marker of item.legalFootnoteRepairForm.markers) marker.selected = true; },
    // Rucni broj postaje prava oznaka fusnote, sto je izricito potvrdjena promjena.
    expected: ['Uvod', 'Tvrdnja iz zakona i nastavak.'],
    check: (xml) => (/zakona<\/w:t><\/w:r><w:r>(?:(?!<\/w:r>)[\s\S])*<w:footnoteReference w:id="1"\/>/.test(xml) ? [] : ['oznaka fusnote nije na mjestu broja']),
  },
];

const COVER = paragraph('Naslovnica izmisljenog rada');
const buildDocx = (c: FixerCase, prefix: string) =>
  packageDoc({ documentXml: documentXml(COVER + prefix + c.body), stylesXml: STYLES, ...(c.footnotesXml ? { footnotesXml: c.footnotesXml } : {}) });

export async function fixerRequest(c: FixerCase, prefix: string): Promise<{ bytes: Uint8Array; request: FixerRequest | null }> {
  const bytes = await buildDocx(c, prefix);
  const profile = { ...(resolveProfile('riteh-zavrsni') as object), citationMode: 'author-year', ...c.profile };
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx', { type: MIME }), { profileId: 'riteh-zavrsni', profile } as never);
  const item = c.item(result, profile)[0];
  if (!item) return { bytes, request: null };
  c.select?.(item);
  const form = Object.values(item).find((value: any) => typeof value?.buildParams === 'function') as any;
  return { bytes, request: { ruleId: item.ruleId, fixerId: item.fixerId, params: form.buildParams(form) } as FixerRequest };
}

export async function boxFixerProblems(applyFixers: ApplyFixers, c: FixerCase): Promise<string[]> {
  const problems: string[] = [];
  let reference = '';
  for (const [prefixName, prefix] of [['bez okvira', ''], ...Object.entries(PREFIXES)]) {
    const say = (text: string) => problems.push(`${c.name}, ${prefixName}: ${text}`);
    const { bytes, request } = await fixerRequest(c, prefix);
    if (!request) { say('stavka nije ponudjena'); continue; }
    const once = await applyFixers(bytes, [request]);
    if ((once.integrityFailure ?? null) !== null) say('integritet paketa odbijen');
    if (!once.changelog.length) { say(`nije primijenjeno (${once.skippedReasons?.[request.ruleId] ?? 'bez razloga'})`); continue; }
    const xml = await documentXmlOf(once.docxBytes);
    if (!prefix) {
      reference = xml;
      const visible = visibleParagraphs(xml).slice(1);
      if (JSON.stringify(visible) !== JSON.stringify(c.expected)) say(`vidljivi tekst ${JSON.stringify(visible)}`);
      problems.push(...(c.check?.(xml) ?? []).map((text) => `${c.name}, ${prefixName}: ${text}`));
    } else if (xml.split(prefix).length !== 2 || xml.replace(prefix, '') !== reference) say('popravak nije isti kao bez okvira');
    // Rezultat polja REF je uvijek broj; slovo bi Word pri osvjezavanju zamijenio brojem.
    if ([...xml.matchAll(/ REF [\s\S]*?<w:t>([^<]*)<\/w:t>/g)].some((m) => !/^\d+(?:\.\d+)*$/.test(m[1]))) say('polje nije na broju');
    const again = await applyFixers(once.docxBytes, [request]);
    if (again.changelog.length || (await documentXmlOf(again.docxBytes)) !== xml) say('drugi prolaz nije no-op');
  }
  return problems;
}

/** Zahtjev bez umetanja natpisa: indeksi ostaju isti, pa ponovljeni zahtjev pogadja istu, vec povezanu uputu. */
export async function relinkProblems(applyFixers: ApplyFixers): Promise<string[]> {
  const base = FIXER_CASES.find((c) => c.name === 'element-caption-fixer')!;
  const body = heading('Uvod') + paragraph('Tablica 1. Izmisljeni podaci') + table(paragraph('Podatak')) + '<w:p><w:r><w:rPr><w:b/></w:rPr><w:tab/></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>Rezultati su u Tablici 1.</w:t></w:r></w:p>';
  const { bytes, request } = await fixerRequest({ ...base, body }, '');
  const once = await applyFixers(bytes, [request!]);
  const xml = await documentXmlOf(once.docxBytes);
  if (xml.split(' REF ').length !== 2) return ['uputa nije povezana'];
  if (!xml.includes('<w:r><w:rPr><w:b/></w:rPr><w:tab/></w:r>')) return ['susjedni tabulator je nestao'];
  const again = await applyFixers(once.docxBytes, [request!]);
  return (await documentXmlOf(again.docxBytes)) === xml ? [] : ['uputa je umotana dvaput'];
}
