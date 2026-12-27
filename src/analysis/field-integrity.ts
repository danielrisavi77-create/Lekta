/**
 * Lokalni, konzervativni pregled Word polja. Ovaj modul ne pokušava izračunati
 * rezultate polja. Čita instrukcije i spremljeni rezultat, a Wordu ili zasebnom
 * render workeru prepušta konačni izračun stranica i sadržaja.
 */

export type FieldKind =
  | 'toc'
  | 'page'
  | 'numpages'
  | 'seq'
  | 'ref'
  | 'pageref'
  | 'hyperlink'
  | 'date'
  | 'docproperty'
  | 'unknown';

export type FieldStatus =
  | 'ok'
  | 'stale'
  | 'broken'
  | 'error-reference-not-found'
  | 'needs-render'
  | 'unsupported';

export interface FieldOccurrence {
  id: string;
  part: string;
  kind: FieldKind;
  instruction: string;
  cachedResult: string;
  paragraphIndex?: number;
  anchorFingerprint: string;
  dirty: boolean;
  targetBookmark?: string;
  status: FieldStatus;
  confidence: 'high' | 'medium' | 'low';
  evidence: string[];
}

export interface FieldIntegrity {
  version: 1;
  fields: FieldOccurrence[];
  bookmarks: Array<{
    name: string;
    part: string;
    startFingerprint?: string;
    endFingerprint?: string;
    status: 'ok' | 'broken' | 'duplicate';
  }>;
  manualTocCandidates: Array<{
    startParagraphIndex: number;
    endParagraphIndex: number;
    rawText: string;
    confidence: 'high' | 'medium' | 'low';
    replacementAllowed: boolean;
    anchorFingerprint: string;
  }>;
  summary: {
    totalFields: number;
    staleFields: number;
    brokenFields: number;
    errorReferenceFields: number;
    tocFields: number;
    pageFields: number;
    sequenceFields: number;
    crossReferenceFields: number;
    manualTocCandidates: number;
  };
}

