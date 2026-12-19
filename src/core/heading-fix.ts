// DAN-1654: popravak stila naslova nad modelom jezgre. Mijenja SAMO vrstu bloka i razinu naslova, nikad tekst.
// Ductura zove proposeHeadingFix za jedan nalaz, student potvrdi, applyBlockEdits primijeni; invertBlockEdits
// vraca stanje (ponistavanje). Sve su cista funkcije nad CoreDoc, bez DOM-a i bez uvoza izvan src/core.
//
// Pravilo prepoznavanja je namjerno uzi podskup Lektina detektora (src/analysis/heading-structure.ts), jer taj
// modul ovisi o stilu runova i o popravnom sloju pa se ne smije uvoziti u jezgru. Ovdje se gleda samo tekst:
// kratak odlomak bez zavrsne interpunkcije koji pocinje arapskim brojem s tockom ("2.", "2.1") ili je poznati
// naslov (uvod, zakljucak...). Kad nije sigurno, ne predlaze se nista.
import type { CoreBlock, CoreBlockKind, CoreDoc } from './types.ts';
import { headingNumberPrefix, levelWarnings, normalize, normalizedWithoutLeadingNumber } from './text.ts';

export type CoreBlockState = { kind: CoreBlockKind; level?: number };

export type CoreBlockEdit = {
  block: number;
  before: CoreBlockState;
  after: CoreBlockState;
  reason: 'promote-to-heading' | 'level';
};

const MAX_LENGTH = 100;
const MAX_WORDS = 12;
const MAX_LEVEL = 9;
const KNOWN_TITLES: ReadonlySet<string> = new Set([
  'uvod', 'zakljucak', 'literatura', 'popis literature', 'bibliografija', 'izvori', 'popis izvora',
  'sazetak', 'abstract', 'summary', 'sadrzaj', 'popis slika', 'popis tablica', 'prilozi', 'zahvala', 'zahvale',
]);
const CAPTION_PREFIX = /^(?:slika|grafikon|tablica|table|figure|chart)\s+\d+/i;
const LIST_PREFIX = /^(?:[-•*]|\(?[a-z]\)|\(?\d+\))\s+/i;
/** Stavka sadrzaja: tabulator ili vodece tockice pa broj stranice, ili razmak pa broj na kraju. */
const PAGE_NUMBER_TAIL = /(?:\t|\.{2,}|…|\s)\s*\d{1,4}\s*$/;

const levelOf = (b: CoreBlock): number => b.level ?? 1;

/** Razina iz broja: "2." je 1, "2.1" i "2.1." su 2. Samo arapski brojevi; rimski i ostalo ostaje netaknuto. */
function numberedLevel(text: string): number | null {
  const prefix = headingNumberPrefix(text);
  if (prefix === null || !/^\d/.test(prefix)) return null;
  const parts = prefix.replace(/[.)]$/, '').split('.').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => !/^\d+$/.test(p))) return null;
  return Math.min(MAX_LEVEL, parts.length);
}

/** Izgleda li odlomak kao naslov i koju razinu nosi (prije ogranicenja prema prethodniku), ili null. */
function headingLookLevel(text: string): number | null {
  const t = text.trim();
  if (t.length < 3 || t.length > MAX_LENGTH || /[\r\n]/.test(t) || /\t/.test(text)) return null;
  if (t.split(/\s+/).length > MAX_WORDS) return null;
  if (/[.!?,;:]$/.test(t)) return null;
  if (PAGE_NUMBER_TAIL.test(text) || CAPTION_PREFIX.test(t) || LIST_PREFIX.test(t) && numberedLevel(t) === null) return null;
  const level = numberedLevel(t);
  if (level !== null) {
    // Iza broja mora doci rijec koja pocinje slovom ("2. Metode"), inace je to stavka, redak tablice ili slican ostatak.
    return /^\p{L}/u.test(t.slice((headingNumberPrefix(t) ?? '').length).trim()) ? level : null;
  }
  return KNOWN_TITLES.has(normalizedWithoutLeadingNumber(t)) || KNOWN_TITLES.has(normalize(t)) ? 1 : null;
}

function previousHeadingLevel(doc: CoreDoc, position: number): number {
  for (let i = position - 1; i >= 0; i--) {
    const b = doc.blocks[i] as CoreBlock;
    if (b.kind === 'heading') return levelOf(b);
  }
  return 0;
}

export function proposeHeadingFix(doc: CoreDoc, target: { block: number }): CoreBlockEdit[] {
  const position = doc.blocks.findIndex((b) => b.index === target.block);
  if (position < 0) return [];
  const block = doc.blocks[position] as CoreBlock;
  const previous = previousHeadingLevel(doc, position);

  if (block.kind === 'paragraph') {
    const look = headingLookLevel(block.text);
    if (look === null) return [];
    // Nikad dublje od prethodni+1: popravak ne smije sam stvoriti preskocenu razinu.
    const level = Math.max(1, Math.min(look, previous + 1));
    return [{ block: block.index, before: { kind: 'paragraph' }, after: { kind: 'heading', level }, reason: 'promote-to-heading' }];
  }

  if (block.kind === 'heading') {
    const headings = doc.blocks.filter((b) => b.kind === 'heading').map((b) => ({ index: b.index, level: levelOf(b) }));
    if (!levelWarnings(headings).some((w) => w.index === block.index)) return [];
    const level = previous + 1;
    if (level === levelOf(block)) return [];
    return [{ block: block.index, before: { kind: 'heading', level: levelOf(block) }, after: { kind: 'heading', level }, reason: 'level' }];
  }
  return [];
}

const sameState = (b: CoreBlock, s: CoreBlockState): boolean => b.kind === s.kind && (b.level ?? null) === (s.level ?? null);

/** Cista. Ako ijedan `before` ne odgovara bloku (ili blok ne postoji ili se ponavlja), vraca izvorni doc. Tekst ostaje isti. */
export function applyBlockEdits(doc: CoreDoc, edits: readonly CoreBlockEdit[]): CoreDoc {
  const byBlock = new Map<number, CoreBlockEdit>();
  for (const e of edits) {
    const b = doc.blocks.find((x) => x.index === e.block);
    if (!b || byBlock.has(e.block) || !sameState(b, e.before)) return doc;
    if (e.after.kind === 'heading' && !(typeof e.after.level === 'number' && e.after.level >= 1)) return doc;
    byBlock.set(e.block, e);
  }
  if (byBlock.size === 0) return doc;
  const blocks = doc.blocks.map((b): CoreBlock => {
    const e = byBlock.get(b.index);
    if (!e) return b;
    return e.after.kind === 'heading' ? { index: b.index, kind: 'heading', text: b.text, level: e.after.level as number } : { index: b.index, kind: e.after.kind, text: b.text };
  });
  return { ...doc, blocks };
}

export function invertBlockEdits(edits: readonly CoreBlockEdit[]): CoreBlockEdit[] {
  return edits.map((e) => ({ block: e.block, before: { ...e.after }, after: { ...e.before }, reason: e.reason })).reverse();
}

/** Zajednicki ugovor popravka: isti blokovi, isti redoslijed i dokumentni tekst. Koristi ga gard u testovima. */
export function blockTextsPreserved(a: CoreDoc, b: CoreDoc): boolean {
  return a.blocks.length === b.blocks.length && a.blocks.every((x, i) => x.index === (b.blocks[i] as CoreBlock).index && x.text === (b.blocks[i] as CoreBlock).text);
}
