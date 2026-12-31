/**
 * Drugi krug dorade popravka (2026-12-09), nalazi pregleda PR-a #441. Svaka funkcija vraca popis
 * problema; prazan je cisto. Koriste ih jedinicni test (`tests/repair-dorada2.test.ts`, baseline)
 * i `tests/gate-mutations-repair-dorada2.test.ts` (mutant mora dati tocan popis).
 *
 *   1. puni lanac na `manual-toc.docx`: drugi prolaz (nova analiza, novi zadani zahtjevi) je no-op;
 *   2. `bibliography-repair-fixer` spaja atribute postojecih `w:spacing` i `w:ind`;
 *   3. "u .pdf formatu" (run razbijen iza tocke) ne postaje "u.pdf formatu", ni u analizi ni u fixeru;
 *   4. prazni odlomci i sidra izmedju plutajucih okvira: ne brisu se i ne mijenjaju visinu.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import { buildAllRepairableItems } from '../../src/ui/repair-item-assembly';
import { confirmedRepairRequests } from './confirmed-repair-requests';
import { ensureRepairMapHeavy, repairEntriesFor } from '../../src/profiles/profile-runtime-maps';
import { extractBodyParagraphs } from '../../src/analysis/typography-structure';
import { readZip, writeZip } from '../../src/repair/zip-codec';
import type { FixerRequest } from '../../src/repair/apply-fixers';
import type { DocxXmlParts, FixerOutput } from '../../src/repair/fixers';
import type { BibliographyRepairParams } from '../../src/repair/bibliography-repair-fixer';
import type { CroatianTypographyParams } from '../../src/repair/croatian-typography-fixer';
import type { analyzeTypographyStructure } from '../../src/analysis/typography-structure';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const doc = (body: string) => `<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`;

type ApplyFixers = (bytes: Uint8Array, requests: FixerRequest[]) => Promise<{ docxBytes: Uint8Array; changelog: Array<{ fixerId: string }>; integrityFailure?: unknown }>;

// --- 1. Idempotencija punog lanca --------------------------------------------------------------

async function requestsFor(bytes: Uint8Array, profileId: string, name: string): Promise<FixerRequest[]> {
  const result: any = await analyzeFixture(new File([bytes], name, { type: MIME }), { profileId } as never);
  const items = buildAllRepairableItems({ result, profile: resolveProfile(profileId), entries: repairEntriesFor(profileId), titleTemplate: null } as never);
  return confirmedRepairRequests(items, ['toc-field-fixer', 'field-integrity-fixer']);
}

const FULL_CHAIN_CASES = [
  { fixture: 'tests/fixtures/docx-word/manual-toc.docx', profileId: 'fpzg-politologija-zavrsni' },
] as const;

/** Dva prolaza kao u aplikaciji; drugi se izvodi iz analize popravljenog dokumenta i mora biti no-op. */
export async function fullChainSecondPassProblems(applyFixers: ApplyFixers): Promise<string[]> {
  await ensureRepairMapHeavy();
  const problems: string[] = [];
  for (const c of FULL_CHAIN_CASES) {
    const name = c.fixture.split('/').pop()!;
    const bytes = new Uint8Array(readFileSync(join(ROOT, c.fixture)));
    const once = await applyFixers(bytes, await requestsFor(bytes, c.profileId, name));
    if (once.integrityFailure) problems.push(`${name}: prvi prolaz pao na integritetu`);
    if (!once.changelog.some((e) => e.fixerId === 'toc-field-fixer')) problems.push(`${name}: prvi prolaz nije umetnuo TOC polje (scenarij ne pokrece slucaj)`);
    const twice = await applyFixers(once.docxBytes, await requestsFor(once.docxBytes, c.profileId, `r-${name}`));
    if (twice.changelog.length) problems.push(`${name}: drugi prolaz mijenja: ${twice.changelog.map((e) => e.fixerId).join(', ')}`);
  }
  return problems;
}

// --- 2. bibliography-repair-fixer spaja atribute -------------------------------------------------

type BibliographyFixer = (parts: DocxXmlParts, params: BibliographyRepairParams) => FixerOutput;
type Fingerprint = (indices: number[], text: string) => string;

