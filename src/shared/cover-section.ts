import { sectionName } from '../utils/helpers.ts';

/**
 * Koliko odlomaka smije obuhvatiti PRVA sekcija da bi se jos smatrala naslovnicom.
 *
 * Provjera margina prolazi kroz SVAKU zivu sekciju i oduzima 1,5 boda po odstupajucoj strani.
 * Naslovnica s vlastitim `w:sectPr` i drugacijim marginama time je obarala cijelu provjeru sa 6/6
 * na 0/6, jer odstupaju sve cetiri strane odjednom (izmjereno, vidi
 * `tests/margins-title-page-section.test.ts`). To nije rubni slucaj: `grf-doktorski`,
 * `fhs-doktorski` i `agr-doktorski` u istoj recenici iz koje je pravilo preuzeto izricito kazu
 * "Naslovnica ima drugacije margine", pa je rad koji tocno slijedi svoju uputu gubio svih 6 bodova.
 * Ucinak nije bio vezan uz profil: pada i `efzg-specijalisticki`, koji o naslovnici ne govori nista.
 *
 * Odstupanje prve sekcije zato je UPOZORENJE (jedna odbitnica), ne pad. Prag postoji da se pod
 * "naslovnicu" ne bi moglo sakriti pola rada: sekcija dulja od ovoga boduje se normalno.
 */
export const TITLE_PAGE_MAX_PARAGRAPHS = 5;

/**
 * Odlomak kako ga vidi granica naslovnice. Analiza (DOM) i popravak (XML zapis) pune ista polja, pa
 * oboje dobivaju istu granicu; istovjetnost cuva `tests/cover-boundary.test.ts`.
 */
export interface FrontParagraph {
  index: number;
  text: string;
  headingLevel?: number | null;
  /** Prijelom bilo gdje u odlomku; vrijedi kao kraj stranice kad `pageEnd` nije zadan (stari zapis). */
  pageBreakAfter?: boolean;
  /** Odlomak zapocinje stranicu: `w:pageBreakBefore` (izravno ili iz stila) ili prijelom ispred teksta. */
  pageStart?: boolean;
  /** Odlomak zavrsava stranicu: prijelom iza teksta ili kraj odjeljka koji nije `continuous`. */
  pageEnd?: boolean;
  /** Automatska numeracija (`w:numPr`, izravno ili iz stila). */
  numbered?: boolean;
  align?: string | null;
  pProps?: { align?: string | null };
}

type PageParagraph = Pick<FrontParagraph, 'text' | 'pageBreakAfter' | 'pageStart' | 'pageEnd'>;
const endsPage = (p: PageParagraph): boolean => p.pageEnd ?? p.pageBreakAfter === true;

/** Odlomci do prvog prijeloma stranice; `confident` je lazan kad pouzdanog prijeloma nema. */
export function firstPageParagraphs<T extends PageParagraph>(paragraphs: readonly T[]): T[] & { confident: boolean } {
  const out: T[] = [];
  let nonempty = 0;
  let confident = false;
  for (const p of paragraphs) {
    if (p.pageStart && nonempty >= 2) { confident = true; break; }
    out.push(p);
    if (p.text) nonempty++;
    if (endsPage(p) && nonempty >= 2) { confident = true; break; }
    if (out.length >= 55) break;
  }
  return Object.assign(out, { confident });
}

/** Pocetak sazetka, sadrzaja ili uvoda, i kad nije u stilu naslova. Tocan naziv: "Uvodenje eura" je naslov rada. */
const BODY_SECTIONS = new Set(['uvod', 'introduction', 'sadrzaj', 'contents', 'tableofcontents', 'sazetak', 'abstract', 'summary', 'kljucnerijeci', 'keywords']);
/** Dijelovi izmedju naslovnice i sadrzaja: njihov tekst nije pocetak rada. */
const PRELIMINARY = /^(?:zahval|posvet|predgovor|izjava|acknowledg|preface|foreword)/;

function startsBody(p: FrontParagraph): boolean {
  const name = sectionName(p.text);
  if (BODY_SECTIONS.has(name) || /^\s*(?:sažetak|abstract|summary)\s*:/i.test(p.text)) return true;
  if (p.headingLevel == null) return false;
  return p.numbered === true || /^uvodn/.test(name)
    || /^\s*(?:(?:\d+(?:\.\d+)*|[IVX]+)\.\s|1\s|(?:uvod\s+(?:i|u\s+rad)|poglavlje|chapter)\s)/i.test(p.text);
}

/** Tekuci tekst: cijela recenica od barem 12 rijeci koja nije centrirana ni desno. */
function isRunningText(p: FrontParagraph): boolean {
  const align = p.align ?? p.pProps?.align ?? null;
  return p.headingLevel == null && !['center', 'right', 'end'].includes(align ?? '')
    && /[.!?][)"”»]?\s*$/.test(p.text) && p.text.trim().split(/\s+/).length >= 12;
}

/**
 * Mjesto (u polju) na kojem pocinje rad: prvo poglavlje, sazetak, sadrzaj ili tekuci tekst; -1 kad ga nema.
 * Naslov neposredno iznad tekuceg teksta, na istoj stranici, pripada tom tekstu.
 */
function bodyStart(paragraphs: readonly FrontParagraph[]): number {
  let heading = -1;
  let preliminary = false;
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    if (p.pageStart || (i > 0 && endsPage(paragraphs[i - 1]))) heading = -1;
    if (!p.text) continue;
    if (startsBody(p)) return i;
    if (PRELIMINARY.test(sectionName(p.text))) { preliminary = true; heading = -1; continue; }
    if (p.headingLevel != null) { preliminary = false; if (heading < 0) heading = i; continue; }
    if (!preliminary && isRunningText(p)) return heading < 0 ? i : heading;
    heading = -1;
  }
  return -1;
}

/**
 * Naslovnica ciji se raspored boduje (`title.layout`): prva stranica, ali nikad dalje od pocetka rada.
 * Uvijek je podskup `coverParagraphIndices`, pa popravak ne moze pomaknuti ono sto se ovdje mjeri.
 */
export function titlePageParagraphs<T extends FrontParagraph>(paragraphs: readonly T[]): T[] & { confident: boolean } {
  const front = firstPageParagraphs(paragraphs);
  const start = bodyStart(paragraphs);
  const page = start < 0 ? [...front] : front.slice(0, start);
  return Object.assign(page, { confident: front.confident && page.filter((p) => p.text).length >= 2 });
}

/**
 * Indeksi svih odlomaka ispred pocetka rada (korice, naslovna stranica, zahvala). Naslove ondje pravila za
 * poglavlja ne mjere, a popravak ih ne dira. Granica ne trazi prijelom stranice; tek kad se pocetak rada ne
 * prepozna, vrijedi pouzdano omedjena prva stranica.
 */
export function coverParagraphIndices(paragraphs: readonly FrontParagraph[]): Set<number> {
  const start = bodyStart(paragraphs);
  if (start >= 0) return new Set(paragraphs.slice(0, start).map((p) => p.index));
  const front = firstPageParagraphs(paragraphs);
  return new Set(front.confident ? front.map((p) => p.index) : []);
}