export interface FieldIntegrityInput {
  parts: Record<string, string>;
  names?: string[];
  paragraphs?: Array<{ index: number; text: string; headingLevel?: number | null }>;
  headings?: Array<{ index: number; text: string; headingLevel?: number | null }>;
  elements?: { tables?: number; images?: number; figures?: number };
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function hash(value: string): string {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `f${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function fieldAnchorFingerprint(part: string, raw: string, offset = 0): string {
  return hash(`${part}|field|${offset}|${raw.replace(/\s+w:dirty=["'](?:true|1)["']/gi, '')}`);
}

export function paragraphAnchorFingerprint(part: string, paragraphXml: string, paragraphIndex?: number): string {
  return hash(`${part}|paragraph|${paragraphIndex ?? ''}|${paragraphXml}`);
}

export function manualTocAnchorFingerprint(startParagraphIndex: number, endParagraphIndex: number, rawText: string): string {
  return hash(`manual-toc|${startParagraphIndex}|${endParagraphIndex}|${rawText}`);
}

function attr(tag: string, name: string): string | undefined {
  const escaped = name.replace(':', '\\:');
  const match = tag.match(new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? decodeXml(match[1]) : undefined;
}

function textFromXml(xml: string): string {
  return decodeXml(xml
    .replace(/<w:tab\s*\/?>/gi, '\t')
    .replace(/<w:br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

function partParagraphIndex(xml: string, offset: number): number | undefined {
  const before = xml.slice(0, offset);
  const count = (before.match(/<w:p(?:\s|>)/g) || []).length;
  return count ? count - 1 : undefined;
}

function kindForInstruction(instruction: string): FieldKind {
  const command = instruction.trim().split(/\s+/)[0]?.toUpperCase() || '';
  if (command === 'TOC') return 'toc';
  if (command === 'PAGE') return 'page';
  if (command === 'NUMPAGES') return 'numpages';
  if (command === 'SEQ') return 'seq';
  if (command === 'REF') return 'ref';
  if (command === 'PAGEREF') return 'pageref';
  if (command === 'HYPERLINK') return 'hyperlink';
  if (command === 'DATE' || command === 'TIME') return 'date';
  if (command === 'DOCPROPERTY') return 'docproperty';
  return 'unknown';
}

function targetFor(kind: FieldKind, instruction: string): string | undefined {
  if (!['ref', 'pageref', 'hyperlink'].includes(kind)) return undefined;
  const value = instruction.trim().replace(/^(?:REF|PAGEREF|HYPERLINK)\s+/i, '').trim();
  const quoted = value.match(/^"([^"]+)"/);
  const plain = value.match(/^([^\\\s]+)/);
  return decodeXml(quoted?.[1] || plain?.[1] || '').trim() || undefined;
}

function dirtyFromTag(tag: string): boolean {
  return /\bw:dirty\s*=\s*["'](?:true|1)["']/i.test(tag);
}

function cachedFieldResult(xml: string, separateOffset?: number): string {
  const body = separateOffset == null ? xml : xml.slice(separateOffset);
  return textFromXml(body.replace(/<w:fldChar\b[^>]*w:fldCharType=["']end["'][^>]*>[\s\S]*$/i, ''));
}

interface RawField {
  raw: string;
  offset: number;
  instruction: string;
  cachedResult: string;
  dirty: boolean;
  paragraphIndex?: number;
}

function scanFields(_part: string, xml: string): RawField[] {
  const found: RawField[] = [];
  const simple = /<w:fldSimple\b[^>]*?(?:\/>|>[\s\S]*?<\/w:fldSimple>)/gi;
  for (const match of xml.matchAll(simple)) {
    const raw = match[0];
    const instruction = attr(raw.slice(0, raw.indexOf('>') + 1), 'w:instr') || '';
    found.push({ raw, offset: match.index || 0, instruction: decodeXml(instruction), cachedResult: cachedFieldResult(raw), dirty: dirtyFromTag(raw.slice(0, raw.indexOf('>') + 1)), paragraphIndex: partParagraphIndex(xml, match.index || 0) });
  }

  const begin = /<w:fldChar\b[^>]*w:fldCharType=["']begin["'][^>]*\/?>(?:<\/w:fldChar>)?/gi;
  for (const match of xml.matchAll(begin)) {
    const start = match.index || 0;
    const endMatch = /<w:fldChar\b[^>]*w:fldCharType=["']end["'][^>]*\/?>(?:<\/w:fldChar>)?/i.exec(xml.slice(start + match[0].length));
    if (!endMatch) continue;
    const end = start + match[0].length + endMatch.index + endMatch[0].length;
    const raw = xml.slice(start, end);
    const instructions = [...raw.matchAll(/<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/gi)].map((item) => decodeXml(item[1])).join('');
    const separator = raw.search(/<w:fldChar\b[^>]*w:fldCharType=["']separate["']/i);
    found.push({
      raw, offset: start, instruction: instructions,
      cachedResult: separator >= 0 ? cachedFieldResult(raw, separator) : '',
      dirty: dirtyFromTag(match[0]), paragraphIndex: partParagraphIndex(xml, start),
    });
  }
  return found.sort((a, b) => a.offset - b.offset);
}

/**
 * Cijeli tekst svakog zivog sadrzaja. `scanFields` staje na prvom `end`, a Word u svaku stavku
 * sadrzaja ugnijezdi PAGEREF, pa bi od pravog sadrzaja ostala samo prva stavka.
 */
function tocResults(xml: string): string[] {
  const out: string[] = [];
  const vidljivo = (part: string): string => textFromXml(part.replace(/<w:instrText\b[^>]*>[^<]*<\/w:instrText>/gi, ''));
  const open: Array<{ start: number; instruction: string; separated: boolean }> = [];
  for (const m of xml.matchAll(/<w:fldChar\b[^>]*w:fldCharType=["'](begin|separate|end)["'][^>]*>|<w:instrText\b[^>]*>([^<]*)<\/w:instrText>/gi)) {
    const zadnje = open[open.length - 1];
    if (m[2] !== undefined) { if (zadnje && !zadnje.separated) zadnje.instruction += decodeXml(m[2]); }
    else if (/begin/i.test(m[1])) open.push({ start: m.index, instruction: '', separated: false });
    else if (zadnje && /separate/i.test(m[1])) { zadnje.separated = true; zadnje.start = m.index; }
    else if (zadnje) { open.pop(); if (kindForInstruction(zadnje.instruction) === 'toc') out.push(vidljivo(xml.slice(zadnje.start, m.index))); }
  }
  for (const m of xml.matchAll(/<w:fldSimple\b([^>]*)>([\s\S]*?)<\/w:fldSimple>/gi)) if (kindForInstruction(decodeXml(attr(`<x${m[1]}>`, 'w:instr') || '')) === 'toc') out.push(vidljivo(m[2]));
  for (const m of xml.matchAll(/<w:sdt\b(?:(?!<\/w:sdt>)[\s\S])*?<w:docPartGallery\b[^>]*w:val=["']Table of Contents["'][\s\S]*?<\/w:sdt>/gi)) out.push(vidljivo(m[0]));
  return out;
}

function bookmarkStatus(parts: Record<string, string>): FieldIntegrity['bookmarks'] {
  const result: FieldIntegrity['bookmarks'] = [];
  for (const [part, xml] of Object.entries(parts)) {
    const starts = new Map<string, Array<{ id: string; fingerprint: string }>>();
    const ends = new Map<string, string[]>();
    for (const match of xml.matchAll(/<w:bookmarkStart\b[^>]*>/gi)) {
      const name = attr(match[0], 'w:name');
      if (!name) continue;
      const list = starts.get(name) || [];
      list.push({ id: attr(match[0], 'w:id') || '', fingerprint: hash(`${part}|bookmark-start|${match.index || 0}|${match[0]}`) });
      starts.set(name, list);
    }
    for (const match of xml.matchAll(/<w:bookmarkEnd\b[^>]*>/gi)) {
      const id = attr(match[0], 'w:id');
      if (!id) continue;
      const list = ends.get(id) || [];
      list.push(hash(`${part}|bookmark-end|${match.index || 0}|${match[0]}`));
      ends.set(id, list);
    }
    const names = new Set(starts.keys());
    for (const name of names) {
      const start = starts.get(name) || [];
      const end = start.flatMap((entry) => ends.get(entry.id) || []);
      result.push({ name, part, startFingerprint: start[0]?.fingerprint, endFingerprint: end[0], status: start.length > 1 ? 'duplicate' : end.length ? 'ok' : 'broken' });
    }
    for (const [id, values] of ends) {
      if (!values.length || [...starts.values()].some((items) => items.some((item) => item.id === id))) continue;
      result.push({ name: `#${id}`, part, endFingerprint: values[0], status: 'broken' });
    }
  }
  return result;
}

/**
 * Rucno utipkan sadrzaj: naslov "Sadrzaj" pa stavke s tockicama ili tabom i brojem stranice.
 *
 * Izvezeno 2026-08-20 jer bodovana provjera `Sadrzaj dokumenta` mora razlikovati TRI stanja, a ne
 * dva: Word TOC polje, rucno utipkan sadrzaj, i nista. Prije je jedini signal bio odlomak ciji je
 * cijeli tekst tocno "Sadrzaj", pa je goli naslov bez ijedne stavke nosio punih 5 bodova.
 * Trazi STVARNE stavke, pa goli naslov ovdje ne prolazi.
 */
function compactContents(rows: NonNullable<FieldIntegrityInput['paragraphs']>, index: number): string[] {
  const raw = rows[index].text.trim();
  if (raw.length > 8000 || !/^sadržaj\s+1\.?\s*uvod\s+\d+\s/iu.test(raw)) return [];
  let rest = raw.replace(/^sadržaj\s+/iu, '').replace(/\s+/g, ' ');
  const entries: string[] = [];
  let last = 0;
  // Svaka stavka mora odgovarati idućem stvarnom naslovu istim redoslijedom.
  for (let j = index + 1; j < rows.length && rest; j++) {
    const row = rows[j];
    if (!row.headingLevel || row.headingLevel > 3) continue;
    const heading = row.text.trim().replace(/\s+/g, ' ');
    if (!heading || !rest.startsWith(heading + ' ')) return [];
    const page = /^ (\d{1,4})(?: |$)/.exec(rest.slice(heading.length));
    if (!page || Number(page[1]) < Math.max(1, last)) return [];
    last = Number(page[1]);
    entries.push(heading + ' ' + page[1]);
    rest = rest.slice(heading.length + page[0].length);
  }
  return !rest && entries.length >= 3 ? entries : [];
}

export function manualTocCandidates(paragraphs: FieldIntegrityInput['paragraphs'], mode: 'strict' | 'measurement' = 'strict'): FieldIntegrity['manualTocCandidates'] {
  if (!paragraphs?.length) return [];
  const out: FieldIntegrity['manualTocCandidates'] = [];
  for (let i = 0; i < paragraphs.length; i++) {
    if (mode === 'measurement') {
      const compact = compactContents(paragraphs, i);
      if (compact.length) {
        const index = paragraphs[i].index, rawText = compact.join('\n');
        out.push({startParagraphIndex:index, endParagraphIndex:index, rawText, confidence:'high',
          replacementAllowed:false, anchorFingerprint:manualTocAnchorFingerprint(index,index,rawText)});
        continue;
      }
    }
    if (!/^\s*(?:sadr[žz]aj|contents|table of contents)\s*:?$/i.test(paragraphs[i].text)) continue;
    const entries: typeof paragraphs = [];
    // Count a separated list as evidence only, never expand the repair selection.
    const gap = mode === 'measurement' && !paragraphs[i + 1]?.text.trim();
    for (let j = i + (gap ? 2 : 1); j < paragraphs.length; j++) {
      const p = paragraphs[j];
      if (!p.text.trim() || (p.headingLevel && p.headingLevel <= 1)) break;
      if (/[.·…]{2,}\s*\d+\s*$/.test(p.text) || /\t\s*\d+\s*$/.test(p.text)) entries.push(p);
      else if (gap || entries.length) break;
    }
    if (!entries.length || (gap && entries.length < 2)) continue;
    const start = entries[0].index;
    const end = entries[entries.length - 1].index;
    const rawText = entries.map((p) => p.text).join('\n');
    out.push({ startParagraphIndex: start, endParagraphIndex: end, rawText, confidence: entries.length >= 2 ? 'high' : 'medium', replacementAllowed: !gap && entries.length >= 2, anchorFingerprint: manualTocAnchorFingerprint(start, end, rawText) });
  }
  return out;
}

/** Jedno Word polje pronadjeno STRUKTURNO (w:fldSimple / w:fldChar + w:instrText), po dijelu paketa. */
export interface DocumentFieldRef {
  /** Dio paketa u kojem polje zivi (`word/document.xml`, `word/footer1.xml`, ...). */
  part: string;
  kind: FieldKind;
  /** Instrukcija bez okolnog praznog prostora (`PAGE`, `TOC \o "1-3"`, ...). */
  instruction: string;
  /** Redni broj odlomka (`w:p`) unutar tog dijela, kad ga je moguce odrediti. */
  paragraphIndex?: number;
}

/**
 * Strukturni popis Word polja po dijelovima paketa, bez ostatka `analyzeFieldIntegrity`
 * (bookmarkovi, rucni TOC kandidati, statusi svjezine).
 *
 * Postoji jer je bodovana analiza do 2026-08-20 postojanje PAGE i TOC polja zakljucivala regexom
 * `/\bPAGE\b/i` odnosno `/\bTOC\b/i` nad SIROVIM XML-om. To nije bio rubni slucaj: obican prijelom
 * stranice `<w:br w:type="page"/>` zadovoljava `\bPAGE\b` (navodnici nisu znakovi rijeci), pa je
 * gotovo svaki rad dobivao bodove za automatsko numeriranje stranica koje nema. Isto vrijedi za
 * rijec "page" u engleskom sazetku i za rucno utipkano "Page 1 of 12". Mjereno, ne pretpostavljeno:
 * closed-loop test naslovnice je zbog toga prijavio LAZNU regresiju popravka (prije: 4/4 "pass",
 * poslije: 0/4), jer je fixer uklonio upravo taj prijelom stranice.
 *
 * `analyzeFieldIntegrity` treba `paragraphs`/`headings`/`elements` kojih u trenutku bodovanja jos
 * nema, pa se ovdje dijeli samo skener polja. Isti `scanFields` i `kindForInstruction`, dakle jedan
 * izvor istine o tome sto je polje.
 */
export function scanDocumentFields(parts: Record<string, string>): DocumentFieldRef[] {
  const out: DocumentFieldRef[] = [];
  for (const [part, xml] of Object.entries(parts)) {
    if (!/\.xml$/i.test(part) || !xml) continue;
    for (const rawField of scanFields(part, xml)) {
      out.push({
        part,
        kind: kindForInstruction(rawField.instruction),
        instruction: rawField.instruction.trim(),
        ...(rawField.paragraphIndex !== undefined ? { paragraphIndex: rawField.paragraphIndex } : {}),
      });
    }
    // SDT galerija sadrzaja je TOC bez instrukcije polja; analyzeFieldIntegrity je vec tako broji.
    for (const match of xml.matchAll(/<w:docPartGallery\b[^>]*w:val=["']Table of Contents["']/gi)) {
      out.push({ part, kind: 'toc', instruction: 'TOC', paragraphIndex: partParagraphIndex(xml, match.index || 0) });
    }
  }
  return out;
}

/** Popisi slika i tablica također su TOC polja, ali ne dokazuju sadržaj rada. */
export function isBodyContentsField(field: DocumentFieldRef): boolean {
  return field.kind === 'toc' && field.part === 'word/document.xml'
    && !/(?:^|\s)\\[ca](?=\s|["']|$)/i.test(field.instruction);
}

export function analyzeFieldIntegrity(input: FieldIntegrityInput): FieldIntegrity {
  const fields: FieldOccurrence[] = [];
  const bookmarks = bookmarkStatus(input.parts);
  const knownBookmarks = new Set(bookmarks.filter((b) => b.status === 'ok').map((b) => b.name));
  for (const [part, xml] of Object.entries(input.parts)) {
    if (!/\.xml$/i.test(part)) continue;
    for (const rawField of scanFields(part, xml)) {
      const kind = kindForInstruction(rawField.instruction);
      const targetBookmark = targetFor(kind, rawField.instruction);
      const errorResult = /error!\s+reference\s+source\s+not\s+found/i.test(rawField.cachedResult);
      const broken = targetBookmark !== undefined && !knownBookmarks.has(targetBookmark);
      const status: FieldStatus = errorResult ? 'error-reference-not-found' : broken ? 'broken' : rawField.dirty ? 'stale' : (!rawField.cachedResult && ['toc', 'page', 'numpages', 'seq', 'ref', 'pageref', 'date', 'docproperty'].includes(kind) ? 'needs-render' : 'ok');
      const evidence = [rawField.dirty ? 'polje već ima w:dirty oznaku' : '', rawField.cachedResult ? `spremljeni rezultat: ${rawField.cachedResult.slice(0, 100)}` : 'rezultat nije spremljen', targetBookmark ? (broken ? `bookmark ${targetBookmark} nije pronađen` : `bookmark ${targetBookmark} postoji`) : ''].filter(Boolean);
      fields.push({ id: `${part}:${rawField.offset}`, part, kind, instruction: rawField.instruction.trim(), cachedResult: rawField.cachedResult, ...(rawField.paragraphIndex !== undefined ? { paragraphIndex: rawField.paragraphIndex } : {}), anchorFingerprint: fieldAnchorFingerprint(part, rawField.raw, rawField.offset), dirty: rawField.dirty, ...(targetBookmark ? { targetBookmark } : {}), status, confidence: status === 'broken' || status === 'error-reference-not-found' ? 'low' : kind === 'unknown' ? 'low' : 'high', evidence });
    }
    const sdtToc = /<w:sdt\b[\s\S]*?<w:docPartGallery\b[^>]*w:val=["']Table of Contents["'][\s\S]*?<\/w:sdt>/gi;
    for (const match of xml.matchAll(sdtToc)) {
      const raw = match[0];
      if (fields.some((field) => field.part === part && Math.abs(Number(field.id.split(':').at(-1)) - (match.index || 0)) < 10)) continue;
      fields.push({ id: `${part}:sdt:${match.index || 0}`, part, kind: 'toc', instruction: 'TOC', cachedResult: textFromXml(raw), paragraphIndex: partParagraphIndex(xml, match.index || 0), anchorFingerprint: fieldAnchorFingerprint(part, raw, match.index || 0), dirty: /\bw:dirty=["'](?:true|1)/i.test(raw), status: 'needs-render', confidence: 'high', evidence: ['SDT galerija Table of Contents'] });
    }
  }
  fields.sort((a, b) => a.part.localeCompare(b.part) || a.id.localeCompare(b.id));
  // Spremljeni rezultat zivog polja izgleda kao rucni sadrzaj (tekst, tabulator, stranica), a nije: ne nudi se zamjena.
  const slova = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '');
  const zivi = Object.entries(input.parts).flatMap(([part, xml]) => (/\.xml$/i.test(part) ? tocResults(xml).map(slova) : []));
  const manual = manualTocCandidates(input.paragraphs).filter((candidate) => !zivi.some((text) => text.includes(slova(candidate.rawText.split('\n')[0]))));
  const tocFields = fields.filter((field) => field.kind === 'toc').length;
  const pageFields = fields.filter((field) => field.kind === 'page' || field.kind === 'numpages').length;
  const sequenceFields = fields.filter((field) => field.kind === 'seq').length;
  const crossReferenceFields = fields.filter((field) => ['ref', 'pageref', 'hyperlink'].includes(field.kind)).length;
  return {
    version: 1,
    fields,
    bookmarks,
    manualTocCandidates: manual,
    summary: {
      totalFields: fields.length,
      staleFields: fields.filter((field) => field.status === 'stale').length,
      brokenFields: fields.filter((field) => field.status === 'broken').length,
      errorReferenceFields: fields.filter((field) => field.status === 'error-reference-not-found').length,
      tocFields,
      pageFields,
      sequenceFields,
      crossReferenceFields,
      manualTocCandidates: manual.length,
    },
  };
}
