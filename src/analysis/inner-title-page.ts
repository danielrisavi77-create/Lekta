/**
 * Naslovne stranice iza korica: upute traze korice, unutarnju naslovnicu i (u doktoratu) naslovnicu na
 * drugom jeziku. Cita samo pouzdano omedjene stranice; granice naslovnice za popravak ostaju u `cover-section`.
 */
import { endsPage, firstPageParagraphs, isPlaceYear, isProse, type FrontParagraph } from '../shared/cover-section.ts';
import { normalize, sectionName } from '../utils/helpers.ts';

/** Vise redaka od ovoga nije naslovna stranica nego tekst ili popis. */
const MAX_TITLE_LINES = 25;
const words = (text: string): number => text.trim().split(/\s+/).length;

const isInstitution = (p: FrontParagraph): boolean =>
  words(p.text) <= 14 && /sveucilist|veleucilist|fakultet|akademij|university|faculty/.test(normalize(p.text));
const isWorkType = (p: FrontParagraph): boolean =>
  words(p.text) <= 5 && /(?:(?:zavrsni|diplomski|doktorski|specijalisticki)rad|disertacija|thesis|dissertation)$/.test(normalize(p.text));
/** Tocni nazivi: "Uvođenje eura" i "Sažetak jedne krize" su naslovi radova, ne dijelovi rada. */
const OTHER_PARTS = new Set(['sazetak', 'abstract', 'summary', 'sadrzaj', 'contents', 'tableofcontents', 'uvod', 'introduction', 'kljucnerijeci', 'keywords',
  'zahvala', 'zahvale', 'zahvalnica', 'posveta', 'predgovor', 'izjava', 'potvrda', 'acknowledgments', 'acknowledgements', 'preface', 'foreword']);
/** "Sažetak: tekst", "Izjava o autorstvu", "Potvrda o predaji". */
const OTHER_PART_LINE = /^\s*(?:(?:sažetak|abstract|summary|uvod|ključne riječi|keywords)\s*:|(?:izjava|potvrda)\s+o\s)/i;
/** Naslov ili recenica dijela koji nije naslovnica: sazetak, sadrzaj, uvod, zahvala, izjava, potvrda. */
const opensOtherPart = (p: FrontParagraph): boolean => OTHER_PARTS.has(sectionName(p.text))
  || OTHER_PART_LINE.test(p.text) || /izjavljuj/.test(normalize(p.text));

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

/** Oznaka mentora i ostatak retka: "Mentorica: ...", "Mentor(i) ...", "Student: X  Mentor: Y", "Ime i prezime mentora: ...". */
const MENTOR_LABEL = /^\s*(?:ko|su)?mentor(?:ic[ae]|i|\((?:i|ica|s)\)|\/(?:i|ica))?(?!\p{L})\s*:?(.*)$/iu;
const MENTOR_INLINE = /(?<!\p{L})(?:ko|su)?mentor(?:ic[ae]|a|i|\((?:i|ica|s)\)|\/(?:i|ica))?\s*:(.*)$/iu;
/** Ime i prezime ili inicijal i prezime, bilo gdje u retku iza akademskog zvanja. */
const FULL_NAME = /(?<!\p{L})(?:\p{Lu}\p{L}+|\p{Lu}\.)[\s-]+\p{Lu}\p{L}+/u;
/** Redak koji je cijeli ime: do cetiri rijeci velikim pocetnim slovom iza neobaveznih zvanja. */
const NAME_ROW = /^\s*(?:\p{L}+\.(?:\s*art\.)?,?\s*)*(?:\p{Lu}[\p{L}-]*\.?\s*){2,4}(?:,.*)?$/u;

function namesMentor(rows: readonly FrontParagraph[], i: number): boolean {
  const text = rows[i].text;
  const rest = (MENTOR_LABEL.exec(text) ?? MENTOR_INLINE.exec(text))?.[1];
  if (rest === undefined || words(text) > 14) return false;
  if (rest.trim()) return FULL_NAME.test(rest);
  // Prazna oznaka vrijedi samo kad ime stoji u sljedecem retku.
  const next = rows[i + 1];
  return !!next && NAME_ROW.test(next.text) && !isInstitution(next) && !isWorkType(next) && !isPlaceYear(next.text);
}

/** Oznaka mentora s imenom na unutarnjoj naslovnici; naslov, prazna oznaka i recenica o mentoru ne vrijede. */
export const mentorOnInnerTitlePage = (paragraphs: readonly FrontParagraph[]): boolean =>
  innerTitlePages(paragraphs).some((page) => {
    const rows = page.filter((p) => p.text.trim());
    return rows.some((_, i) => namesMentor(rows, i));
  });

/**
 * Indeks zadnjeg odlomka uzastopnih naslovnih stranica od pocetka rada; 0 kad ni prva to nije.
 * `sectionEnds`: odlomci koji nose prijelom odjeljka; prazni redci iza njega pripadaju tijelu, ne naslovnici.
 */
export function titlePagesEnd(paragraphs: readonly FrontParagraph[], sectionEnds: ReadonlySet<number> = new Set()): number {
  const front = firstPageParagraphs(paragraphs);
  if (!front.confident || !isTitlePage(front)) return 0;
  let end = (innerTitlePages(paragraphs).at(-1) ?? front).filter((p) => p.text.trim()).at(-1)?.index ?? 0;
  // Prazan odlomak iza zadnje naslovnice cesto nosi samo prijelom odjeljka.
  for (const p of paragraphs) if (p.index === end + 1 && !p.text.trim() && !sectionEnds.has(end)) end = p.index;
  return end;
}

/** Kratak odjeljak bez recenica i bez drugog dijela rada: mozda naslovnica kojoj nedostaje ustanova, vrsta rada ili godina. */
const maybeTitlePage = (rows: readonly FrontParagraph[]): boolean =>
  rows.length <= MAX_TITLE_LINES && !rows.some((p) => isProse(p) || opensOtherPart(p));

interface TitleSection { paragraphIndex?: number | null; titlePages?: true | 'partial'; maybeTitlePage?: true }

/** Oznacava odjeljke s naslovnim stranicama i, samo ispred prvog drugog dijela rada, one koji bi to mogli biti. */
export function markTitleSections(sections: readonly TitleSection[], paragraphs: readonly FrontParagraph[]): void {
  const end = titlePagesEnd(paragraphs, new Set(sections.flatMap((s) => s.paragraphIndex ?? [])));
  let from = 0, front = true;
  for (const s of sections.slice(0, -1)) {
    const to = s.paragraphIndex ?? paragraphs.length;
    const rows = paragraphs.slice(from, to).filter((p) => p.text.trim());
    if (from < end) s.titlePages = to <= end ? true : 'partial';
    else if (rows.length && front && maybeTitlePage(rows)) s.maybeTitlePage = true;
    if (s.titlePages === 'partial' || (rows.length && !s.titlePages && !s.maybeTitlePage)) front = false;
    from = to;
  }
  // Zadnji odjeljak je tijelo rada; s naslovnim stranicama moze biti samo zajednicki.
  const last = sections.at(-1);
  if (last && from < end) last.titlePages = 'partial';
}
