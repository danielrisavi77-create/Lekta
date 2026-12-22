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

export interface FrontParagraph { index: number; text: string; pageBreakAfter?: boolean; headingLevel?: number | null }

/** Odlomci do prvog prijeloma stranice; `confident` je lazan kad pouzdanog prijeloma nema. */
export function firstPageParagraphs<T extends { text: string; pageBreakAfter?: boolean }>(paragraphs: readonly T[]): T[] & { confident: boolean } {
  const out: T[] = [];
  let nonempty = 0;
  let confident = false;
  for (const p of paragraphs) {
    out.push(p);
    if (p.text) nonempty++;
    if (p.pageBreakAfter && nonempty >= 2) { confident = true; break; }
    if (out.length >= 55) break;
  }
  return Object.assign(out, { confident });
}

/** Naslov koji sigurno pripada tijelu rada: uvod ili numerirano poglavlje ("1. ", "2.1. ", "IV. "). */
function isChapterHeading(p: FrontParagraph): boolean {
  return p.headingLevel != null && (/^\s*(?:\d+(?:\.\d+)*|[IVXLCDM]+)\.\s/.test(p.text) || /^(?:uvod|introduction)/.test(sectionName(p.text)));
}

/**
 * Indeksi odlomaka naslovnice, istom granicom kojom se boduje njezin raspored (`title.layout`). Dijele ih
 * provjera poravnanja naslova i popravak, da naslov rada na naslovnici nijedno ne vuce ulijevo. Bez
 * pouzdanog prijeloma nema ni naslovnice, a rad koji pocinje poglavljem ne izuzima to poglavlje.
 */
export function coverParagraphIndices(paragraphs: readonly FrontParagraph[]): Set<number> {
  const front = firstPageParagraphs(paragraphs);
  if (!front.confident) return new Set();
  const chapter = front.findIndex(isChapterHeading);
  return new Set((chapter < 0 ? front : front.slice(0, chapter)).map((p) => p.index));
}
