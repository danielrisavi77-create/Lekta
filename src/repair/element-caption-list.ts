/**
 * Umetanje popisa tablica, slika ili grafikona: naslov i zivo polje `TOC \h \z \c`, kako ga pravi i sam Word.
 *
 * Spremljeni rezultat polja su stvarni natpisi iz rada, pa je popis vidljiv i bez osvjezavanja. Broj
 * stranice se ne pise jer ga ne znamo: upise ga Word pri otvaranju (`w:dirty` i `w:updateFields`).
 * Broj u rucnom natpisu postaje SEQ polje s istim brojem; kad to nije sigurno, plan je `unsupported`.
 */
import { captionListPosition, planCaptionList, referencedNames, tocHeadingRow, type CaptionBody, type CaptionRow, type PlannedCaption } from '../analysis/caption-lists.ts';
import type { ElementKind } from '../analysis/element-structure.ts';
import { sectionName } from '../utils/helpers.ts';
import { documentHasTocField } from './xml-patch.ts';

export interface XmlChild { tag: string; start: number; end: number; xml: string; }
export interface CaptionListRequest { kind: ElementKind; title: string; placement: 'after-toc' | 'before-intro'; }

const decode = (value: string): string => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PIECE = /<w:t(?:\s[^>]*)?\/>|<w:t(?=[\s>])[^>]*>([^<]*)<\/w:t>|<w:(?:tab|br|cr)(?=[\s/>])[^>]*>/g;

/** `w:tab` postoji i u `w:pPr` kao polozaj tabulatora, pa se svojstva odlomka preskacu, uz iste pomake. */
const withoutProperties = (xml: string): string => xml.replace(/<w:pPr(?=[\s>])[\s\S]*?<\/w:pPr>/g, (match) => ' '.repeat(match.length));
const pieceMatches = (xml: string): RegExpMatchArray[] => [...withoutProperties(xml).matchAll(PIECE)];
const pieceText = (match: RegExpMatchArray): string => (match[1] !== undefined ? decode(match[1]) : /^<w:t[\s/]/.test(match[0]) ? '' : ' ');

/** Rasponi odlomaka u nizu, ukljucivo ugnijezdene (tekstualni okvir u odlomku). */
function paragraphs(xml: string): Array<[number, number]> {
  const open: number[] = [];
  const out: Array<[number, number]> = [];
  for (const match of xml.matchAll(/<w:p(?=[\s/>])[^>]*>|<\/w:p>/g)) {
    if (match[0] === '</w:p>') { const start = open.pop(); if (start !== undefined) out.push([start, match.index + match[0].length]); }
    else if (match[0].endsWith('/>')) out.push([match.index, match.index + match[0].length]);
    else open.push(match.index);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

export function captionBodyFromXml(children: readonly XmlChild[]): CaptionBody {
  const anchors: string[] = [];
  const rows = children.map(({ tag, xml }): CaptionRow => {
    const isParagraph = tag === 'p';
    const inner = paragraphs(xml).filter(([start]) => !isParagraph || start > 0);
    const attributes = (pattern: RegExp) => [...xml.matchAll(pattern)].map((match) => decode(match[1]));
    const count = (type: string) => xml.split(`w:fldCharType="${type}"`).length - 1;
    const section = tag !== 'sectPr' && /<w:sectPr\b/.test(xml);
    anchors.push(...attributes(/<w:hyperlink\b[^>]*\sw:anchor="([^"]*)"/g).filter(Boolean));
    return {
      tag,
      pieces: isParagraph ? pieceMatches(xml).filter((match) => !inner.some(([start, end]) => match.index! >= start && match.index! < end)).map(pieceText) : [],
      nested: inner.map(([start, end]) => pieceMatches(xml.slice(start, end)).map(pieceText).join('')),
      style: isParagraph ? xml.match(/<w:pStyle\b[^>]*w:val="([^"]*)"/)?.[1] ?? '' : '',
      drawing: isParagraph && /<w:(?:drawing|pict|object)\b/.test(xml),
      instructions: [attributes(/<w:instrText\b[^>]*>([^<]*)<\/w:instrText>/g).join(''), ...attributes(/<w:fldSimple\b[^>]*\sw:instr="([^"]*)"/g)].filter(Boolean),
      fieldDelta: count('begin') - count('end'),
      blocked: /<(?:w:(?:hyperlink|ins|del|moveFrom|moveTo|sdt|smartTag)|mc:AlternateContent)(?=[\s/>])/.test(xml.slice(xml.indexOf('>'))),
      breaks: section || /<w:br\b[^>]*w:type="page"/.test(xml) || /<w:pageBreakBefore\b/.test(xml),
      section,
      bookmarks: attributes(/<w:bookmarkStart\b[^>]*w:name="([^"]*)"/g),
    };
  });
  return { rows, referenced: referencedNames(rows.flatMap((row) => row.instructions), anchors) };
}

