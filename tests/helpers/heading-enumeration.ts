/**
 * B7 (corpus-0052): indeks naslova iz analize i indeks popravka moraju oznacavati ISTI odlomak.
 *
 * Pravi put kao u aplikaciji: analiza, zahtjev, `applyFixers`, ponovna analiza, drugi `applyFixers`.
 * Radovi su izmisljeni. Popis problema; prazan je cisto.
 */
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import { headingStructureRepairableItem } from '../../src/ui/repair-items';
import type { FixerRequest } from '../../src/repair/apply-fixers';
import { bodyParagraphs, parseXml, paragraphText } from '../../src/docx/parser';
import { anchorTextOfXml, normalizeAnchorText } from '../../src/repair/anchor-text';
import { readZip } from '../../src/repair/zip-codec';
import { documentXml, packageDoc, paragraph } from './repair-templates';
import { visibleParagraphs } from './visible-text-contract';

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const NS = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const PROFILE = 'riteh-zavrsni';
const HEADING_RULE = 'heading-structure-universal';

interface EnumerationResult {
  docxBytes: Uint8Array;
  changelog: Array<{ fixerId: string }>;
  integrityFailure?: unknown;
  skippedReasons?: Record<string, string>;
}
export type ApplyFixers = (bytes: Uint8Array, requests: FixerRequest[]) => Promise<EnumerationResult>;

const vml = (inner: string) => `<w:pict><v:shape><v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict>`;
const choice = (inner: string) => `<mc:Choice Requires="wps"><w:drawing><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx></w:drawing></mc:Choice>`;
const fallback = (inner: string) => `<mc:Fallback>${vml(inner)}</mc:Fallback>`;
/** Okvir kakav Word pise po zadanom: isti sadrzaj dvaput, DrawingML i VML. */
export const wordTextBox = (inner: string) => `<mc:AlternateContent ${NS}>${choice(inner)}${fallback(inner)}</mc:AlternateContent>`;
const boxParagraph = (inner: string) => `<w:p><w:r>${wordTextBox(inner)}</w:r></w:p>`;
const table = (...cells: string[]) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>${cells.map((c) => `<w:tr><w:tc><w:tcPr/>${c}</w:tc></w:tr>`).join('')}</w:tbl>`;
const sdt = (inner: string) => `<w:sdt><w:sdtPr><w:id w:val="77"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
const EMPTY = '<w:p/><w:p><w:pPr><w:jc w:val="center"/></w:pPr></w:p>';
const bold = (text: string) => `<w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>${text}</w:t></w:r></w:p>`;

const HEADINGS = ['1. UVOD U TEMU', '1.1. Izmisljena metodologija', '2. RASPRAVA O REZULTATIMA'];
const BODY = `${bold(HEADINGS[0])}${paragraph('Izmisljeno tijelo prvoga poglavlja koje nije naslov i mora ostati obican odlomak.')}`
  + `${bold(HEADINGS[1])}${paragraph('Izmisljeno tijelo drugoga poglavlja koje nije naslov i mora ostati obican odlomak.')}`
  + `${bold(HEADINGS[2])}${paragraph('Izmisljeno tijelo trecega poglavlja koje nije naslov i mora ostati obican odlomak.')}`;
const COVER_LINES = paragraph('Sveuciliste u Izmisljenom Gradu') + paragraph('Ana Anic');

export interface EnumerationCase { name: string; body: string; headings: string[] }

