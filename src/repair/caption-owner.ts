/** Koji natpis pripada kojoj tablici, slici ili grafikonu. Isto pravilo koriste analiza i popravak. */
export type CaptionedKind = 'table' | 'figure' | 'chart';

export interface BodyItem {
  /** Vrsta elementa na ovom mjestu tijela rada. */
  element?: CaptionedKind | null;
  /** Vrsta natpisa u ovom odlomku. */
  caption?: CaptionedKind | null;
}

/**
 * U nizu [slika][natpis][slika][natpis] natpis stoji i ispod prve i iznad druge slike. Strana se zato
 * bira za cijeli rad po vecini (kad je izjednaceno: tablica iznad, slika ispod), a druga strana vrijedi
 * samo kad natpis ondje ne pripada susjedu. Svaki natpis ima najvise jednog vlasnika.
 */
export function captionOwners(items: readonly BodyItem[]): Map<number, number> {
  const owners = new Map<number, number>();
  const taken = new Set<number>();
  for (const kind of ['table', 'figure', 'chart'] as const) {
    const elements = items.flatMap((item, i) => (item.element === kind ? [i] : []));
    const captionAt = (i: number): boolean => items[i]?.caption === kind;
    const above = elements.filter((i) => captionAt(i - 1)).length;
    const below = elements.filter((i) => captionAt(i + 1)).length;
    const side = above === below ? (kind === 'table' ? -1 : 1) : above > below ? -1 : 1;
    const rest: number[] = [];
    for (const i of elements) {
      if (captionAt(i + side) && !taken.has(i + side)) { owners.set(i, i + side); taken.add(i + side); } else rest.push(i);
    }
    for (const i of rest) if (captionAt(i - side) && !taken.has(i - side)) { owners.set(i, i - side); taken.add(i - side); }
  }
  return owners;
}

/**
 * Smije li popravak natpis ispisati iznova. Polje, fusnota, citat, poveznica, oznaka na koju tekst upucuje
 * ili kurziv na jednoj rijeci bili bi izgubljeni, pa takav natpis ostaje autorov.
 */
export function isPlainCaption(xml: string): boolean {
  const body = xml.replace(/<w:bookmarkStart\b[^>]*w:name="_GoBack"[^>]*\/>/g, '');
  if (!/<w:t[\s>]/.test(body) || /<w:(?:fldChar|fldSimple|instrText|footnoteReference|endnoteReference|hyperlink|bookmarkStart|sdt|ins|del|moveFrom|moveTo|drawing|pict|object|commentReference|sym)\b|<m:oMath\b/.test(body)) return false;
  const looks = new Set([...body.matchAll(/<w:r(?=[\s>])[\s\S]*?<\/w:r>/g)].map((m) => m[0]).filter((run) => /<w:t\b[^>]*>[^<]*\S/.test(run))
    .map((run) => ['b', 'i', 'vertAlign'].map((tag) => new RegExp(`<w:${tag}(?=[\\s/>])[^>]*>`).exec(run)?.[0] ?? '').join('|')));
  return looks.size <= 1;
}