const fieldRun = (rPr: string, type: string, dirty = false): string => `<w:r>${rPr}<w:fldChar w:fldCharType="${type}"${dirty ? ' w:dirty="true"' : ''}/></w:r>`;
const instructionRun = (rPr: string, code: string): string => `<w:r>${rPr}<w:instrText xml:space="preserve"> ${escape(code)} </w:instrText></w:r>`;

/** Broj u natpisu postaje rezultat SEQ polja; ostatak runa zadrzava tekst i oblikovanje. `null` kad run nije jednostavan. */
function numberToSequence(paragraph: string, number: NonNullable<PlannedCaption['number']>, identifier: string): string | null {
  // Vlastito sidro bez upucivanja se uklanja: Word bi ga oko polja obrisao pri osvjezavanju (RE-58).
  let xml = paragraph;
  for (const match of paragraph.matchAll(/<w:bookmarkStart\b[^>]*w:name="LektaCaption_[^"]*"[^>]*>/g)) {
    const id = match[0].match(/w:id="([^"]*)"/)?.[1];
    xml = xml.replace(match[0], '').replace(new RegExp(`<w:bookmarkEnd\\b[^>]*w:id="${id}"[^>]*>`), '');
  }
  const piece = pieceMatches(xml)[number.piece];
  if (piece?.[1] === undefined) return null;
  const runStart = Math.max(xml.lastIndexOf('<w:r>', piece.index), xml.lastIndexOf('<w:r ', piece.index));
  const runEnd = xml.indexOf('</w:r>', piece.index);
  if (runStart < 0 || runEnd < 0) return null;
  const open = xml.slice(runStart, xml.indexOf('>', runStart) + 1);
  const head = xml.slice(runStart + open.length, piece.index);
  const rPr = head.match(/^\s*(<w:rPr(?=[\s>])[\s\S]*?<\/w:rPr>|<w:rPr\s*\/>)/)?.[1] ?? '';
  const tail = xml.slice(piece.index! + piece[0].length, runEnd);
  const text = decode(piece[1]);
  const plain = (value: string) => (value ? `<w:t xml:space="preserve">${escape(value)}</w:t>` : '');
  const run = (properties: string, content: string) => (content.trim() ? `${open}${properties}${content}</w:r>` : '');
  return xml.slice(0, runStart)
    + run('', head.replace(rPr, '').trim() || number.start ? `${head}${plain(text.slice(0, number.start))}` : '')
    + fieldRun(rPr, 'begin', true) + instructionRun(rPr, `SEQ ${identifier} \\* ARABIC`) + fieldRun(rPr, 'separate')
    + `<w:r>${rPr}<w:t>${escape(text.slice(number.start, number.end))}</w:t></w:r>` + fieldRun(rPr, 'end')
    + run(rPr, `${plain(text.slice(number.end))}${tail}`)
    + xml.slice(runEnd + '</w:r>'.length);
}