const BIB_TEXT = 'Horvat, I. (2020). Naslov knjige. Zagreb: Naklada.';
const BIB_CASES: Array<{ name: string; pPr: string; options: NonNullable<BibliographyRepairParams['options']>; spacing: string; ind: string }> = [
  {
    name: 'prored i lijeva uvlaka ostaju uz visecu uvlaku i razmak',
    pPr: '<w:spacing w:after="0" w:line="480" w:lineRule="auto"/><w:ind w:left="709" w:firstLine="0"/><w:jc w:val="both"/>',
    options: { hangingIndentTwips: 709, afterTwentieths: 120 },
    spacing: '<w:spacing w:after="120" w:line="480" w:lineRule="auto"/>',
    ind: '<w:ind w:left="709" w:hanging="709"/>',
  },
  {
    name: 'atributi koji nadjacavaju trazenu vrijednost se uklanjaju',
    pPr: '<w:spacing w:beforeLines="50" w:before="100" w:beforeAutospacing="1" w:line="360" w:lineRule="auto"/><w:ind w:start="567" w:hangingChars="200" w:hanging="400"/>',
    options: { hangingIndentTwips: 567, beforeTwentieths: 0 },
    spacing: '<w:spacing w:before="0" w:line="360" w:lineRule="auto"/>',
    ind: '<w:ind w:start="567" w:hanging="567"/>',
  },
];

const directChild = (xml: string, name: string) => xml.match(new RegExp(`<w:pPr\\b[^>]*>[\\s\\S]*?(<w:${name}\\b[^>]*/>)`))?.[1] ?? null;

export function bibliographyMergeProblems(fixer: BibliographyFixer, fingerprint: Fingerprint): string[] {
  const problems: string[] = [];
  for (const c of BIB_CASES) {
    const parts: DocxXmlParts = { documentXml: doc(`<w:p><w:r><w:t>Literatura</w:t></w:r></w:p><w:p><w:pPr>${c.pPr}</w:pPr><w:r><w:t>${BIB_TEXT}</w:t></w:r></w:p>`), stylesXml: '' };
    const params: BibliographyRepairParams = { version: 1, entries: [{ id: 'x', paragraphIndices: [2], anchorFingerprint: fingerprint([2], BIB_TEXT), normalizeText: true }], options: c.options };
    const first = fixer(parts, params);
    if (!first.applied) { problems.push(`${c.name}: nije primijenjeno (${first.reason})`); continue; }
    const entry = extractBodyParagraphs(first.parts.documentXml)[1]?.xml ?? '';
    const spacing = directChild(entry, 'spacing');
    const ind = directChild(entry, 'ind');
    if (spacing !== c.spacing) problems.push(`${c.name}: w:spacing ${spacing}`);
    if (ind !== c.ind) problems.push(`${c.name}: w:ind ${ind}`);
    const second = fixer(first.parts, params);
    if (second.applied || second.parts.documentXml !== first.parts.documentXml) problems.push(`${c.name}: drugi prolaz nije no-op`);
  }
  return problems;
}

// --- 3. "u .pdf formatu" ------------------------------------------------------------------------

type AnalyzeTypography = typeof analyzeTypographyStructure;
type TypographyFixer = (parts: DocxXmlParts, params: CroatianTypographyParams) => FixerOutput;

const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const proof = '<w:proofErr w:type="spellStart"/>';

/** Odlomci kao runovi; ocekivani nalazi `punctuation-spacing` kao `cvor:pocetak`. */
const PUNCTUATION_CASES: Array<{ name: string; runs: string; expected: string[] }> = [
  { name: 'tocka na kraju runa, ekstenzija u sljedecem', runs: run('Spremite u .') + run('pdf formatu.'), expected: [] },
  { name: 'tocka na kraju runa, ekstenzija iza provjere pravopisa', runs: run('Spremite u .') + proof + run('pdf') + run(' formatu.'), expected: [] },
  { name: 'ekstenzija u istom runu', runs: run('Spremite u .pdf formatu.'), expected: [] },
  { name: 'decimalni zarez razbijen na runove', runs: run('Iznos je 2 ,') + run('5 posto.'), expected: [] },
  { name: 'stvaran razmak ispred tocke na kraju runa', runs: run('Kraj recenice .') + run(' Nova recenica.'), expected: ['0:13'] },
  { name: 'stvaran razmak ispred zareza na kraju odlomka', runs: run('Popis ,'), expected: ['0:5'] },
];

