import { captionOwners, isPlainCaption } from './caption-owner.ts';
import { anchorFingerprintForXml, referenceRegex, type ElementKind } from '../analysis/element-structure.ts';
import type { DocxXmlParts, FixerOutput } from './fixers.ts';
import { insertCaptionList, type CaptionListStyles } from './element-caption-list.ts';
import { enumerateAnalysisParagraphs } from './paragraph-enumeration.ts';
import { captionStyleInfo, headingStyleInfo, withUpdateFieldsOnOpen } from './xml-patch.ts';

export interface ElementCaptionFixElement {
  id: string;
  kind: ElementKind;
  anchor: { bodyChildIndex: number; paragraphIndex?: number; drawingIndex?: number; tableIndex?: number };
  anchorFingerprint: string;
  description: string;
  source?: string;
  position: 'above' | 'below';
  replaceManualCaption: boolean;
  label?: string;
}

export interface ElementCaptionFixParams {
  version: 1;
  elements: ElementCaptionFixElement[];
  labels?: Partial<Record<ElementKind, string>>;
  numbering?: 'document' | 'chapter';
  captionStyle?: { font?: string; sizePt?: number; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right' };
  lists?: Array<{ kind: ElementKind; title: string; placement: 'after-toc' | 'before-intro' }>;
  references?: Array<{ paragraphIndex: number; start: number; end: number; elementId: string }>;
}

type ElementReference = NonNullable<ElementCaptionFixParams['references']>[number];
interface BodyChild { tag: string; start: number; end: number; xml: string; }
interface LocatedTarget { target: ElementCaptionFixElement; index: number; child: BodyChild; }

const DEFAULT_LABELS: Record<ElementKind, string> = { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' };
const XML_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function noOp(parts: DocxXmlParts, reason: FixerOutput['reason']): FixerOutput {
  return { parts, applied: false, beforeLabel: '', afterLabel: '', reason };
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] as string));
}

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export function bodyChildren(documentXml: string): { before: string; children: BodyChild[]; after: string } | null {
  const body = documentXml.match(/<w:body\b[^>]*>/i);
  const close = documentXml.lastIndexOf('</w:body>');
  if (!body || close < body.index! || body.index == null) return null;
  const start = body.index + body[0].length;
  const inner = documentXml.slice(start, close);
  // RE-60: `sdt` MORA biti u popisu. Wordov automatski sadrzaj je <w:sdt> koji u sebi nosi vise
  // odlomaka; bez njega stog ne zna da je u sadrzaju, pa te unutarnje odlomke broji kao djecu
  // tijela i svi indeksi iza sadrzaja se razidju s onima iz analize. Sada je sdt jedno dijete,
  // jednako kao u DOM pogledu koji analiza koristi.
  const tokens = /<\/?w:(p|tbl|sectPr|sdt)(?=[\s/>])[^>]*>/gi;
  const stack: Array<{ tag: string; start: number }> = [];
  const children: BodyChild[] = [];
  for (let match = tokens.exec(inner); match; match = tokens.exec(inner)) {
    const tag = match[1].toLowerCase();
    const token = match[0];
    const opening = !/^<\//.test(token);
    if (opening) {
      if (stack.length === 0) {
        if (/\/\s*>$/.test(token)) children.push({ tag, start: match.index, end: match.index + token.length, xml: token });
        else stack.push({ tag, start: match.index });
      } else if (!/\/\s*>$/.test(token)) stack.push({ tag, start: match.index });
    } else {
      const open = stack.pop();
      if (open && stack.length === 0) {
        const end = match.index + token.length;
        children.push({ tag: open.tag, start: open.start, end, xml: inner.slice(open.start, end) });
      }
    }
  }
  return { before: documentXml.slice(0, start), children, after: documentXml.slice(close) };
}

function anchorKind(xml: string): ElementKind | null {
  if (/^tbl$/.test(xml.match(/^<w:(tbl)\b/i)?.[1] || '')) return 'table';
  const chart = /<(?:c:|chart:)?chart\b/i.test(xml);
  const image = /<(?:a:blip|v:imagedata)\b/i.test(xml);
  return chart === image ? null : chart ? 'chart' : image ? 'figure' : null;
}

