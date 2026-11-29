/**
 * Popravak fusnota u stilu koji NIJE `FootnoteText` (2026-11-29).
 *
 * Kvar koji gard drzi zatvorenim: fusnote u `BodyText` (LibreOffice, predlosci) ne citaju stil
 * `FootnoteText`, a duboko ciscenje ih preskace. `footnote-typography-fixer` je zato na
 * `apuri--final--prijediplomski--*` javljao `already-ok` dok je analiza mjerila 12 pt pod pravilom
 * od 10 pt (repair-net: trazen 2 puta, promijenio 0).
 *
 * Stvarni dokumenti idu kroz ISTI put kao repair-net (analiza, stavke, zadani zahtjevi), ali se
 * primjenjuje samo zahtjev ovog fixera, pa je tekst fusnota usporediv. Sinteticki scenariji drze
 * pravilo raspona iz #403: velicina koju pravilo prihvaca se ne dira ni kad je iz drugog stila.
 * Ishod mjeri STVARNA analiza. Vraca popis problema; prazan popis znaci cisto.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import type { FixerRequest, ApplyFixersResult } from '../../src/repair/apply-fixers';
import { readZip } from '../../src/repair/zip-codec';
import { buildDocx, zipStore } from './docx-builder';
import { ensureRepairMapHeavy, repairEntriesFor } from '../../src/profiles/profile-runtime-maps';

type Item = { fixerId: string; ruleId: string; params: Record<string, unknown> };

export interface ForeignFootnoteDeps {
  applyFixers: (bytes: Uint8Array, requests: FixerRequest[]) => Promise<ApplyFixersResult>;
  buildAllRepairableItems: (input: any) => Item[];
  buildDefaultRepairRequests: (items: any) => FixerRequest[];
  footnoteTypographyRepairableItem: (checks: any[], profile: any) => Item[];
}

const FIXER = 'footnote-typography-fixer';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const AUTHORED = join(process.cwd(), 'tests', 'fixtures', 'docx-authored');

export const REAL_DOCS = [
  'apuri--final--prijediplomski--neuredan.docx',
  'apuri--final--prijediplomski--uskladjen.docx',
] as const;

async function analyze(bytes: Uint8Array, profileId: string, profile?: unknown): Promise<any> {
  return analyzeFixture(new File([bytes], 'fusnote.docx', { type: DOCX_MIME }), { profileId, ...(profile ? { profile } : {}) } as never);
}

async function part(bytes: Uint8Array, name: string): Promise<string> {
  const entry = (await readZip(bytes)).find((e) => e.name === name);
  return entry ? new TextDecoder().decode(entry.data) : '';
}

/** Spojeni tekst svakog odlomka dijela paketa (vidljivi tekst, ne sirovi XML). */
async function paragraphTexts(bytes: Uint8Array, name: string): Promise<string[]> {
  const xml = await part(bytes, name);
  return (xml.match(/<w:p(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:p>/g) ?? [])
    .map((p) => (p.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
}

const footnoteCheck = (result: any) => (result.checks ?? []).find((c: any) => c.id === 'footnote.format');
/** Analiza statistiku fusnota vraca kao tekst ("12"); usporedba ide po broju. */
const sizeOf = (v: unknown): number | null => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

/** Prvi i drugi prolaz, tekst fusnota i vrata integriteta: zajednicko svim scenarijima. */
async function repairTwice(
  id: string,
  input: Uint8Array,
  request: FixerRequest,
  deps: ForeignFootnoteDeps,
  problems: string[],
): Promise<Uint8Array | null> {
  const out = await deps.applyFixers(input, [request]);
  if ((out.integrityFailure ?? null) !== null) { problems.push(`${id}: vrata integriteta odbila isporuku`); return null; }
  if (!out.changelog.some((c) => c.fixerId === FIXER)) problems.push(`${id}: ${FIXER} nije nista promijenio`);
  for (const [name, label] of [['word/footnotes.xml', 'fusnota'], ['word/document.xml', 'dokumenta']] as const) {
    const prije = await paragraphTexts(input, name);
    const poslije = await paragraphTexts(out.docxBytes, name);
    if (!prije.length || JSON.stringify(prije) !== JSON.stringify(poslije)) problems.push(`${id}: vidljivi tekst ${label} se promijenio`);
  }
  const second = await deps.applyFixers(out.docxBytes, [request]);
  if (second.changelog.length || second.docxBytes !== out.docxBytes) problems.push(`${id}: drugi prolaz nije no-op`);
  return out.docxBytes;
}

/** Stvarni dokument kroz put repair-neta; od zadanih zahtjeva ostaje samo zahtjev ovog fixera. */
async function realDocProblems(name: string, deps: ForeignFootnoteDeps, problems: string[]): Promise<void> {
  const profileId = (JSON.parse(readFileSync(join(AUTHORED, name.replace(/\.docx$/, '.json')), 'utf8')) as { profileId: string }).profileId;
  const bytes = new Uint8Array(readFileSync(join(AUTHORED, name)));
  const before = await analyze(bytes, profileId);
  // Anti-vakuum: bez pada prije popravka scenarij ne bi nista dokazivao.
  if (footnoteCheck(before)?.status === 'pass') { problems.push(`${name}: footnote.format prolazi i prije popravka`); return; }
  const items = deps.buildAllRepairableItems({ result: before, profile: resolveProfile(profileId), entries: repairEntriesFor(profileId), titleTemplate: null });
  const request = deps.buildDefaultRepairRequests(items).find((r) => r.fixerId === FIXER);
  if (!request) { problems.push(`${name}: nema zahtjeva ${FIXER}`); return; }
  const repaired = await repairTwice(name, bytes, request, deps, problems);
  if (!repaired) return;
  const status = footnoteCheck(await analyze(repaired, profileId))?.status;
  if (status !== 'pass') problems.push(`${name}: footnote.format nakon popravka ${status}`);
}

/**
 * Fusnote u `BodyText` (Arial 12 pt iz stila), uz postojeci `FootnoteText` od 10 pt koji ih ne
 * dotice. Oznaka fusnote nosi znakovni stil i mora ostati netaknuta.
 */
function bodyTextFootnoteDoc(): Uint8Array {
  return buildDocx({
    paragraphs: Array.from({ length: 6 }, () => ({ text: 'Ovo je recenica akademskog teksta koja nosi smislen sadrzaj rada. '.repeat(5), sizePt: 12, font: 'Times New Roman' })),
    footnotes: ['1', '2', '3'],
  });
}

const FOOTNOTE_STYLES =
  '<w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="24"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="20"/></w:rPr></w:style>' +
  '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>';

const SEPARATORS =
  '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
  '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>';

const FOOTNOTES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W_NS}>` +
  SEPARATORS +
  [1, 2, 3].map((id) =>
    `<w:footnote w:id="${id}"><w:p><w:pPr><w:pStyle w:val="BodyText"/></w:pPr>` +
    '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>' +
    `<w:r><w:rPr></w:rPr><w:t xml:space="preserve">Fusnota broj ${id} navodi izvor, godinu i stranicu.</w:t></w:r></w:p></w:footnote>`).join('') +
  '</w:footnotes>';

async function syntheticInput(): Promise<Uint8Array> {
  const entries = await readZip(bodyTextFootnoteDoc());
  if (!entries.some((e) => e.name === 'word/footnotes.xml')) throw new Error('fusnote: graditelj nije emitirao word/footnotes.xml');
  const enc = new TextEncoder();
  return zipStore(entries.map((e) => {
    if (e.name === 'word/footnotes.xml') return { name: e.name, data: enc.encode(FOOTNOTES_XML) };
    if (e.name === 'word/styles.xml') {
      const styles = new TextDecoder().decode(e.data);
      if (!styles.includes('</w:styles>')) throw new Error('fusnote: graditelj nema word/styles.xml');
      return { name: e.name, data: enc.encode(styles.replace('</w:styles>', `${FOOTNOTE_STYLES}</w:styles>`)) };
    }
    return e;
  }));
}

interface SyntheticScenario {
  id: string;
  profilePatch: Record<string, unknown>;
  /** `spacing` i `formatPass` samo gdje pravilo propisuje prored i poravnanje. */
  expect: { size: number; font: string; spacing?: number; formatPass?: true };
}

export const SYNTHETIC_SCENARIOS: SyntheticScenario[] = [
  // 12 pt iz BodyText pravilo prihvaca: ostaje 12 (ne 10 iz FootnoteText, ne 11), font se ispravlja.
  { id: 'BodyText 12 pt Arial pod 11 ili 12, Times New Roman', profilePatch: { footnoteSize: [11, 12], footnoteFont: ['Times New Roman'] }, expect: { size: 12, font: 'Times New Roman' } },
  // 12 pt iz BodyText pravilo NE prihvaca: najbliza dopustena je 11.
  { id: 'BodyText 12 pt pod 10 ili 11', profilePatch: { footnoteSize: [10, 11], footnoteFont: ['Arial'] }, expect: { size: 11, font: 'Arial' } },
  // Prored 1,5 i lijevo poravnanje iz BodyText pod pravilom 1,0 i obostrano: obje grane upisa u odlomak.
  { id: 'BodyText prored 1,5 lijevo pod 1,0 obostrano', profilePatch: { footnoteSize: [12], footnoteFont: ['Arial'], footnoteSpacing: 1, footnoteJustify: true }, expect: { size: 12, font: 'Arial', spacing: 1, formatPass: true } },
];

async function syntheticProblems(s: SyntheticScenario, deps: ForeignFootnoteDeps, problems: string[]): Promise<void> {
  const profileId = 'fesb-zavrsni';
  const profile: any = { ...resolveProfile(profileId), ...s.profilePatch };
  const item = deps.footnoteTypographyRepairableItem([], profile)[0];
  if (!item) { problems.push(`${s.id}: nema stavke fusnota`); return; }
  const input = await syntheticInput();
  // Anti-vakuum: prije popravka analiza mora mjeriti BodyText (12 pt, Arial), ne FootnoteText (10 pt).
  const pre = (await analyze(input, profileId, profile)).stats ?? {};
  if (sizeOf(pre.dominantFootnoteSize) !== 12 || pre.dominantFootnoteFont !== 'Arial' || sizeOf(pre.dominantFootnoteSpacing) !== 1.5) {
    problems.push(`${s.id}: ulaz ne mjeri BodyText fusnote (${String(pre.dominantFootnoteSize)} pt, ${String(pre.dominantFootnoteFont)}, prored ${String(pre.dominantFootnoteSpacing)})`);
    return;
  }
  const request: FixerRequest = { fixerId: item.fixerId as FixerRequest['fixerId'], ruleId: item.ruleId, params: item.params };
  const repaired = await repairTwice(s.id, input, request, deps, problems);
  if (!repaired) return;
  const after = await analyze(repaired, profileId, profile);
  const stats = after.stats ?? {};
  if (s.expect.spacing !== undefined && sizeOf(stats.dominantFootnoteSpacing) !== s.expect.spacing) problems.push(`${s.id}: prored ocekivano ${s.expect.spacing}, dobiveno ${String(stats.dominantFootnoteSpacing)}`);
  if (s.expect.formatPass && footnoteCheck(after)?.status !== 'pass') problems.push(`${s.id}: footnote.format nakon popravka ${String(footnoteCheck(after)?.status)} (${String(footnoteCheck(after)?.detail)})`);
  const size = sizeOf(stats.dominantFootnoteSize);
  const font = stats.dominantFootnoteFont ?? null;
  if (size !== s.expect.size) problems.push(`${s.id}: velicina ocekivano ${s.expect.size}, dobiveno ${String(size)}`);
  if (font !== s.expect.font) problems.push(`${s.id}: font ocekivano ${s.expect.font}, dobiveno ${String(font)}`);
  const reference = (await part(repaired, 'word/footnotes.xml')).match(/<w:r><w:rPr><w:rStyle w:val="FootnoteReference"\/><\/w:rPr><w:footnoteRef\/><\/w:r>/g) ?? [];
  if (reference.length !== 3) problems.push(`${s.id}: oznaka fusnote (znakovni stil) je dirnuta`);
  if (!(await part(repaired, 'word/footnotes.xml')).includes(SEPARATORS)) problems.push(`${s.id}: separator fusnota je dirnut`);
}

export async function foreignFootnoteProblems(deps: ForeignFootnoteDeps): Promise<string[]> {
  await ensureRepairMapHeavy();
  const problems: string[] = [];
  for (const name of REAL_DOCS) await realDocProblems(name, deps, problems);
  for (const s of SYNTHETIC_SCENARIOS) await syntheticProblems(s, deps, problems);
  return problems;
}


// === Rubni runovi (Codex, PR #405) ===
//
// Izravno nad `patchForeignStyledFootnotes`, bez analize: (1) tema na runu ili u stilu pobjeduje
// doslovno ime, pa "vec Times New Roman" uz `w:asciiTheme` nije ispravno; (2) samozatvoreni
// `<w:r .../>` ne smije progutati sljedeci run (novi `w:rPr` bi zavrsio pod `w:p`).

type ForeignPatch = (
  footnotesXml: string,
  stylesXml: string,
  target: { fontName?: string; sizeHalfPoints?: number },
) => { xml: string; applied: boolean };

const EDGE_STYLE_PLAIN = `<w:styles ${W_NS}><w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/>` +
  '<w:rPr><w:sz w:val="24"/></w:rPr></w:style></w:styles>';
const EDGE_STYLE_THEMED = `<w:styles ${W_NS}><w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/>` +
  '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/></w:rPr></w:style></w:styles>';
const edgeNotes = (body: string) =>
  `<w:footnotes ${W_NS}><w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="BodyText"/></w:pPr>${body}</w:p></w:footnote></w:footnotes>`;

interface EdgeCase {
  name: string;
  footnotesXml: string;
  stylesXml: string;
  target: { fontName?: string; sizeHalfPoints?: number };
  /** Tocan ocekivani sadrzaj odlomka nakon popravka. */
  expectedBody: string;
}

const TNR = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>';
export const EDGE_CASES: EdgeCase[] = [
  {
    name: 'tema na runu uz doslovni Times New Roman',
    footnotesXml: edgeNotes('<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/></w:rPr><w:t>Fusnota</w:t></w:r>'),
    stylesXml: EDGE_STYLE_PLAIN,
    target: { fontName: 'Times New Roman' },
    expectedBody: `<w:r><w:rPr>${TNR}</w:rPr><w:t>Fusnota</w:t></w:r>`,
  },
  {
    name: 'tema naslijedjena iz stila BodyText',
    footnotesXml: edgeNotes('<w:r><w:t>Fusnota</w:t></w:r>'),
    stylesXml: EDGE_STYLE_THEMED,
    target: { fontName: 'Times New Roman' },
    expectedBody: `<w:r><w:rPr>${TNR}</w:rPr><w:t>Fusnota</w:t></w:r>`,
  },
  {
    name: 'samozatvoreni run ispred tekstnog',
    footnotesXml: edgeNotes('<w:r w:rsidR="00112233"/><w:r><w:t>Fusnota</w:t></w:r>'),
    stylesXml: EDGE_STYLE_PLAIN,
    target: { sizeHalfPoints: 20 },
    expectedBody: '<w:r w:rsidR="00112233"/><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>Fusnota</w:t></w:r>',
  },
];

export function foreignRunEdgeProblems(patch: ForeignPatch): string[] {
  const problems: string[] = [];
  for (const c of EDGE_CASES) {
    const first = patch(c.footnotesXml, c.stylesXml, c.target);
    const body = /<w:pPr>[\s\S]*?<\/w:pPr>([\s\S]*)<\/w:p>/.exec(first.xml)?.[1] ?? '';
    if (body !== c.expectedBody) problems.push(`${c.name}: ocekivano ${c.expectedBody}, dobiveno ${body}`);
    if (patch(first.xml, c.stylesXml, c.target).applied) problems.push(`${c.name}: drugi prolaz nije no-op`);
  }
  return problems;
}