export const ENUMERATION_CASES: EnumerationCase[] = [
  { name: 'naslovnica u tablici', body: table(COVER_LINES, paragraph('Mentor Ivo Ivic')) + BODY, headings: HEADINGS },
  { name: 'okvir s VML zamjenom', body: boxParagraph(COVER_LINES) + BODY, headings: HEADINGS },
  { name: 'content control', body: sdt(COVER_LINES) + BODY, headings: HEADINGS },
  {
    name: 'naslovnica u tablici, okvir, content control i prazni odlomci',
    body: table(COVER_LINES, boxParagraph(paragraph('Zavrsni rad') + EMPTY)) + EMPTY + sdt(boxParagraph(paragraph('Rijeka, 2026.'))) + EMPTY + BODY,
    headings: HEADINGS,
  },
  {
    name: 'okvir izmedju dva naslova',
    body: BODY + boxParagraph(table(paragraph('Biljeska uz margini'))) + bold('3. ZAKLJUCAK RADA') + paragraph('Zavrsno tijelo izmisljenog rada.'),
    headings: [...HEADINGS, '3. ZAKLJUCAK RADA'],
  },
  {
    name: 'naslov koji sam sidri okvir',
    body: `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">1. POVIJESNI </w:t></w:r><w:r>${wordTextBox(paragraph('Biljeska u okviru'))}</w:r><w:r><w:rPr><w:b/></w:rPr><w:t>PREGLED TEME</w:t></w:r></w:p>${paragraph('Izmisljeno tijelo koje ostaje obicno.')}`,
    headings: ['1. POVIJESNI PREGLED TEME'],
  },
  // Bez `mc:Choice` je VML jedini zapis okvira: analiza ga cita, pa ga i popravak mora brojati.
  { name: 'VML zamjena bez mc:Choice', body: `<w:p><w:r><mc:AlternateContent ${NS}>${fallback(COVER_LINES)}</mc:AlternateContent></w:r></w:p>` + BODY, headings: HEADINGS },
];

const STYLES = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';

export const buildEnumerationDocx = (body: string): Promise<Uint8Array> => packageDoc({ documentXml: documentXml(body), stylesXml: STYLES });

export async function documentXmlOf(bytes: Uint8Array): Promise<string> {
  const part = (await readZip(bytes)).find((entry) => entry.name === 'word/document.xml');
  if (!part) throw new Error('nema word/document.xml');
  return new TextDecoder().decode(part.data);
}

/** Zahtjev za naslove kakav klijent gradi iz stvarne analize. */
export async function headingRequest(bytes: Uint8Array): Promise<FixerRequest | null> {
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx', { type: MIME }), { profileId: PROFILE } as never);
  const item = headingStructureRepairableItem(result, resolveProfile(PROFILE))[0];
  if (!item || !item.violated) return null;
  return { ruleId: HEADING_RULE, fixerId: 'heading-style-fixer', params: item.params } as FixerRequest;
}

/** Tekst SVIH odlomaka (i onih u `mc:Fallback`) koji nose stil naslova, redom. */
export function styledHeadings(xml: string): string[] {
  const doc = parseXml(xml) as unknown as { getElementsByTagName(tag: string): Iterable<Element> };
  return [...doc.getElementsByTagName('w:p')]
    .filter((p) => [...(p.childNodes as unknown as Iterable<Element>)]
      .filter((child) => child.nodeName === 'w:pPr')
      .some((pPr) => [...(pPr.childNodes as unknown as Iterable<Element>)].some((node) => node.nodeName === 'w:pStyle' && /^Heading\d$/.test(node.getAttribute('w:val') ?? ''))))
    .map((p) => paragraphText(p).trim());
}