function paragraphText(xml: string): string {
  return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)].map((match) => decodeXml(match[1])).join('').replace(/\s+/g, ' ').trim();
}

function captionKind(text: string): ElementKind | null {
  const label = text.match(/^\s*(Tablica|Tabela|Table|Slika|Figure|Grafikon|Chart)\b/i)?.[1]?.toLocaleLowerCase('hr');
  if (!label) return null;
  if (['tablica', 'tabela', 'table'].includes(label)) return 'table';
  if (['slika', 'figure'].includes(label)) return 'figure';
  return ['grafikon', 'chart'].includes(label) ? 'chart' : null;
}

const isOwnCaption = (xml: string): boolean => /LektaCaption_[A-Za-z0-9_]+/.test(xml);

function isGeneratedCaption(xml: string): boolean {
  return /LektaCaption_[A-Za-z0-9_]+/.test(xml) || /<w:instrText\b[^>]*>\s*SEQ\s+(?:Tablica|Slika|Grafikon)\b/i.test(xml);
}

function nextBookmarkId(documentXml: string): number {
  return Math.max(0, ...[...documentXml.matchAll(/<w:bookmarkStart\b[^>]*w:id="(\d+)"/gi)].map((match) => Number(match[1]) || 0)) + 1;
}

function bookmarkName(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 70);
  return `LektaCaption_${safe}`;
}

function captionStyleXml(): string {
  return `<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="35"/><w:qFormat/><w:pPr><w:keepNext/></w:pPr></w:style>`;
}

function ensureCaptionStyle(stylesXml: string): { xml: string; changed: boolean } {
  if (captionStyleInfo(stylesXml).exists) return { xml: stylesXml, changed: false };
  const xml = stylesXml.trim() || `<w:styles ${XML_NS}></w:styles>`;
  const close = xml.lastIndexOf('</w:styles>');
  return close < 0 ? { xml: stylesXml, changed: false } : { xml: `${xml.slice(0, close)}${captionStyleXml()}${xml.slice(close)}`, changed: true };
}

function fieldXml(label: string, ordinal: number, bookmark: string, description: string, numbering: 'document' | 'chapter' = 'document', style?: ElementCaptionFixParams['captionStyle'], look: { styleId: string; keepColor: boolean } = { styleId: 'Caption', keepColor: false }): string {
  const safeLabel = escapeXml(label);
  const safeBookmark = escapeXml(bookmark);
  const suffix = description.trim() ? ` ${escapeXml(description.trim())}` : '';
  const pPr = `<w:pPr><w:pStyle w:val="${escapeXml(look.styleId)}"/>${style?.align ? `<w:jc w:val="${style.align}"/>` : ''}</w:pPr>`;
  // Poredak CT_RPr: rFonts, b, i, ..., sz. `w:sz` ispred `w:b` krsi xsd:sequence (ooxml-child-order.ts).
  const rPr = `${style?.font ? `<w:rFonts w:ascii="${escapeXml(style.font)}" w:hAnsi="${escapeXml(style.font)}"/>` : ''}${style?.bold === false ? '' : '<w:b/>'}${style?.italic === true ? '<w:i/>' : ''}${look.keepColor ? '<w:color w:val="auto"/>' : ''}${style?.sizePt != null ? `<w:sz w:val="${Math.round(style.sizePt * 2)}"/>` : ''}`;
  // RE-57: razmak izmedju oznake i broja MORA biti u <w:t xml:space="preserve">. Bez njega ga XML
  // normalizacija odbaci kao rubni razmak, pa Word prikaze "Tablica1." umjesto "Tablica 1."
  // (izmjereno otvaranjem izlaza fixera pravim Wordom; opis iza tocke to je vec imao).
  // RE-58: sidro obuhvaca SAMO BROJ, i broj je OBICAN TEKST, ne rezultat SEQ polja.
  //
  // Oboje je izmjereno pravim Wordom uz Fields.Update(), na tri varijante sidrenja:
  //   - sidro oko cijelog natpisa (prijasnje): REF u recenicu umetne CIJELI natpis, pa
  //     "u Tablici 1" postane "u Tablica 1. Opis". Kvari recenicu, dakle neprihvatljivo.
  //   - sidro oko SEQ polja ili oko njegovog rezultata: Word ga pri osvjezavanju obrise, pa i
  //     natpis i uputa zavrse kao "Error! Bookmark not defined.".
  //   - sidro oko broja kao obicnog teksta: JEDINA varijanta u kojoj i natpis i uputa ostanu
  //     ispravni nakon osvjezavanja.
  //
  // Cijena je svjesna i odabrana: bez SEQ polja Word ne prenumerira sam kad korisnik ubaci novu
  // tablicu. Numeraciju racuna Lekta pri svakom prolazu, deterministicki. Zauzvrat uputa u tekstu
  // stvarno radi (skok na element) i sklonjena oznaka ostaje autorov tekst, jer se mijenja samo
  // broj, sto je u hrvatskom jedini nacin da "u Tablici 1" ostane gramaticno.
  void numbering;
  return `<w:p>${pPr}<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${safeLabel} </w:t></w:r><w:bookmarkStart w:id="BOOKMARK_ID" w:name="${safeBookmark}"/><w:r><w:rPr>${rPr}</w:rPr><w:t>${ordinal}</w:t></w:r><w:bookmarkEnd w:id="BOOKMARK_ID"/><w:r><w:rPr>${rPr}</w:rPr><w:t>.</w:t></w:r><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${suffix}</w:t></w:r></w:p>`;
}