/** Naslov popisa izgleda kao naslov sadrzaja u istom radu; bez njega se koristi stil prvog naslova. */
function titleXml(title: string, toc: string | undefined, headingStyleId: string | null): string {
  const source = toc && paragraphs(toc).map(([start, end]) => toc.slice(start, end)).find((xml) => ['sadrzaj', 'contents', 'tableofcontents'].includes(sectionName(pieceMatches(xml).map(pieceText).join(''))));
  const pPr = source?.match(/<w:pPr(?=[\s>])[\s\S]*?<\/w:pPr>/)?.[0].replace(/<w:pageBreakBefore\b[^>]*>|<w:(sectPr|pPrChange|rPr)(?=[\s>])[\s\S]*?<\/w:\1>/g, '');
  const body = source ? withoutProperties(source) : '';
  const rPr = body.match(/<w:r(?=[\s>])[^>]*>\s*(<w:rPr(?=[\s>])[\s\S]*?<\/w:rPr>)/)?.[1] ?? '';
  if (source) return `<w:p>${pPr ?? ''}<w:r>${rPr}<w:t xml:space="preserve">${escape(title)}</w:t></w:r></w:p>`;
  return `<w:p>${headingStyleId ? `<w:pPr><w:pStyle w:val="${escape(headingStyleId)}"/></w:pPr>` : ''}<w:r>${headingStyleId ? '' : '<w:rPr><w:b/></w:rPr>'}<w:t xml:space="preserve">${escape(title)}</w:t></w:r></w:p>`;
}

function fieldXml(identifier: string, texts: readonly string[], entryStyleId: string | null): string {
  const pPr = entryStyleId ? `<w:pPr><w:pStyle w:val="${escape(entryStyleId)}"/></w:pPr>` : '';
  return texts.map((text, index) => `<w:p>${pPr}`
    + (index === 0 ? fieldRun('', 'begin', true) + instructionRun('', `TOC \\h \\z \\c "${identifier}"`) + fieldRun('', 'separate') : '')
    + `<w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r>`
    + `${index === texts.length - 1 ? fieldRun('', 'end') : ''}</w:p>`).join('');
}

export interface CaptionListStyles { headingStyleId: string | null; entryStyleId: string | null; }

/** `split` cijepa trenutni dokument na djecu tijela; pomaci su relativni prema `offset`. */
export function insertCaptionList(
  documentXml: string,
  request: CaptionListRequest,
  split: (xml: string) => { offset: number; children: XmlChild[] } | null,
  styles: CaptionListStyles,
): { state: 'inserted'; xml: string } | { state: 'none' | 'exists' | 'unsupported' } {
  const body = split(documentXml);
  if (!body) return { state: 'unsupported' };
  const described = captionBodyFromXml(body.children);
  const plan = planCaptionList(described, request.kind);
  if (plan.state !== 'ready') return { state: plan.state };
  const position = captionListPosition(described.rows, request.placement);
  const toc = tocHeadingRow(described.rows);
  // Uz rucni sadrzaj ne: i popis se broji kao polje sadrzaja, pa bi pretvorba rucnog sadrzaja zauvijek stala.
  if (position < 0 || (toc >= 0 && !documentHasTocField(documentXml))) return { state: 'unsupported' };
  const edits: Array<{ start: number; end: number; xml: string }> = [];
  for (const caption of plan.captions) {
    if (!caption.number) continue;
    const child = body.children[caption.row];
    const xml = numberToSequence(child.xml, caption.number, plan.identifier);
    if (xml === null) return { state: 'unsupported' };
    edits.push({ start: child.start, end: child.end, xml });
  }
  const at = body.children[position]?.start ?? body.children.at(-1)!.end;
  edits.push({ start: at, end: at, xml: titleXml(request.title, body.children[toc]?.xml, styles.headingStyleId) + fieldXml(plan.identifier, plan.captions.map((caption) => caption.text), styles.entryStyleId) });
  const xml = edits.sort((a, b) => b.start - a.start).reduce((current, edit) => current.slice(0, body.offset + edit.start) + edit.xml + current.slice(body.offset + edit.end), documentXml);
  return { state: 'inserted', xml };
}