/** Popis problema za jedan scenarij; prazan je cisto. */
export async function headingEnumerationProblems(applyFixers: ApplyFixers, c: EnumerationCase): Promise<string[]> {
  const problems: string[] = [];
  const say = (text: string) => problems.push(`${c.name}: ${text}`);
  const input = await buildEnumerationDocx(c.body);
  const request = await headingRequest(input);
  const targets = (request?.params as { targets?: Array<{ anchorText?: string }> } | undefined)?.targets ?? [];
  if (!request || JSON.stringify(targets.map((t) => t.anchorText)) !== JSON.stringify(c.headings)) {
    say(`scenarij ne gradi ocekivani zahtjev ${JSON.stringify(targets.map((t) => t.anchorText))}`);
    return problems;
  }
  const beforeXml = await documentXmlOf(input);
  const once = await applyFixers(input, [request]);
  if ((once.integrityFailure ?? null) !== null) say('integritet paketa odbijen');
  if (!once.changelog.some((entry) => entry.fixerId === 'heading-style-fixer')) say(`naslovi nisu popravljeni (${once.skippedReasons?.[HEADING_RULE] ?? 'bez razloga'})`);
  const afterXml = await documentXmlOf(once.docxBytes);
  const styled = styledHeadings(afterXml);
  if (JSON.stringify(styled) !== JSON.stringify(c.headings)) say(`stil naslova nose ${JSON.stringify(styled)}`);
  if (JSON.stringify(visibleParagraphs(afterXml)) !== JSON.stringify(visibleParagraphs(beforeXml))) say('vidljivi tekst je promijenjen');
  const boxes = (xml: string) => (xml.match(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g) ?? []).join('');
  if (boxes(afterXml) !== boxes(beforeXml)) say('sadrzaj okvira je promijenjen');

  const again = await applyFixers(once.docxBytes, [request]);
  if (again.changelog.length || (await documentXmlOf(again.docxBytes)) !== afterXml) say('drugi prolaz istog zahtjeva nije no-op');
  const fresh = await headingRequest(once.docxBytes);
  if (fresh) say('ponovna analiza opet nudi iste naslove');
  return problems;
}

/** Razlike izmedju enumeracije popravka i parserovih odlomaka (tekst redom); prazan je cisto. */
export function parityProblems(
  enumerate: (xml: string) => Array<{ start: number; end: number; ownXml: string }>,
  name: string,
  xml: string,
): string[] {
  const analysis = bodyParagraphs(parseXml(xml)).map((p) => normalizeAnchorText(paragraphText(p)));
  const repair = enumerate(xml);
  if (repair.length !== analysis.length) return [`${name}: analiza broji ${analysis.length}, popravak ${repair.length} odlomaka`];
  // Tekst formule (`m:t`) analiza cita, a zajednicki izvlakac sidra ne; to je zaseban nalaz (B7), ne brojanje.
  const at = repair.findIndex((p, i) => !p.ownXml.includes('<m:t') && anchorTextOfXml(p.ownXml) !== analysis[i]);
  return at < 0 ? [] : [`${name}: odlomak ${at + 1} se razilazi`];
}

const mc = (inner: string) => `<w:p><w:r><mc:AlternateContent ${NS}>${inner}</mc:AlternateContent></w:r></w:p>`;
/** Oblici koje stvarni parser cita drukcije od brojanja oznaka. */
export const PARITY_BODIES: Array<{ name: string; body: string }> = [
  ...ENUMERATION_CASES,
  { name: 'mc:Fallback ispred mc:Choice', body: mc(fallback(COVER_LINES) + choice(COVER_LINES)) + BODY },
  { name: 'okvir u okviru', body: boxParagraph(paragraph('Vanjski') + boxParagraph(paragraph('Unutarnji'))) + BODY },
  { name: 'zamjena bez izbora unutar potisnute zamjene', body: mc(choice(paragraph('Izbor')) + fallback(mc(fallback(paragraph('Duboko'))))) + BODY },
  { name: 'dvije vrste zamjene u istom dokumentu', body: boxParagraph(COVER_LINES) + mc(fallback(COVER_LINES)) + BODY },
  { name: 'komentar i CDATA s oznakom odlomka', body: `<!-- <w:p><mc:Fallback> --><w:p><w:r><w:instrText><![CDATA[<w:p>]]></w:instrText></w:r></w:p>${BODY}` },
  { name: 'tabulator, prijelom i samozatvoreni odlomak', body: `<w:p/><w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>1.</w:t><w:tab/><w:t>Prvi</w:t><w:br/><w:t>redak</w:t></w:r></w:p>${BODY}` },
];
export const parityXml = (body: string): string => documentXml(body);
