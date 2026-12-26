/**
 * Popis tablica, slika ili grafikona: moze li ga Lekta pouzdano umetnuti i gdje.
 *
 * Wordov popis (`TOC \c "Tablica"`) skuplja samo odlomke sa SEQ poljem, a rucno utipkani natpis ga nema.
 * Zato popravak broj u natpisu pretvara u SEQ polje. Word pri osvjezavanju SEQ broji ispocetka, pa bi
 * natpisima koji nisu redom 1..n promijenio vidljivi broj: takav rad dobiva `unsupported`, ne popis.
 *
 * Odluku dijele analiza (nudi li se popis) i popravak (umece li se), nad istim opisom tijela dokumenta.
 */
import type { ElementKind } from './element-structure.ts';
import { sectionName } from '../utils/helpers.ts';

export interface CaptionRow {
  tag: string;
  /** Tekst po `w:t` komadima; tabulator i prijelom su razmak. Broj natpisa mora stati u jedan komad. */
  pieces: string[];
  /** Tekst odlomaka unutar tablice, kontrole sadrzaja ili tekstualnog okvira. */
  nested: string[];
  style: string;
  drawing: boolean;
  /** Upute polja u ovom djetetu tijela. */
  instructions: string[];
  /** Otvorena minus zatvorena polja; sadrzaj iz Worda proteze se kroz vise odlomaka. */
  fieldDelta: number;
  /** Poveznica, pracena izmjena ili kontrola u odlomku: broj se tu ne dira. */
  blocked: boolean;
  /** Prijelom stranice ili sekcije. */
  breaks: boolean;
  section: boolean;
  bookmarks: string[];
}

export interface CaptionBody {
  rows: CaptionRow[];
  /** Imena sidara na koja upucuje neko polje ili poveznica. */
  referenced: ReadonlySet<string>;
}

export interface PlannedCaption {
  row: number;
  text: string;
  /** Komad i raspon broja za pretvorbu u SEQ; nema ga kad natpis SEQ vec ima. */
  number?: { piece: number; start: number; end: number };
}

export type CaptionListPlan =
  | { state: 'none' | 'exists' | 'unsupported' }
  | { state: 'ready'; identifier: string; title: string; captions: PlannedCaption[] };

export interface CaptionListOffer { kind: ElementKind; state: CaptionListPlan['state']; title?: string; count?: number; }

