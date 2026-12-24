/**
 * Mjesta nalaza u JEDNOJ osnovi indeksa: 1-based polozaj odlomka u `bodyParagraphs(doc)`, isto sto i
 * `preview.paragraphs[].index` (DAN-1653).
 *
 * Neki mjeraci broje odlomke drukcije: oznake fusnota broje i potisnutu `mc:Fallback` granu, a
 * tipografija samo izravnu djecu tijela (bez tablica, okvira i samozatvorenog `<w:p/>`). Ovdje se ti
 * polozaji prevode preko CVORA u DOM-u, nikad zbrajanjem pomaka. Kad prijevod nije siguran, vraca se
 * prazan popis i nalaz ostaje bez mjesta: bez polja je bolje nego krivi odlomak.
 */
import { els, attr } from '../utils/helpers.ts';
import { paragraphText } from '../docx/parser.ts';
import type { FootnoteMarkerMeasurement } from '../scoring/evaluate/measurements.ts';
import { extractBodyParagraphs } from './typography-structure.ts';
import { ANY_CAPTION, type TextMatcher } from './element-captions.ts';

/** Odlomak (`w:p` cvor) -> 1-based indeks u osnovi pregleda; puni ga petlja analize. */
export type ParagraphIndexMap = ReadonlyMap<unknown, number>;

const isParagraph = (n: Element | null): boolean => n?.nodeName === 'w:p';
const visible = (p: Element): string => paragraphText(p).trim();

export function owningParagraph(node: Element): Element | null {
  // `parentElement` ne postoji u svakom DOM-u analize (@xmldom/xmldom), `parentNode` postoji.
  let p = node.parentNode;
  while (p && p.nodeName !== 'w:p') p = p.parentNode;
  return p as Element | null;
}

/** Broj biljeske -> odlomci tijela u kojima stoji njezina oznaka. */
export function footnoteReferenceParagraphs(doc: Document, index: ParagraphIndexMap): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const ref of els(doc, 'w:footnoteReference') as Element[]) {
    const id = Number(attr(ref, 'w:id')), at = index.get(owningParagraph(ref));
    if (id >= 1 && at != null) out.set(id, [...(out.get(id) ?? []), at]);
  }
  return out;
}

/**
 * Dopuni mjerenja oznaka fusnota polozajem u osnovi pregleda. `paragraph` ostaje kakav jest: broji sve
 * `w:p`, i potisnute, pa ne smije u nalaz. Oznaka u okviru javlja se i za vanjski odlomak; polozaj
 * dobiva samo zapis odlomka koji je stvarno sadrzi.
 */
export function withMarkerParagraphs(
  markers: FootnoteMarkerMeasurement[], doc: Document, index: ParagraphIndexMap, notes: ReadonlyMap<number, number[]>,
): FootnoteMarkerMeasurement[] {
  if (!markers.length) return markers;
  const all = els(doc, 'w:p');
  return markers.map((m) => {
    const at = index.get(all[m.paragraph - 1]);
    return at != null && notes.get(m.id)?.includes(at) ? { ...m, bodyParagraph: at } : m;
  });
}

/**
 * Prevedi redne brojeve iz `extractBodyParagraphs` (izravna djeca tijela, bez `<w:p/>`) u osnovu
 * pregleda. Veza je polozaj pocetne oznake `<w:p` u izvornom XML-u: n-ta oznaka je n-ti `w:p` u DOM-u.
 */
export function bodyRangeParagraphs(documentXml: string, doc: Document, index: ParagraphIndexMap, ordinals: Iterable<number>): number[] {
  const wanted = new Set(ordinals);
  if (!wanted.size) return [];
  const opens = [...documentXml.matchAll(/<w:p(?=[\s/>])/g)].map((m) => m.index);
  const nodes = els(doc, 'w:p') as Element[];
  if (opens.length !== nodes.length) return []; // komentar ili CDATA s oznakom: redni broj nije pouzdan
  const nodeAt = new Map(opens.map((start, i) => [start, nodes[i]]));
  const out: number[] = [];
  for (const range of extractBodyParagraphs(documentXml)) {
    if (!wanted.has(range.index)) continue;
    const node = nodeAt.get(range.start), at = node && index.get(node);
    if (at == null || node?.parentNode?.nodeName !== 'w:body') return [];
    out.push(at);
  }
  return out;
}

