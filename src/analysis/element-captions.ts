/** Natpisi i izvori uz slike i tablice: sto se broji kao natpis, izvor i slika koja ih treba. */
import { withoutCaptionListEntries } from './caption-lists.ts';

/** Isto sucelje kao RegExp, da ga prima i trazenje mjesta (`issue-paragraphs.ts`). */
export interface TextMatcher { test(text: string): boolean }

const NUMBERS = String.raw`\s*(?:P(?=\d+\.\d)|P-)?\d+(?:\.\d+)*[.:]?(?:\s*(?:i|te|and|,|[-\u2013])\s*\d+(?:\.\d+)*[.:]?)*`;
/** "Tablica 3. prikazuje ..." je recenica o tablici; malo slovo glagola je razlikuje od natpisa. */
const SENTENCE_LABEL = new RegExp(String.raw`^(?:tablica|tabela|table|tab\.|sl\.|slika|grafikon|figure|chart)${NUMBERS}\s+`, 'iu');
const SENTENCE_VERB = /^(?:(?:nam|jasno|također|detaljno|ukratko)\s+)?(?:prikazuj[eu]|pokazuj[eu]|predstavlja(?:ju)?|sadrž[ie]|donos[ie]|daj[eu]|navod[ie]|ilustrira(?:ju)?|uspoređuj[eu]|opisuj[eu]|sažima(?:ju)?|upućuj[eu]|potvrđuj[eu]|govor[ie]|je|su|se|shows?|presents?|illustrates?|provides?|summari[sz]es?|contains?|compares?|displays?|depicts?|is|are)(?!\p{L})/u;

const captionMatcher = (label: RegExp): TextMatcher => ({
  test: (text) => {
    if (!label.test(text)) return false;
    const start = SENTENCE_LABEL.exec(text)?.[0].length;
    return start === undefined || !SENTENCE_VERB.test(text.slice(start));
  },
});
export const TABLE_CAPTION = captionMatcher(/^(tablica|tabela|table|tab\.(?=\s*\d+\.\d+))\s*(?:P(?=\d+\.\d)|P-)?\d+/i);
export const IMAGE_CAPTION = captionMatcher(/^(slika|grafikon|figure|chart|sl\.(?=\s*\d+\.\d+))\s*(?:P(?=\d+\.\d)|P-)?\d+/i);
export const ANY_CAPTION: TextMatcher = { test: (text) => TABLE_CAPTION.test(text) || IMAGE_CAPTION.test(text) };