const LABELS: Record<ElementKind, RegExp> = {
  table: /^(?:tablica|tabela|table)$/i, figure: /^(?:slika|figure)$/i, chart: /^(?:grafikon|chart)$/i,
};
const TITLES: Record<ElementKind, [string, string]> = {
  table: ['Popis tablica', 'List of Tables'], figure: ['Popis slika', 'List of Figures'], chart: ['Popis grafikona', 'List of Charts'],
};
const LIST_WORDS: Record<ElementKind, RegExp> = {
  table: /tabl|tabel|ilustr/, figure: /slik|figure|ilustr/, chart: /graf|chart|ilustr/,
};
const TOC_NAMES = ['sadrzaj', 'contents', 'tableofcontents'];
const INTRO_NAMES = ['uvod', 'introduction'];
const FRONT_NAMES = /^(?:uvod|introduction|sazetak|abstract|summary|kljucnerijeci|keywords|zahvala|predgovor|izjava|popis|listof|literatura|references)/;
const CAPTION = /^(\s*(Tablica|Tabela|Table|Slika|Figure|Grafikon|Chart)\s+(?:(?:broj|br\.)\s*)?)(\d+(?:\.\d+)*)(?![\p{L}\d])\s*([.:)\u2013\u2014-])?\s*(.*)$/isu;
const SEQ = /\bSEQ\s+"?([\p{L}\d_]+)"?([^"]*)/giu;
const PLAIN_SWITCHES = /^(?:\s*\\\*\s*(?:ARABIC|MERGEFORMAT))*\s*$/i;

const rowText = (row: CaptionRow): string => row.pieces.join('');
const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

function parse(text: string): { kind: ElementKind; label: string; number: string; at: number; separator: boolean; description: string } | null {
  const match = text.match(CAPTION);
  if (!match) return null;
  const kind = (['table', 'figure', 'chart'] as const).find((entry) => LABELS[entry].test(match[2]))!;
  return { kind, label: match[2], number: match[3], at: match[1].length, separator: Boolean(match[4]), description: match[5].trim() };
}

function sequences(row: CaptionRow): Array<{ id: string; plain: boolean }> {
  return row.instructions.flatMap((text) => [...text.matchAll(SEQ)].map((match) => ({ id: match[1], plain: PLAIN_SWITCHES.test(match[2]) })));
}

/** Naslov postojeceg popisa, i kad je zajednicki ("Popis slika i tablica"). */
function isListHeading(text: string, kind?: ElementKind): boolean {
  const name = sectionName(text);
  return name.length < 60 && /^(?:popis|listof)/.test(name) && (kind ? [LIST_WORDS[kind]] : Object.values(LIST_WORDS)).some((word) => word.test(name));
}

/** Odlomci bez stavki popisa tablica i slika: stavka ponavlja natpis, pa bi se brojila kao natpis druge tablice. */
export function withoutCaptionListEntries<T extends { text: string }>(paragraphs: readonly T[]): T[] {
  let inside = false;
  return paragraphs.filter(({ text }) => {
    if (isListHeading(text)) { inside = true; return true; }
    if (inside && text.trim() && !parse(text)) inside = false;
    return !inside;
  });
}

/** Je li odlomak uz tablicu ili sliku; preskace prazne odlomke i izvor ispod elementa. */
function besideElement(rows: readonly CaptionRow[], index: number): boolean {
  return [-1, 1].some((step) => {
    for (let i = index + step; i >= 0 && i < rows.length; i += step) {
      if (rows[i].tag === 'tbl' || rows[i].drawing) return true;
      const text = rowText(rows[i]).trim();
      if (rows[i].tag !== 'p' || (text && !/^(?:izvor|source|napomena|note)\b/i.test(text))) return false;
    }
    return false;
  });
}

export function planCaptionList(body: CaptionBody, kind: ElementKind): CaptionListPlan {
  const { rows, referenced } = body;
  const all = rows.map((row) => ({ row, seqs: sequences(row) }));
  const ownInstruction = (text: string) => [...text.matchAll(/\bTOC\b[^]*?\\[ca]\s+"?([\p{L}]+)/giu)].some((match) => LABELS[kind].test(match[1]));
  if (rows.some((row) => [rowText(row), ...row.nested].some((text) => isListHeading(text, kind)) || row.instructions.some(ownInstruction))) return { state: 'exists' };

  const captions: Array<PlannedCaption & { value: string; label: string; seqs: Array<{ id: string; plain: boolean }> }> = [];
  for (const [index, { row, seqs }] of all.entries()) {
    // Natpis u celiji ili okviru popis ne bi pouzdano obuhvatio, pa bi bio nepotpun.
    if (row.nested.some((text) => { const inner = parse(text); return inner?.kind === kind && inner.separator; })) return { state: 'unsupported' };
    if (row.tag !== 'p') continue;
    const found = parse(rowText(row));
    if (found?.kind !== kind) continue;
    const beside = !row.drawing && besideElement(rows, index);
    // "Tablica 1 prikazuje..." je recenica, a "Tablica 1 Odaziv" uz tablicu natpis.
    const phrase = found.separator || seqs.length > 0 || /^[\p{Lu}\d"\u201e\u201c]/u.test(found.description);
    if (!beside && !found.separator && !seqs.length) continue;
    if (!beside || !phrase || !found.description) return { state: 'unsupported' };
    let offset = 0;
    const piece = row.pieces.findIndex((text) => { if (found.at < offset + text.length) return true; offset += text.length; return false; });
    const start = found.at - offset;
    const fits = start + found.number.length <= row.pieces[piece].length;
    const busy = row.blocked || row.instructions.length > 0 || row.bookmarks.some((name) => referenced.has(name));
    if (!seqs.length && (busy || !fits)) return { state: 'unsupported' };
    captions.push({ row: index, text: clean(rowText(row)), value: found.number, label: found.label, seqs, ...(seqs.length ? {} : { number: { piece, start, end: start + found.number.length } }) });
  }
  if (!captions.length) return { state: 'none' };

  const used = new Set(captions.flatMap((caption) => caption.seqs.map((seq) => seq.id)));
  const label = captions[0].label;
  const english = /^(?:table|figure|chart)$/i.test(label);
  const identifier = [...used][0] ?? `${label[0].toLocaleUpperCase('hr')}${label.slice(1).toLocaleLowerCase('hr')}`;
  const total = all.reduce((sum, entry) => sum + entry.seqs.filter((seq) => seq.id.toLowerCase() === identifier.toLowerCase()).length, 0);
  if (used.size > 1 || captions.some((caption) => caption.seqs.length > 1) || total !== captions.filter((caption) => caption.seqs.length).length) return { state: 'unsupported' };
  if (captions.some((caption) => caption.number)
    && captions.some((caption, index) => caption.value !== String(index + 1) || caption.seqs.some((seq) => !seq.plain))) return { state: 'unsupported' };
  return { state: 'ready', identifier, title: TITLES[kind][english ? 1 : 0], captions: captions.map(({ row, text, number }) => ({ row, text, ...(number ? { number } : {}) })) };
}

/** Redak naslova sadrzaja, ili -1. Naslov moze biti i unutar Wordove kontrole sadrzaja. */
export function tocHeadingRow(rows: readonly CaptionRow[]): number {
  return rows.findIndex((row) => (row.tag === 'p' ? [rowText(row)] : row.tag === 'sdt' ? row.nested : []).some((text) => TOC_NAMES.includes(sectionName(text))));
}

/** Indeks djeteta tijela ispred kojeg ide popis: iza sadrzaja, inace ispred Uvoda; -1 kad sigurnog mjesta nema. */
export function captionListPosition(rows: readonly CaptionRow[], placement: 'after-toc' | 'before-intro'): number {
  const toc = tocHeadingRow(rows);
  if (toc < 0 || placement === 'before-intro') {
    let intro = rows.findIndex((row, index) => index > toc && row.tag === 'p' && INTRO_NAMES.includes(sectionName(rowText(row))));
    // Prijelom ispred Uvoda pripada Uvodu, pa popis ide ispred njega i ostaje u prednjem dijelu.
    while (intro > 0 && rows[intro - 1].tag === 'p' && rows[intro - 1].breaks && !rowText(rows[intro - 1]).trim()) intro -= 1;
    return intro;
  }
  let end = toc;
  let depth = rows[toc].fieldDelta;
  for (let i = toc + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const text = rowText(row).trim();
    const inside = depth > 0 || row.instructions.some((instruction) => /^\s*TOC\b/i.test(instruction));
    const heading = /^(?:heading|naslov)\s*\d/i.test(row.style);
    const entry = !heading && /^.+?(?:[.\u00b7\u2026\s]{2,}|\s)(?:\d{1,4}|[ivxlc]+)$/i.test(text) && text.length < 250;
    const styled = /^(?:toc|sadr[zž]aj|tableoffigures|tablicaslika)\d*$/i.test(row.style);
    if (inside || (row.tag === 'p' && text && (entry || styled || isListHeading(text)))) end = i;
    else if (row.tag !== 'p' || text || row.breaks) break;
    depth += row.fieldDelta;
  }
  if (depth > 0 || rows.slice(toc, end + 1).some((row) => row.section)) return -1;
  const next = rows.slice(end + 1).find((row) => row.tag !== 'p' || row.breaks || rowText(row).trim());
  const text = next ? rowText(next).trim() : '';
  const boundary = !next || next.tag === 'sectPr' || next.breaks || /^(?:heading|naslov)\s*\d/i.test(next.style)
    || FRONT_NAMES.test(sectionName(text)) && text.length < 80 || /^\d+(?:\.\d+)*\.?\s+\p{Lu}/u.test(text) && text.length < 150;
  return boundary ? end + 1 : -1;
}

/**
 * Radi li popis u istom prolazu POSLIJE `toc-field-fixer`? Danas ne: redoslijed ide po fixeru, a natpisi su u
 * prvoj fazi. `documentHasTocField` i popis tablica broji kao sadrzaj, pa bi popis umetnut prije pretvorbe
 * zaustavio automatski sadrzaj. Zato se uz rucni sadrzaj nudi tek kad je sadrzaj vec automatski.
 * Kad `apply-fixers.ts` zahtjev bez elemenata pomakne iza sadrzaja, ovdje ide `true`; gard je u
 * `element-caption-list` u testovima popravka.
 */
export const CAPTION_LIST_RUNS_AFTER_TOC: boolean = true;

/** Imena sidara na koja upucuju polja i unutarnje poveznice. */
export function referencedNames(instructions: readonly string[], anchors: readonly string[]): Set<string> {
  return new Set([...anchors, ...instructions.flatMap((text) => [...text.matchAll(/\b(?:REF|PAGEREF|NOTEREF)\s+"?([^\s"\\]+)|\\[lb]\s+"?([^\s"\\]+)/gi)].map((match) => match[1] ?? match[2]))]);
}

const local = (node: Element): string => node.localName || node.nodeName.split(':').pop() || node.nodeName;
const attribute = (node: Element | undefined, name: string): string => node?.getAttribute(`w:${name}`) ?? node?.getAttribute(name) ?? '';

function domPieces(nodes: readonly Element[]): string[] {
  return nodes.flatMap((node) => {
    if (node.nodeName === 'w:t') return [node.textContent ?? ''];
    return ['w:tab', 'w:br', 'w:cr'].includes(node.nodeName) && node.parentNode?.nodeName === 'w:r' ? [' '] : [];
  });
}

/** Opis tijela iz DOM-a; `captionBodyFromXml` u popravku daje isti opis iz niza (gard usporeduje oba). */
export function captionBodyFromDom(body: Element): CaptionBody {
  const children = [...body.childNodes].filter((node): node is Element => node.nodeType === 1 && ['p', 'tbl', 'sectPr', 'sdt'].includes(local(node as Element)));
  const anchors: string[] = [];
  const rows = children.map((child): CaptionRow => {
    const nodes = [...child.getElementsByTagName('*')];
    const inner = new Set<Element>();
    const nested = nodes.filter((node) => node.nodeName === 'w:p').map((paragraph) => {
      const own = [...paragraph.getElementsByTagName('*')];
      own.forEach((node) => inner.add(node));
      return domPieces(own).join('');
    });
    const named = (...names: string[]) => nodes.filter((node) => names.includes(node.nodeName.replace(/^(?:w|mc):/, '')));
    anchors.push(...named('hyperlink').map((node) => attribute(node, 'anchor')).filter(Boolean));
    const types = named('fldChar').map((node) => attribute(node, 'fldCharType'));
    const section = child.nodeName !== 'w:sectPr' && named('sectPr').length > 0;
    return {
      tag: local(child),
      pieces: local(child) === 'p' ? domPieces(nodes.filter((node) => !inner.has(node))) : [],
      nested,
      style: local(child) === 'p' ? attribute(named('pStyle')[0], 'val') : '',
      drawing: local(child) === 'p' && named('drawing', 'pict', 'object').length > 0,
      instructions: [named('instrText').map((node) => node.textContent ?? '').join(''), ...named('fldSimple').map((node) => attribute(node, 'instr'))].filter(Boolean),
      fieldDelta: types.filter((type) => type === 'begin').length - types.filter((type) => type === 'end').length,
      blocked: named('hyperlink', 'ins', 'del', 'moveFrom', 'moveTo', 'sdt', 'smartTag', 'AlternateContent').length > 0,
      breaks: section || named('br').some((node) => attribute(node, 'type') === 'page') || named('pageBreakBefore').length > 0,
      section,
      bookmarks: named('bookmarkStart').map((node) => attribute(node, 'name')),
    };
  });
  return { rows, referenced: referencedNames(rows.flatMap((row) => row.instructions), anchors) };
}

const KINDS: readonly ElementKind[] = ['table', 'figure', 'chart'];

/** Sto analiza nudi: stanje po vrsti, s tim da popis bez sigurnog mjesta nije `ready`. */
export function captionListOffers(body: CaptionBody): CaptionListOffer[] {
  const placed = captionListPosition(body.rows, 'after-toc') >= 0;
  return KINDS.map((kind) => {
    const plan = planCaptionList(body, kind);
    if (plan.state !== 'ready') return { kind, state: plan.state };
    return placed ? { kind, state: 'ready', title: plan.title, count: plan.captions.length } : { kind, state: 'unsupported' };
  });
}