/** Sve sto prazan odlomak smije imati; slika, polje, jednadzba, prijelom ili sekcija ga cine zauzetim. */
const BLANK_CONTENT = new Set(['w:r', 'w:t', 'w:proofErr', 'w:bookmarkStart', 'w:bookmarkEnd', 'w:lastRenderedPageBreak']);

function blankContent(node: Element): boolean {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType !== 1 || child.nodeName === 'w:rPr') continue;
    const n = child as Element;
    if (n.nodeName === 'w:pPr') {
      if (els(n, 'w:sectPr').length) return false;
    } else if (!BLANK_CONTENT.has(n.nodeName) || !blankContent(n)) return false;
  }
  return true;
}

/**
 * Doslovno prazni odlomci izravno u tijelu. Uze od brojaca provjere, koji broji i odlomak sa slikom
 * bez teksta i praznu celiju tablice: na takav odlomak nalaz ne smije pokazati.
 */
export function blankBodyParagraphs(nodes: readonly Element[]): number[] {
  return nodes.flatMap((p, i) => (p.parentNode?.nodeName === 'w:body' && !visible(p) && blankContent(p) ? [i + 1] : []));
}

/** Prvi neprazan odlomak iza (ili ispred) cvora; `null` cim prije njega dode nesto drugo, npr. tablica. */
function neighbour(node: Element, side: 'nextSibling' | 'previousSibling'): Element | null {
  for (let n = node[side]; n; n = n[side]) {
    if (n.nodeType !== 1) continue;
    if (!isParagraph(n as Element)) return null;
    if (visible(n as Element)) return n as Element;
  }
  return null;
}

type Companion = (host: Element) => Element | null;

/**
 * Elementi bez para, SAMO kad je uparivanje jednoznacno: svaki od `expected` parova (natpis, izvor)
 * pripada tocno jednom elementu. Provjera inace samo broji ("3 tablice, 2 naslova"), pa bi pogadanje
 * koja je bez naslova pokazalo na krivu. Tablicu predstavlja njezin prvi odlomak.
 */
function unpaired(elements: readonly Element[], index: ParagraphIndexMap, expected: number, companion: Companion): number[] | null {
  const used = new Set<Element>(), out: number[] = [];
  let paired = 0;
  for (const el of elements) {
    const table = el.nodeName === 'w:tbl';
    const host = table ? el : owningParagraph(el);
    const match = host && companion(host);
    if (match) { used.add(match); paired++; continue; }
    const at = index.get(table ? els(el, 'w:p')[0] : host);
    if (at == null) return null;
    out.push(at);
  }
  return used.size === expected && paired === expected ? out : null;
}

const matching = (n: Element | null, re: TextMatcher): Element | null => (n && re.test(visible(n)) ? n : null);
const own = (host: Element, re: TextMatcher): Element | null => (isParagraph(host) ? matching(host, re) : null);

/** Elementi bez natpisa. Kad natpis iznad i natpis ispod daju razlicit odgovor, ne tvrdi se nista. */
export function elementsWithoutCaption(elements: readonly Element[], index: ParagraphIndexMap, caption: TextMatcher, captionCount: number): number[] {
  const [below, above] = (['nextSibling', 'previousSibling'] as const).map((side) =>
    unpaired(elements, index, captionCount, (host) => own(host, caption) ?? matching(neighbour(host, side), caption)));
  if (below && above) return below.join() === above.join() ? below : [];
  return below ?? above ?? [];
}

/** Elementi bez izvora: retka "Izvor:" ispod sebe (odmah ili iza natpisa) ili natpisa koji ga vec nosi. */
export function elementsWithoutSource(elements: readonly Element[], index: ParagraphIndexMap, caption: TextMatcher, source: TextMatcher, sourceCount: number): number[] {
  return unpaired(elements, index, sourceCount, (host) => {
    const next = neighbour(host, 'nextSibling');
    const above = neighbour(host, 'previousSibling');
    return own(host, source) ?? matching(next, source)
      ?? (matching(next, caption) ? matching(neighbour(next!, 'nextSibling'), source) : null)
      ?? (matching(above, ANY_CAPTION) ? matching(above, source) : null);
  }) ?? [];
}
