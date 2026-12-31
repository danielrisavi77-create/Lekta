/**
 * Naslovne stranice iza korica: upute traze korice, unutarnju naslovnicu i (u doktoratu) naslovnicu na
 * drugom jeziku. Cita samo pouzdano omedjene stranice; granice naslovnice za popravak ostaju u `cover-section`.
 */
import { endsPage, firstPageParagraphs, isPlaceYear, isPreliminary, isProse, type FrontParagraph } from '../shared/cover-section.ts';
import { normalize, sectionName } from '../utils/helpers.ts';

/** Vise redaka od ovoga nije naslovna stranica nego tekst ili popis. */
const MAX_TITLE_LINES = 25;
const words = (text: string): number => text.trim().split(/\s+/).length;

const isInstitution = (p: FrontParagraph): boolean =>
  words(p.text) <= 14 && /sveucilist|veleucilist|fakultet|akademij|university|faculty/.test(normalize(p.text));
const isWorkType = (p: FrontParagraph): boolean =>
  words(p.text) <= 5 && /(?:(?:zavrsni|diplomski|doktorski|specijalisticki)rad|disertacija|thesis|dissertation)$/.test(normalize(p.text));
/** Naslov ili recenica dijela koji nije naslovnica: sazetak, sadrzaj, uvod, zahvala, izjava. */
const opensOtherPart = (p: FrontParagraph): boolean => isPreliminary(p.text)
  || /^(?:sazetak|abstract|summary|sadrzaj|contents|tableofcontents|uvod|introduction|kljucnerijeci|keywords)/.test(sectionName(p.text))
  || /izjavljuj/.test(normalize(p.text));

/** Ustanova uz vrstu rada ili mjesto i godinu, bez teksta i bez naslova drugog dijela. */
function isTitlePage(page: readonly FrontParagraph[]): boolean {
  const text = page.filter((p) => p.text.trim());
  if (text.some(opensOtherPart)) return false;
  return text.length <= MAX_TITLE_LINES && text.filter(isProse).length <= 1
    && text.some(isInstitution) && text.some((p) => isWorkType(p) || isPlaceYear(p.text));
}

/** Uzastopne naslovne stranice iza prve stranice; prazno kad prva stranica nema pouzdan kraj. */
export function innerTitlePages<T extends FrontParagraph>(paragraphs: readonly T[]): T[][] {
  const front = firstPageParagraphs(paragraphs);
  const pages: T[][] = [];
  if (!front.confident) return pages;
  let page: T[] = [];
  for (const [i, p] of paragraphs.entries()) {
    if (i < front.length) continue;
    page.push(p);
    const next = paragraphs[i + 1];
    if (!next || !(endsPage(p) || next.pageStart)) continue;
    if (page.some((row) => row.text.trim())) {
      if (!isTitlePage(page)) break;
      pages.push(page);
    }
    page = [];
  }
  return pages;
}

/** Mentor u retku unutarnje naslovnice; recenica koja ga samo spominje ne vrijedi. */
export const mentorOnInnerTitlePage = (paragraphs: readonly FrontParagraph[]): boolean =>
  innerTitlePages(paragraphs).some((page) => page.some((p) => !isProse(p) && words(p.text) <= 14 && /(?<!\p{L})(?:ko)?mentor/iu.test(p.text)));

/** Indeks zadnjeg odlomka uzastopnih naslovnih stranica od pocetka rada; 0 kad ni prva to nije. */
export function titlePagesEnd(paragraphs: readonly FrontParagraph[]): number {
  const front = firstPageParagraphs(paragraphs);
  if (!front.confident || !isTitlePage(front)) return 0;
  let end = (innerTitlePages(paragraphs).at(-1) ?? front).at(-1)?.index ?? 0;
  // Prazan odlomak iza zadnje naslovnice cesto nosi samo prijelom odjeljka.
  for (const p of paragraphs) if (p.index === end + 1 && !p.text.trim()) end = p.index;
  return end;
}