/** Stil `Source` samo ako ga rad ima; poziv nepostojeceg stila Word tiho zanemari, a paket ostaje neuredan. */
function sourceXml(source: string, stylesXml: string): string {
  const style = /<w:style\b[^>]*w:styleId="Source"/.test(stylesXml) ? '<w:pPr><w:pStyle w:val="Source"/></w:pPr>' : '';
  return `<w:p>${style}<w:r><w:t xml:space="preserve">Izvor: ${escapeXml(source.trim())}</w:t></w:r></w:p>`;
}

function replaceBookmarkIds(xml: string, id: number): string {
  return xml.replace(/BOOKMARK_ID/g, String(id));
}

function listStyles(stylesXml: string): CaptionListStyles {
  const heading = headingStyleInfo(stylesXml, 1).styleId;
  const entry = [...stylesXml.matchAll(/<w:style\b[^>]*w:type="paragraph"[^>]*>[\s\S]*?<\/w:style>/g)].map((match) => match[0]).find((style) => /<w:name\b[^>]*w:val="table of figures"/i.test(style));
  return {
    headingStyleId: stylesXml.includes(`w:styleId="${heading}"`) ? heading : null,
    entryStyleId: entry?.match(/w:styleId="([^"]*)"/)?.[1] ?? null,
  };
}

/** Popisi idu redom iz zahtjeva; `blocked` znaci da barem jedan nije umetnut iako natpisi postoje. */
function insertLists(documentXml: string, lists: ElementCaptionFixParams['lists'], stylesXml: string): { xml: string; titles: string[]; blocked: boolean; exists: boolean } {
  const styles = listStyles(stylesXml);
  const out = { xml: documentXml, titles: [] as string[], blocked: false, exists: false };
  for (const entry of lists ?? []) {
    const result = insertCaptionList(out.xml, entry, (xml) => { const body = bodyChildren(xml); return body && { offset: body.before.length, children: body.children }; }, styles);
    if (result.state === 'inserted') { out.xml = result.xml; out.titles.push(entry.title); }
    out.blocked ||= result.state === 'unsupported';
    out.exists ||= result.state === 'exists';
  }
  return out;
}