const paragraphText = (xml: string) => [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');

export function punctuationSpacingProblems(analyze: AnalyzeTypography, fixer: TypographyFixer): string[] {
  const problems: string[] = [];
  for (const c of PUNCTUATION_CASES) {
    const documentXml = doc(`<w:p>${c.runs}</w:p>`);
    const found = analyze(documentXml).byCategory['punctuation-spacing'] ?? [];
    const got = found.map((o) => `${o.textNodeIndex}:${o.start}`);
    if (got.join('|') !== c.expected.join('|')) problems.push(`analiza, ${c.name}: ${JSON.stringify(got)}`);
  }
  // Fixer brani ugovor i kad operaciju posalje stari ili krivi klijent.
  const documentXml = doc(`<w:p>${run('Spremite u .')}${run('pdf formatu .')}</w:p>`);
  const fingerprint = extractBodyParagraphs(documentXml)[0].fingerprint;
  const op = (id: string, textNodeIndex: number, start: number) => ({ id, category: 'punctuation-spacing' as const, paragraphIndex: 1, textNodeIndex, nodeKind: 'text' as const, start, end: start + 2, before: ' .', replacementText: '.', anchorFingerprint: fingerprint, confirmed: true as const });
  const params: CroatianTypographyParams = { version: 1, categories: [{ category: 'punctuation-spacing', consent: true }], operations: [op('ekstenzija', 0, 10), op('kraj', 1, 11)] };
  const first = fixer({ documentXml, stylesXml: '' }, params);
  const text = paragraphText(extractBodyParagraphs(first.parts.documentXml)[0]?.xml ?? '');
  if (text !== 'Spremite u .pdf formatu.') problems.push(`fixer: tekst ${JSON.stringify(text)}`);
  const second = fixer(first.parts, params);
  if (second.applied || second.parts.documentXml !== first.parts.documentXml) problems.push('fixer: drugi prolaz nije no-op');
  return problems;
}

// --- 4. Plutajuci okviri -----------------------------------------------------------------------

type PartsFixer = (parts: DocxXmlParts) => FixerOutput;
interface FloatingFixers { emptyParagraph: PartsFixer; lineSpacing: (parts: DocxXmlParts, multiplier: number, deep?: boolean) => FixerOutput }

const STYLES = `<w:styles ${NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="24"/></w:rPr></w:style></w:styles>`;
const empty = '<w:p><w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/></w:rPr></w:pPr></w:p>';
const emptyWithLine = '<w:p><w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr></w:p>';
const text = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const vmlFrame = (style: string) => `<w:p><w:r><w:pict><v:rect style="${style};width:410pt;height:600pt"><v:textbox><w:txbxContent><w:p><w:r><w:t>Okvir</w:t></w:r></w:p></w:txbxContent></v:textbox></v:rect></w:pict></w:r></w:p>`;
const dmlFrame = '<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="100" cy="100"/><wp:docPr id="1" name="Slika"/></wp:anchor></w:drawing></w:r></w:p>';
const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
const spacers = (n: number, p = empty) => p.repeat(n);
/** Naslov razine 1 na pocetku: inace bi cijeli scenarij bio zasticena naslovnica (`frontMatterRange`). */
const heading = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>4. PRILOZI</w:t></w:r></w:p>';
const ABS = 'position:absolute;margin-top:13.5pt';

const FLOATING_CASES: Array<{ name: string; body: string; protected: boolean }> = [
  { name: 'dva VML okvira na zasebnim stranicama', body: text('Prilozi') + vmlFrame(ABS) + spacers(6) + text('25 mm') + spacers(4, emptyWithLine) + vmlFrame(ABS) + spacers(5) + pageBreak + text('Dalje.'), protected: true },
  { name: 'DrawingML sidro vezano uz odlomak', body: text('Naslovnica') + dmlFrame + spacers(5) + pageBreak + text('Uvod'), protected: true },
  // Negativna kontrola (dokaz da generator pogadja klasu): okvir U RETKU nije plutajuci, a prazni
  // odlomci iza prijeloma stranice nisu u zoni; tamo popravak radi kao prije.
  { name: 'okvir u retku', body: text('Tekst') + vmlFrame('width:10pt') + spacers(5) + text('Kraj.'), protected: false },
  { name: 'prazni odlomci iza prijeloma stranice', body: text('Naslovnica') + dmlFrame + pageBreak + text('Uvod') + spacers(5) + text('Kraj.'), protected: false },
];

/** Djelotvorni prored odlomka tijela: izravni `w:line`, inace stil Normal. */
function effectiveLine(paragraph: string, styles: string): string {
  const own = paragraph.match(/^<w:p\b[^>]*>\s*<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
  const direct = own.replace(/<w:rPr\b[\s\S]*?<\/w:rPr>/g, '').match(/<w:spacing\b[^>]*\bw:line="(\d+)"/)?.[1];
  return direct ?? styles.match(/w:styleId="Normal"[\s\S]*?<w:spacing\b[^>]*\bw:line="(\d+)"/)?.[1] ?? '240';
}

const bodyParagraphs = (xml: string) => extractBodyParagraphs(xml).map((p) => p.xml);

export function floatingLayoutProblems(fixers: FloatingFixers): string[] {
  const problems: string[] = [];
  for (const c of FLOATING_CASES) {
    const parts: DocxXmlParts = { documentXml: doc(heading + c.body), stylesXml: STYLES };
    const before = bodyParagraphs(parts.documentXml);

    const cleaned = fixers.emptyParagraph(parts);
    const removed = before.length - bodyParagraphs(cleaned.parts.documentXml).length;
    if (c.protected && removed !== 0) problems.push(`${c.name}: obrisano ${removed} odlomaka u zoni okvira`);
    if (!c.protected && removed === 0) problems.push(`${c.name}: negativna kontrola, prazni odlomci nisu kolabirani`);
    if (fixers.emptyParagraph(cleaned.parts).applied) problems.push(`${c.name}: drugi prolaz brisanja nije no-op`);

    const spaced = fixers.lineSpacing(parts, 1.5, true);
    if (!spaced.applied) { problems.push(`${c.name}: prored nije primijenjen`); continue; }
    const after = bodyParagraphs(spaced.parts.documentXml);
    const changed = before.flatMap((p, i) => (effectiveLine(p, parts.stylesXml) !== effectiveLine(after[i] ?? '', spaced.parts.stylesXml) ? [i + 1] : []));
    const emptyIdx = before.flatMap((p, i) => (paragraphText(p).trim() || /<w:pict|<w:drawing/.test(p) ? [] : [i + 1]));
    const changedEmpty = changed.filter((i) => emptyIdx.includes(i));
    if (c.protected && changedEmpty.length) problems.push(`${c.name}: prored promijenjen praznim odlomcima ${JSON.stringify(changedEmpty)}`);
    if (!c.protected && !changedEmpty.length) problems.push(`${c.name}: negativna kontrola, prored praznih odlomaka nije promijenjen`);
    if (fixers.lineSpacing(spaced.parts, 1.5, true).applied) problems.push(`${c.name}: drugi prolaz proreda nije no-op`);
  }
  return problems;
}

/** Stvarni dokument iz izvjestaja: odlomci od prvog plutajuceg okvira do kraja ostaju na broju. */
export async function vubFloatingProblems(applyFixers: ApplyFixers): Promise<string[]> {
  // Vlastiti nizovi ovog dokumenta izvan zone okvira stoje ispred naslova, pa ih cuva i zastita rucnog
  // prijeloma. Da test i dalje dokazuje da fixer ovdje radi, na pocetak ide izmisljena stranica s viskom.
  const entries = await readZip(new Uint8Array(readFileSync(join(ROOT, 'data/sources/vub/vub-tehnicki-upute-zavrsni.docx'))));
  const extra = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Umetnuti naslov</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Prva umetnuta rečenica.</w:t></w:r></w:p><w:p/><w:p/><w:p/>'
    + '<w:p><w:r><w:t>Druga umetnuta rečenica.</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  const bytes = await writeZip(entries.map((e) => (e.name !== 'word/document.xml' ? e : {
    name: e.name, data: new TextEncoder().encode(new TextDecoder().decode(e.data).replace(/<w:body\b[^>]*>/, (m) => m + extra)),
  })));
  const out = await applyFixers(bytes, [
    { fixerId: 'line-spacing-fixer', ruleId: 'vub-zavrsni-tehnicki--line-spacing', params: { multiplier: 1.5, deep: true } },
    { fixerId: 'empty-paragraph-fixer', ruleId: 'empty-paragraphs-universal', params: {} },
  ] as FixerRequest[]);
  const read = async (b: Uint8Array) => new TextDecoder().decode((await readZip(b)).find((e) => e.name === 'word/document.xml')!.data);
  const tail = (xml: string) => { const ps = bodyParagraphs(xml); const first = ps.findIndex((p) => /position:absolute/.test(p)); return ps.slice(first); };
  const [inTail, outTail] = [tail(await read(bytes)), tail(await read(out.docxBytes))];
  const problems: string[] = [];
  if (out.integrityFailure) problems.push('vub: integritet');
  if (!out.changelog.some((e) => e.fixerId === 'empty-paragraph-fixer')) problems.push('vub: brisanje praznih odlomaka se vise ne primjenjuje izvan zone');
  if (inTail.length !== outTail.length) problems.push(`vub: odlomaka od prvog okvira ${inTail.length} -> ${outTail.length}`);
  return problems;
}