const SOURCE_LINE = /^(?:izvori?|sources?)\s*:\s*\S/i;
const AVAILABLE_LINE = /^(?:preuzeto iz|preuzeto s|dostupno(?:\s+na)?)\s*:\s*\S/i;
/** Izvor u samom natpisu: "(izvor: ...)", "Izvor: ...", "Dostupno: ...", "[autorski rad]", "(izrada autora)". */
const INLINE_SOURCE = /(?<!\p{L})(?:izvori?|sources?|dostupno(?:\s+na)?)\s*:|[[(]\s*(?:izvor|source)\s|[[(]\s*(?:autorsk|vlastit|samostaln)\p{L}*\s+(?:rad|izrad|obrad|izvor|fotografij|snimk|prikaz|crtež)\p{L}*|[[(]\s*(?:izrada|izradi\p{L}*|rad)\s+autor/iu;
const captionWithSource: TextMatcher = { test: (text) => ANY_CAPTION.test(text) && INLINE_SOURCE.test(text) };
/** Izvor na mjestu uz element: vlastiti redak ili natpis koji ga vec nosi. */
export const SOURCE_BESIDE: TextMatcher = { test: (text) => SOURCE_LINE.test(text) || AVAILABLE_LINE.test(text) || captionWithSource.test(text) };

interface TextParagraph { index: number; text: string }

/** Prelomljena stavka popisa slika nastavlja se malim slovom ili poveznicom; bez toga popis prividno zavrsi. */
export function captionParagraphs<P extends { text: string }>(paragraphs: readonly P[]): P[] {
  let after = false;
  return withoutCaptionListEntries(paragraphs.filter(({ text }) => {
    if (ANY_CAPTION.test(text) && /(?:\t|\.{3,}|…)\s*\d{1,4}\s*$/.test(text)) return false;
    if (after && /^\s*(?:\p{Ll}|https?:)/u.test(text)) return false;
    if (text.trim()) after = ANY_CAPTION.test(text);
    return true;
  }));
}

/** Broj oznaka izvora. Natpis s izvorom i redak "Izvor:" odmah ispod njega jedan su izvor. */
export function countSources(paragraphs: readonly TextParagraph[], captions: readonly TextParagraph[]): number {
  const own = new Set(captions.map((p) => p.index));
  let count = 0;
  let previous: 'caption' | 'sourced' | null = null;
  for (const { index, text } of paragraphs) {
    if (!text.trim()) continue;
    if (own.has(index) && ANY_CAPTION.test(text)) {
      previous = INLINE_SOURCE.test(text) ? 'sourced' : 'caption';
      if (previous === 'sourced') count++;
      continue;
    }
    if (previous !== 'sourced' && (SOURCE_LINE.test(text) || (previous === 'caption' && AVAILABLE_LINE.test(text)))) count++;
    previous = null;
  }
  return count;
}

/**
 * Slike koje trebaju natpis i izvor. Uzastopne slike sa zajednickim natpisom su jedna cjelina, a slika bez
 * natpisa u prednjem dijelu (`cover`: logotip, potpis uz izjavu, skenirani obrazac) nije ilustracija rada.
 * Slika iza prvog natpisa vise nije prednji dio, pa kasno prepoznat pocetak rada ne skriva manjak.
 */
export function imagesNeedingCaption<T>(
  images: ReadonlyArray<{ node: T; at: number | undefined }>, paragraphs: readonly TextParagraph[],
  captions: readonly TextParagraph[], cover: ReadonlySet<number>,
): T[] {
  const own = new Set(captions.filter((p) => IMAGE_CAPTION.test(p.text)).map((p) => p.index));
  const firstCaption = Math.min(Infinity, ...own);
  const hosts = new Set(images.map((image) => image.at));
  const textAt = (at: number): string => paragraphs[at - 1]?.text.trim() ?? '';
  /** Prvi odlomak s tekstom ili slikom iza (ispred) zadanog. */
  const neighbour = (at: number, step: 1 | -1): number => {
    let i = at + step;
    while (i >= 1 && i <= paragraphs.length && !textAt(i) && !hosts.has(i)) i += step;
    return i;
  };
  const sorted = images.filter((image): image is { node: T; at: number } => image.at !== undefined).sort((a, b) => a.at - b.at);
  const out = images.filter((image) => image.at === undefined).map((image) => image.node);
  for (let i = 0; i < sorted.length;) {
    let end = i + 1;
    while (end < sorted.length && (sorted[end].at === sorted[end - 1].at
      || (!textAt(sorted[end - 1].at) && neighbour(sorted[end - 1].at, 1) === sorted[end].at && (!textAt(sorted[end].at) || own.has(sorted[end].at))))) end++;
    const run = sorted.slice(i, end);
    i = end;
    let shared = 0;
    const last = run[run.length - 1].at;
    if (own.has(last)) shared = 1;
    else for (let next = neighbour(last, 1); own.has(next); next = neighbour(next, 1)) shared++;
    if (!shared && own.has(neighbour(run[0].at, -1))) shared = 1;
    if (shared) out.push(...run.slice(0, shared).map((image) => image.node));
    else out.push(...run.filter((image) => !cover.has(image.at) || image.at > firstCaption).map((image) => image.node));
  }
  return out;
}

/** Poveznica u popisu ne dokazuje da je izvor naveden i neposredno uz sliku. */
export function listedFigureSources(paragraphs: readonly TextParagraph[], captions: readonly TextParagraph[]): number {
  const key = (text: string) => {
    const m = /^(slika|figure|grafikon|chart)\s*(\d+(?:\.\d+)*)(?=[.:\s]|$)/i.exec(text.trim());
    return m && (/slika|figure/i.test(m[1]) ? 'f' : 'g') + m[2];
  };
  const ids = new Set<string>(), repeated = new Set<string>(), found = new Set<string>();
  for (const p of captions) {
    const id = key(p.text);
    if (!id || !IMAGE_CAPTION.test(p.text)) continue;
    if (ids.has(id)) repeated.add(id);
    ids.add(id);
  }
  let inside = false;
  for (const {text} of paragraphs) {
    if (!text.trim()) continue;
    if (/^\s*(?:[\d.]+\s+)?(?:popis (?:slika|grafikona|ilustracija)|list of (?:figures|charts))\s*:?\s*$/i.test(text)) {
      inside = true;
      continue;
    }
    if (!inside) continue;
    const id = key(text);
    if (!id) { inside = false; continue; }
    if (ids.has(id) && !repeated.has(id) && /\bhttps?:\/\/[^\s/]+/i.test(text)) found.add(id);
  }
  return found.size;
}

/** Veliki sken nakon popisa može biti izjava. Bez OCR-a ne tvrdimo što prikazuje. */
export function possibleEndScan(node: Element, at: number | undefined, paragraphs: readonly TextParagraph[]): boolean {
  if (!at || paragraphs[at - 1]?.text.trim()) return false;
  const extent = node.getElementsByTagName('wp:extent')[0];
  const w = Number(extent?.getAttribute('cx')), h = Number(extent?.getAttribute('cy'));
  if (!(w >= 14 * 360000 && h >= 19 * 360000 && h > w)) return false;
  if (paragraphs.slice(at).some(p => p.text.trim())) return false;
  const previous = paragraphs.slice(0, at - 1).reverse().find(p => p.text.trim());
  return !!previous && IMAGE_CAPTION.test(previous.text) && /https?:\/\//i.test(previous.text)
    && paragraphs.some(p => /^(?:[\d.]+\s+)?(?:popis slika|list of figures)$/i.test(p.text.trim()));
}

/** Eksplicitno označen logotip na naslovnici, čak i kad granica korica nije pouzdana. */
export function markedCoverLogo(node: Element, at: number | undefined, paragraphs: readonly TextParagraph[]): boolean {
  if (!at || at > 12) return false;
  const meta = node.getElementsByTagName('wp:docPr')[0];
  if (!['name','title','descr'].some(k => /\b(?:logo|logotip|grb)\b/i.test(meta?.getAttribute(k) ?? ''))) return false;
  const front = paragraphs.slice(0, 20);
  return front.some(p => /^(?:sveučilište|veleučilište|fakultet|university of)\b/i.test(p.text.trim()))
    && !front.some(p => p.index <= at && /^(?:[\d.]+\s+)?(?:uvod|introduction|sažetak|abstract)$/i.test(p.text.trim()))
    && !front.some(p => Math.abs(p.index - at) <= 2 && IMAGE_CAPTION.test(p.text));
}

/** Wordov BIBLIOGRAPHY može prikazati numerirane izvore u tablici unutar kontrole sadržaja. */
export function bibliographyTable(table: Element): boolean {
  const parent = table.parentNode;
  if (parent?.nodeName !== 'w:sdtContent') return false;
  const container = parent as Element;
  if (container.getElementsByTagName('w:tbl').length !== 1) return false;
  const code = Array.from(container.getElementsByTagName('w:instrText')).map(n => n.textContent).join('');
  if (!/^\s*BIBLIOGRAPHY\b/i.test(code)) return false;
  const rows = Array.from(table.getElementsByTagName('w:tr'));
  return rows.length > 0 && rows.every(row => {
    const cells = row.getElementsByTagName('w:tc');
    return cells.length === 2 && /^\s*\[\d+\]\s*$/.test(cells[0].textContent ?? '');
  });
}