const REFERENCE_SKIPPED = 'Unakrsna uputa nije povezana jer na mjestu iz analize nije pronađen isti broj uz oznaku elementa.';
const SIMPLE_RUN = /<w:r\b[^>]*>\s*(?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?\s*<w:t\b[^>]*>([^<]*)<\/w:t>\s*<\/w:r>/gi;

/** Je li `offset` unutar polja ili poveznice: takav broj je vec uputa i ne umata se ponovno. */
function insideLink(paragraph: string, offset: number): boolean {
  const before = paragraph.slice(0, offset);
  const count = (pattern: RegExp) => before.match(pattern)?.length ?? 0;
  return count(/<w:fldChar\b[^>]*"begin"/g) > count(/<w:fldChar\b[^>]*"end"/g) || count(/<w:hyperlink\b/g) > count(/<\/w:hyperlink>/g);
}

/**
 * Broj jedne upute ("u Tablici 1") postaje polje REF; `null` kad se uputa ne da dokazati.
 *
 * RE-58: raspon je SAMO BROJ, pa se run ne trazi prvim `indexOf` (broj "1" je cesto i ranije u odlomku),
 * nego se trazi run koji pokriva odmak iz analize, i to samo ako isti izraz kojim je analiza nasla uputu
 * nadje broj na tocno tom rasponu.
 */
function linkReference(paragraph: string, reference: ElementReference, element: ElementCaptionFixElement): string | null {
  if (/<w:txbxContent\b/.test(paragraph)) return null;
  const runs = [...paragraph.matchAll(SIMPLE_RUN)];
  const text = runs.map((run) => decodeXml(run[1])).join('').replace(/\u00a0/g, ' ');
  // Analiza biljezi odmake u tekstu bez vodecih razmaka.
  const lead = text.length - text.trimStart().length;
  const start = reference.start + lead;
  const end = reference.end + lead;
  if (![...text.matchAll(referenceRegex(element.kind))].some((match) => match.indices?.[1]?.[0] === start && match.indices[1][1] === end)) return null;
  let consumed = 0;
  for (const run of runs) {
    const runText = decodeXml(run[1]);
    const at = start - consumed;
    consumed += runText.length;
    if (end > consumed) continue;
    if (at < 0) return null;
    if (insideLink(paragraph, run.index)) return paragraph;
    const bookmark = escapeXml(bookmarkName(element.id));
    const rPr = run[0].match(/<w:rPr\b[\s\S]*?<\/w:rPr>/i)?.[0] || '';
    // RE-57 (isti uzrok, drugo mjesto): kad se broj izdvoji u polje, ostatak runa je "…u Tablici "
    // s KRAJNJIM razmakom. Bez xml:space="preserve" ga XML normalizacija odbaci, pa Word prikaze
    // "u Tablici1". Izmjereno Wordom nakon osvjezavanja polja.
    const plainRun = (value: string) => value ? `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r>` : '';
    const number = runText.slice(at, at + reference.end - reference.start);
    const field = `<w:hyperlink w:anchor="${bookmark}"><w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr}<w:instrText xml:space="preserve"> REF ${bookmark} \\h </w:instrText></w:r><w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr}<w:t>${escapeXml(number)}</w:t></w:r><w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r></w:hyperlink>`;
    return paragraph.slice(0, run.index) + plainRun(runText.slice(0, at)) + field + plainRun(runText.slice(at + number.length)) + paragraph.slice(run.index + run[0].length);
  }
  return null;
}

/**
 * Upute se upisuju u IZVORNI dokument, prije umetanja natpisa: indeks iz analize vrijedi samo ondje.
 *
 * Do 2026-12-24 indeks se trazio nakon umetanja natpisa i plosnim brojanjem oznaka, a sadrzaj raspona se
 * nije provjeravao. Iza okvira ili umetnutog natpisa polje je zavrsavalo usred rijeci drugog odlomka
 * ("s br[o]jem 8"), a Word bi to slovo pri osvjezavanju polja zamijenio brojem tablice.
 */
function replaceReferences(documentXml: string, references: ElementCaptionFixParams['references'], elements: ElementCaptionFixElement[]): { xml: string; skipped: boolean } {
  if (!references?.length) return { xml: documentXml, skipped: false };
  const byId = new Map(elements.map((element) => [element.id, element]));
  const paragraphs = enumerateAnalysisParagraphs(documentXml);
  const byParagraph = new Map<number, ElementReference[]>();
  for (const reference of references) byParagraph.set(reference.paragraphIndex, [...(byParagraph.get(reference.paragraphIndex) ?? []), reference]);
  let xml = documentXml;
  let skipped = false;
  for (const [index, group] of [...byParagraph].sort(([a], [b]) => b - a)) {
    const range = paragraphs[index - 1];
    if (!range) { skipped = true; continue; }
    let block = documentXml.slice(range.start, range.end);
    for (const reference of group.sort((a, b) => b.start - a.start)) {
      const linked = linkReference(block, reference, byId.get(reference.elementId)!);
      if (linked === null) skipped = true;
      else block = linked;
    }
    xml = xml.slice(0, range.start) + block + xml.slice(range.end);
  }
  return { xml, skipped };
}

function validate(params: ElementCaptionFixParams): boolean {
  if (params.version !== 1 || !Array.isArray(params.elements) || params.elements.length > 200) return false;
  const ids = new Set<string>();
  const anchors = new Set<number>();
  for (const element of params.elements) {
    if (!element || typeof element.id !== 'string' || ids.has(element.id)) return false;
    ids.add(element.id);
    if (!['table', 'figure', 'chart'].includes(element.kind) || !element.anchor || !Number.isInteger(element.anchor.bodyChildIndex) || element.anchor.bodyChildIndex < 0 || element.anchor.bodyChildIndex > 2_000_000 || anchors.has(element.anchor.bodyChildIndex)) return false;
    anchors.add(element.anchor.bodyChildIndex);
    if (typeof element.anchorFingerprint !== 'string' || !/^[0-9a-f]{8}$/i.test(element.anchorFingerprint)) return false;
    if (typeof element.description !== 'string' || element.description.length > 1000 || typeof element.position !== 'string' || !['above', 'below'].includes(element.position)) return false;
    if (element.source != null && (typeof element.source !== 'string' || element.source.length > 2000)) return false;
    for (const key of ['paragraphIndex', 'drawingIndex', 'tableIndex'] as const) {
      const value = element.anchor[key];
      if (value != null && (!Number.isInteger(value) || value < (key === 'paragraphIndex' ? 1 : 0) || value > 2_000_000)) return false;
    }
  }
  if (params.numbering != null && params.numbering !== 'document' && params.numbering !== 'chapter') return false;
  if (params.captionStyle != null && (!params.captionStyle || typeof params.captionStyle !== 'object' || (params.captionStyle.font != null && (typeof params.captionStyle.font !== 'string' || params.captionStyle.font.length > 100)) || (params.captionStyle.sizePt != null && (!Number.isFinite(params.captionStyle.sizePt) || params.captionStyle.sizePt < 6 || params.captionStyle.sizePt > 72)) || (params.captionStyle.bold != null && typeof params.captionStyle.bold !== 'boolean') || (params.captionStyle.italic != null && typeof params.captionStyle.italic !== 'boolean') || (params.captionStyle.align != null && !['left', 'center', 'right'].includes(params.captionStyle.align)))) return false;
  if (params.lists != null) {
    if (!Array.isArray(params.lists) || params.lists.length > 3) return false;
    const kinds = new Set<string>();
    for (const list of params.lists) {
      if (!list || !['table', 'figure', 'chart'].includes(list.kind) || kinds.has(list.kind) || typeof list.title !== 'string' || !list.title.trim() || list.title.length > 200 || !['after-toc', 'before-intro'].includes(list.placement)) return false;
      kinds.add(list.kind);
    }
  }
  if (params.references != null) {
    if (!Array.isArray(params.references) || params.references.length > 200) return false;
    const elementIds = new Set(params.elements.map((element) => element.id));
    for (const reference of params.references) {
      if (!reference || !elementIds.has(reference.elementId) || !Number.isInteger(reference.paragraphIndex) || reference.paragraphIndex < 1 || reference.paragraphIndex > 2_000_000 || !Number.isInteger(reference.start) || !Number.isInteger(reference.end) || reference.start < 0 || reference.end <= reference.start || reference.end - reference.start > 500) return false;
    }
  }
  return true;
}

/**
 * Postojeci odlomak "Izvor: ..." uz element: iza elementa (natpis iznad) ili iza natpisa (natpis ispod).
 * Dok se gledalo samo mjesto iza natpisa, uz natpis IZNAD tablice to je bila sama tablica, pa je autorov
 * izvor ostajao, a ispod se upisivao jos jedan, i to pri svakom prolazu.
 */
function sourceIndexFor(children: readonly BodyChild[], index: number, captionIndex: number): number {
  const isSource = (i: number) => children[i]?.tag === 'p' && /^(?:izvor|source)\s*:/i.test(paragraphText(children[i].xml));
  return [captionIndex >= 0 ? captionIndex + 1 : -1, index + 1].find((i) => i >= 0 && isSource(i)) ?? -1;
}

const sameSource = (child: BodyChild | undefined, source: string) =>
  !!child && paragraphText(child.xml).replace(/^(?:izvor|source)\s*:\s*/i, '') === source.replace(/\s+/g, ' ').trim();

export function elementCaptionFixer(parts: DocxXmlParts, params: ElementCaptionFixParams): FixerOutput {
  if (!validate(params)) return noOp(parts, 'invalid-params');
  const body = bodyChildren(parts.documentXml);
  if (!body) return noOp(parts, 'unsupported-structure');
  const located: LocatedTarget[] = [];
  // Element koji se ne moze sigurno naci ostaje bez natpisa; ostali ga svejedno dobivaju.
  let missing = 0;
  let missingReason: NonNullable<FixerOutput['reason']> = 'no-target';
  for (const target of params.elements) {
    const exact = body.children[target.anchor.bodyChildIndex];
    const exactMatches = exact && anchorKind(exact.xml) === target.kind && anchorFingerprintForXml(target.kind, exact.xml) === target.anchorFingerprint;
    let index = exactMatches ? target.anchor.bodyChildIndex : -1;
    if (index < 0) {
      const matches = body.children.map((child, childIndex) => ({ child, childIndex })).filter(({ child }) => anchorKind(child.xml) === target.kind && anchorFingerprintForXml(target.kind, child.xml) === target.anchorFingerprint);
      if (matches.length !== 1) { missing++; if (matches.length) missingReason = 'unsupported-structure'; continue; }
      index = matches[0].childIndex;
    }
    const child = body.children[index];
    if (!child) return noOp(parts, 'no-target');
    located.push({ target, index, child });
  }
  if (!located.length && (missing || (!params.lists?.length && !params.references?.length))) return noOp(parts, missingReason);
  const labels = { ...DEFAULT_LABELS, ...(params.labels ?? {}) };
  const remove = new Set<number>();
  const before = new Map<number, string>();
  const after = new Map<number, string>();
  let bookmarkId = nextBookmarkId(parts.documentXml);
  const captionLook = captionStyleInfo(parts.stylesXml);
  const owners = captionOwners(body.children.map((child) => (child.tag === 'tbl' ? { element: 'table' as const } : { element: anchorKind(child.xml), caption: anchorKind(child.xml) ? null : captionKind(paragraphText(child.xml)) })));
  let kept = 0;
  const ordinals: Record<ElementKind, number> = { table: 0, figure: 0, chart: 0 };
  for (const { target, index } of located.sort((a, b) => a.index - b.index)) {
    // Tablice i slike broje se svaka za sebe: Tablica 1, Slika 1, a ne Slika 2.
    const ordinal = ++ordinals[target.kind];
    const captionIndex = owners.get(index) ?? -1;
    const sourceIndex = sourceIndexFor(body.children, index, captionIndex);
    if (captionIndex >= 0 && isGeneratedCaption(body.children[captionIndex].xml)) {
      const current = paragraphText(body.children[captionIndex].xml).replace(/^\s*(?:Tablica|Tabela|Table|Slika|Figure|Grafikon|Chart)\s+\d+(?:\.\d+)*\.?\s*/i, '').trim();
      const expected = target.description.trim();
      if (current === expected && (!target.source?.trim() || sameSource(body.children[sourceIndex], target.source))) continue;
    }
    // Natpis s poljem, fusnotom ili citatom ostaje autorov: ispis iznova bi ih izgubio.
    if (captionIndex >= 0 && !isOwnCaption(body.children[captionIndex].xml) && !isPlainCaption(body.children[captionIndex].xml)) { kept++; continue; }
    if (captionIndex >= 0 && !target.replaceManualCaption && !isGeneratedCaption(body.children[captionIndex].xml)) continue;
    const bookmark = bookmarkName(target.id);
    // Rucni natpis bez stila i boje ostaje crn i kad stil natpisa ima svoju boju (Wordov zadani je plav).
    const keepColor = captionLook.colored && captionIndex >= 0 && !/<w:(?:pStyle|color)\b/.test(body.children[captionIndex].xml);
    const caption = replaceBookmarkIds(fieldXml(target.label || labels[target.kind], ordinal, bookmark, target.description, params.numbering, params.captionStyle, { styleId: captionLook.styleId, keepColor }), bookmarkId++);
    if (captionIndex >= 0) remove.add(captionIndex);
    if (target.position === 'above') before.set(index, caption); else after.set(index, caption);
    // Isti izvor ostaje autorov odlomak, s njegovim oblikovanjem i poveznicama.
    if (target.source?.trim() && !sameSource(body.children[sourceIndex], target.source)) {
      if (sourceIndex >= 0) remove.add(sourceIndex);
      after.set(index, `${after.get(index) ?? ''}${sourceXml(target.source, parts.stylesXml)}`);
    }
  }
  // Natpis koji je vec Wordovo SEQ polje ostaje kakav jest i nema nase sidro; REF bi tada javio gresku.
  const anchored = `${body.children.map((child, index) => remove.has(index) ? '' : child.xml).join('')}${[...before.values(), ...after.values()].join('')}`;
  const refs = replaceReferences(parts.documentXml, params.references?.filter((reference) => anchored.includes(`w:name="${bookmarkName(reference.elementId)}"`)), params.elements);
  const refsChanged = refs.xml !== parts.documentXml;
  // Upute mijenjaju samo unutrasnjost odlomaka, pa je redoslijed djece tijela isti.
  const linkedBody = refsChanged ? bodyChildren(refs.xml) : body;
  if (linkedBody?.children.length !== body.children.length) return noOp(parts, 'unsupported-structure');
  // Izmedju odlomaka mogu stajati sidra i oznake komentara; ostaju na svojem mjestu.
  const inner = refs.xml.slice(linkedBody.before.length, refs.xml.length - linkedBody.after.length);
  const gap = (index: number) => inner.slice(index ? linkedBody.children[index - 1].end : 0, linkedBody.children[index]?.start);
  let documentXml = linkedBody.before + linkedBody.children.map((child, index) => `${gap(index)}${remove.has(index) ? '' : `${before.get(index) ?? ''}${child.xml}${after.get(index) ?? ''}`}`).join('') + gap(linkedBody.children.length) + linkedBody.after;
  const lists = insertLists(documentXml, params.lists, parts.stylesXml);
  documentXml = lists.xml;
  if (documentXml === parts.documentXml) return noOp(parts, refs.skipped ? 'stale-anchor' : lists.blocked ? 'unsupported-structure' : params.lists?.length && !located.length && !lists.exists ? 'no-target' : 'already-ok');
  const captionsChanged = before.size + after.size > 0;
  const stylesXml = captionsChanged ? ensureCaptionStyle(parts.stylesXml).xml : parts.stylesXml;
  // Kao kod sadrzaja: bez ove postavke Word brojeve stranica u popisu ne upise sam pri otvaranju.
  const settings = parts.packageXmlParts?.['word/settings.xml'];
  const nextSettings = lists.titles.length && settings !== undefined ? withUpdateFieldsOnOpen(settings) : null;
  const packageXmlParts = nextSettings !== null && nextSettings !== settings ? { ...parts.packageXmlParts, 'word/settings.xml': nextSettings } : parts.packageXmlParts;
  const titles = lists.titles.join(', ');
  const onlyLists = titles !== '' && !captionsChanged && !refsChanged;
  const skippedActions = [...(kept ? [`natpisi s poljima, fusnotama ili poveznicama nisu mijenjani (${kept})`] : []), ...(missing ? [`natpisi nisu dodani uz elemente koji nisu pronađeni (${missing})`] : []), ...(refs.skipped ? [REFERENCE_SKIPPED] : []), ...(lists.blocked ? ['popis nije umetnut: natpisi ili mjesto iza sadržaja nisu jednoznačni'] : [])];
  return {
    parts: { ...parts, documentXml, stylesXml, ...(packageXmlParts ? { packageXmlParts } : {}) },
    applied: true,
    beforeLabel: onlyLists ? `nema popisa: ${titles}` : 'postojeći natpisi ili sidra',
    afterLabel: onlyLists ? `${titles}: umetnuto iza sadržaja; brojeve stranica Word upiše pri otvaranju` : titles ? `Word natpisi i izvori; umetnuto: ${titles}` : 'Word natpisi, izvori i potvrđeni popisi',
    ...(skippedActions.length ? { skippedActions } : {}),
  };
}
