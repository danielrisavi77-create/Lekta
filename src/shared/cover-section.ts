import { normalize, sectionName } from '../utils/helpers.ts';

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
export const endsPage = (p: PageParagraph): boolean => p.pageEnd ?? p.pageBreakAfter === true;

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

/** Nazivi prednjih dijelova i uvoda. Tocan naziv: "Uvodenje eura" i "Sadrzaj vitamina C" su naslovi rada. */
const FRONT_SECTIONS = new Set(['sadrzaj', 'contents', 'tableofcontents', 'sazetak', 'abstract', 'summary', 'kljucnerijeci', 'keywords']);
const INTRO = new Set(['uvod', 'introduction']);
/** Dijelovi izmedju naslovnice i sadrzaja: njihov naslov nije pocetak rada. */
const PRELIMINARY = /^(?:zahval|posvet|predgovor|izjava|acknowledg|preface|foreword)/;

export const isPreliminary = (text: string): boolean => PRELIMINARY.test(sectionName(text));

/** Oznaka koja sama po sebi zapocinje rad: poglavlje (uvod, broj, `w:numPr`) ili sazetak odnosno sadrzaj. */
function startKind(p: FrontParagraph): 'chapter' | 'section' | null {
  if (!p.text) return null;
  const name = sectionName(p.text);
  if (INTRO.has(name)) return 'chapter';
  if (FRONT_SECTIONS.has(name) || /^\s*(?:sažetak|abstract|summary)\s*:/i.test(p.text)) return 'section';
  if (p.headingLevel == null) return null;
  return p.numbered === true || /^uvodn/.test(name)
    || /^\s*(?:(?:\d+(?:\.\d+)*|[IVX]+)\.\s|1\s|(?:uvod\s+(?:i|u\s+rad)|poglavlje|chapter)\s)/i.test(p.text) ? 'chapter' : null;
}

/** Recenica teksta: barem pet rijeci sa zavrsnim znakom, nije naslov ni centrirana. Raspored naslovnice je ne mjeri. */
export function isProse(p: FrontParagraph): boolean {
  const align = p.align ?? p.pProps?.align ?? null;
  return p.headingLevel == null && !['center', 'right', 'end'].includes(align ?? '')
    && /[.!?:][)"”»]?\s*$/.test(p.text) && !isPlaceYear(p.text) && p.text.trim().split(/\s+/).length >= 5;
}

/** Redak "Zagreb, 2026.": kraj naslovnice. */
export function isPlaceYear(text: string): boolean {
  const words = text.trim().split(/\s+/).length;
  return words <= 7 && /^\s*\p{Lu}[^\d]*(?:\d{1,2}\.\s*[^\d]*)?(?:19|20)\d{2}\.?(?:\s*godin[ae]\.?)?\s*$/u.test(text) && (words <= 3 || text.includes(','));
}

/** Datum bez mjesta na dnu naslovnice: "2026.", "rujan 2026.", "Akademska godina 2025./2026.". */
const isDateLine = (text: string): boolean => /^\s*(?:\p{L}+\.?\s+){0,2}(?:19|20)\d{2}(?:\.?\s*\/\s*(?:\d{2}|\d{4}))?\.?\s*$/u.test(text);

/** Redak koji navodi ustanovu, vrstu rada, mentora ili studenta. */
export function isCoverLine(p: FrontParagraph): boolean {
  if (!p.text || p.text.trim().split(/\s+/).length > 14 || /[.!?]\s*$/.test(p.text) && !/:/.test(p.text)) return false;
  return /sveucilist|veleucilist|fakultet|akademij|visokaskola|university|faculty|polytechnic/.test(normalize(p.text))
    || /^(?:zavrsni|diplomski|doktorski|seminarski|specijalisticki|magistarski)(?:ispecijalisticki)?rad$|^(?:doktorska)?disertacija$|^(?:ko)?mentor|^student|^jmbag|^pristupni/.test(normalize(p.text));
}

/** Od cetvrte recenice odsjecak je tekst (rad ili upute), ne naslovnica. */
const MAX_COVER_PROSE = 4;

/** Najvise rijeci u recenicama naslovnice; stranica poglavlja ima vise. */
const MAX_COVER_WORDS = 120;

const wordCount = (text: string): number => text.trim().split(/\s+/).length;

/** Izjava o predaji na engleskoj naslovnoj stranici, ustaljena formula ("Thesis submitted to ... in partial fulfilment"). */
const isSubmission = (text: string): boolean =>
  /inpartialfulfil|^(?:this|a)?(?:bachelor|master|final|diploma|graduate|undergraduate|doctoral)?s?(?:thesis|dissertation)(?:is|was)?(?:submitted|presented)/.test(normalize(text));

/** Zadnji redak naslovnice u odsjecku. */
function coverEvidence(page: readonly FrontParagraph[]): { last: number; placeYear: number } {
  let last = -1;
  let placeYear = -1;
  let prose = 0;
  for (let i = 0; i < page.length && prose < MAX_COVER_PROSE; i++) {
    if (isProse(page[i])) prose++;
    else if (page[i].headingLevel == null && isPlaceYear(page[i].text)) { last = i; placeYear = i; }
    else if (isCoverLine(page[i])) last = i;
  }
  return { last, placeYear };
}

const isTitleLike = (p: FrontParagraph): boolean => p.headingLevel != null && !!p.text && !PRELIMINARY.test(sectionName(p.text));

/** Podnaslov naslova `title`: dublja razina bez broja. Numerirani su potpoglavlje. */
const isSubtitle = (p: FrontParagraph, title: FrontParagraph): boolean =>
  (p.headingLevel ?? 0) > (title.headingLevel ?? 0) && p.numbered !== true && !/^\s*\d/.test(p.text);

/** Redni broj na pocetku naslova ("2. Razrada", "2 Razrada", "II. Razrada", "Poglavlje 2: Razrada"); bez njega 0. */
function ordinal(text: string): number {
  const m = text.replace(/^\s*(?:poglavlje|chapter)\s+(\d+|[IVX]+)(?![\p{L}\d])[.:)]*\s*/iu, (_m, value: string) => `${value.toUpperCase()}. `).match(/^\s*(?:(\d+)\.?|([IVX]+)\.)\s/);
  return m ? (m[1] ? Number(m[1]) : ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'].indexOf(m[2])) : 0;
}

/**
 * Moze li numerirani naslov ispred kojeg naslova rada jos nema biti naslov rada: do `end` (sljedeci naslov ili
 * kraj prve stranice, `pageEnd`) nema dovoljno teksta za poglavlje, a sljedeci naslov ne nastavlja njegov broj
 * niti mu je podnaslov. `closed`: stranicu ustanove zatvara redak naslovnice, pa kolicina teksta nije bitna. Unutar iste stranice treba i redak naslovnice.
 * `coverBelow`: redak naslovnice stoji ispod naslova, iza zadnje recenice.
 */
function isLoneTitle(paragraphs: readonly FrontParagraph[], mark: number, end: number, pageEnd: number, closed: boolean, coverBelow: boolean): boolean {
  const own = paragraphs.slice(mark + 1, end);
  const prose = own.filter(isProse);
  if (!closed && (prose.length >= MAX_COVER_PROSE || prose.reduce((sum, p) => sum + wordCount(p.text), 0) > MAX_COVER_WORDS)) return false;
  const following = paragraphs.slice(end).find((p) => isTitleLike(p));
  if (!following) return pageEnd >= 0;
  const number = ordinal(following.text);
  if (number > 1 && number === ordinal(paragraphs[mark].text) + 1 || /^\s*\d+\.\d/.test(following.text)) return false;
  const covered = coverEvidence(paragraphs.slice(0, mark)).last >= 0 || coverEvidence(own).last >= 0;
  // Dva automatski numerirana naslova iste razine dva su poglavlja kad retka naslovnice nema ili kad ispod prvoga stoji samo tekst.
  // Ispred uvoda poglavlje s tekstom ne stoji: ondje je to naslov rada s recenicom ispod.
  if ((!covered || !INTRO.has(sectionName(following.text)) && prose.length > 0 && !coverBelow && coverEvidence(own).last < 0) && paragraphs[mark].numbered && following.numbered && following.headingLevel === paragraphs[mark].headingLevel) return false;
  if (pageEnd >= 0) return true;
  const deeper = (following.headingLevel ?? 0) > (paragraphs[mark].headingLevel ?? 0);
  if (deeper && !INTRO.has(sectionName(following.text)) && number !== 1) return false;
  return covered;
}

interface FrontZones { start: number; uncertain: Set<number>; ambiguous: boolean; firstPageEnd: number }

/**
 * Tri ishoda za naslove na pocetku dokumenta: naslovnica (ispred `start`), poglavlje (od `start`) i
 * nesigurno (`uncertain`, mjesta u polju). Nesiguran naslov popravak nikad ne pomice, a analiza ga pokazuje
 * za rucnu provjeru: pogresno pomaknut naslov rada je gori od neponudjenog popravka.
 */
function frontZones(paragraphs: readonly FrontParagraph[]): FrontZones {
  const n = paragraphs.length;
  const uncertain = new Set<number>();
  const front = firstPageParagraphs(paragraphs);
  const next = (from: number, test: (p: FrontParagraph, i: number) => boolean, to = n): number => {
    for (let i = from; i < to; i++) if (test(paragraphs[i], i)) return i;
    return -1;
  };
  const doubt = (from: number, to: number) => { for (let i = from; i < to; i++) if (isTitleLike(paragraphs[i])) uncertain.add(i); };
  /**
   * Iza zadnje recenice na stranici naslova stoji redak naslovnice (mjesto, godina, mentor): to je naslovnica,
   * koliko god recenica imala. Ispod njega smije biti i redak za potpis.
   */
  const closedByCoverLine = (heading: number, to = n): boolean => {
    let closed = false;
    for (let i = heading + 1; i < to && !paragraphs[i].pageStart && !endsPage(paragraphs[i - 1]); i++) {
      const p = paragraphs[i];
      if (startKind(p) !== null) break;
      if (p.headingLevel != null || isProse(p)) closed = false;
      else if (isPlaceYear(p.text) || isCoverLine(p) || /^\p{Lu}[\p{L} -]{2,30}$/u.test(p.text.trim()) || isDateLine(p.text)) closed = true;
    }
    return closed;
  };
  /**
   * Ima li naslov iza sebe tekst na istoj stranici: recenicu, a uz `body` vise nego sto stane na naslovnicu.
   * Bez njega na omedjenoj stranici nije poglavlje: naslov rada ispod recenice i engleski naslov na zasebnoj
   * stranici izgledaju jednako. `own`: tekst mora biti ispred sljedeceg naslova (prva stranica); inace broji i
   * tekst iza podnaslova, ali ne iza uvoda.
   */
  const hasText = (heading: number, own: boolean, body: boolean): boolean => {
    if (body && closedByCoverLine(heading)) return false;
    let prose = 0;
    let words = 0;
    for (let i = heading + 1; i < n; i++) {
      const p = paragraphs[i];
      if (p.pageStart || endsPage(paragraphs[i - 1])) return false;
      if (isProse(p)) {
        prose++;
        words += wordCount(p.text);
        if (!body || prose >= MAX_COVER_PROSE || words > MAX_COVER_WORDS) return true;
      }
      const subheading = /^\s*\d+\.\d/.test(p.text) || (p.headingLevel ?? 0) > (paragraphs[heading].headingLevel ?? 0);
      if (INTRO.has(sectionName(p.text)) || (p.headingLevel != null && !subheading && (own || /^\s*[1I]\.?\s/.test(p.text)))) return false;
    }
    return !body && !endsPage(paragraphs[n - 1]);
  };
  /** Prvi naslov koji ima tekst je poglavlje; oni ispred njega su nesigurni. */
  const firstChapter = (from: number, to: number, own: boolean, body = false): number => {
    const start = next(from, (p, i) => isTitleLike(p) && startKind(p) !== 'section' && hasText(i, own, body), to);
    doubt(from, start < 0 ? to : start);
    return start;
  };
  /** Naslovi do prve recenice su nesigurni, prvi naslov s tekstom iza nje je poglavlje. */
  const undecided = (from: number, to: number, body: boolean): number => {
    const prose = next(from, isProse, to);
    doubt(from, prose < 0 ? to : prose);
    return prose < 0 ? -1 : firstChapter(prose, to, true, body);
  };
  let ambiguous = false;
  let end = 0;
  /**
   * Iza naslovnice moze stajati jos naslovnih stranica s numeriranim naslovom: ponovljena (isti naslov) ili
   * engleska (zatvara je redak naslovnice, bez teksta i drugog naslova). Njihov naslov nije pocetak rada.
   */
  const skipTitlePages = (from: number): number => {
    let at = from;
    while (at >= 0 && startKind(paragraphs[at]) === 'chapter' && !INTRO.has(sectionName(paragraphs[at].text))) {
      const title = paragraphs[at];
      let stop = at + 1;
      while (stop < n && !(isTitleLike(paragraphs[stop]) && !isSubtitle(paragraphs[stop], title)) && !paragraphs[stop].pageStart && !endsPage(paragraphs[stop - 1])) stop++;
      if (stop === n && !endsPage(paragraphs[n - 1])) break;
      const own = paragraphs.slice(at + 1, stop);
      const prose = own.filter((p) => isProse(p) && !isSubmission(p.text));
      const short = prose.length < MAX_COVER_PROSE && prose.reduce((sum, p) => sum + wordCount(p.text), 0) <= MAX_COVER_WORDS;
      const repeated = paragraphs.slice(0, at).some((p, i) => (i < front.length || isTitleLike(p)) && normalize(p.text) === normalize(title.text));
      const closed = closedByCoverLine(at, stop);
      const bounded = stop === n || paragraphs[stop].pageStart || endsPage(paragraphs[stop - 1]);
      // Bez prijeloma stranice: iza numeriranog naslova bez teksta brojanje prestaje ili pocinje ispocetka, pa to nije bilo poglavlje.
      const restarts = !prose.length && stop < n && (startKind(paragraphs[stop]) !== 'chapter' || INTRO.has(sectionName(paragraphs[stop].text)) || ordinal(paragraphs[stop].text) === 1);
      // Kratki retci ispod "1. Popis kratica" nalikuju naslovnici, ali "2. ..." iza njih nastavlja brojanje poglavlja.
      const continued = stop < n && coverEvidence(own).placeYear < 0 && ordinal(title.text) > 0
        && (ordinal(paragraphs[stop].text) === ordinal(title.text) + 1 || /^\s*\d+\.\d/.test(paragraphs[stop].text));
      const foreign = closed && !continued && (bounded ? !prose.length || (short && coverEvidence(own).placeYear >= 0) : restarts);
      if (!foreign && !(repeated && (closed || short))) break;
      doubt(at, stop);
      if (ambiguous) end = stop;
      at = next(stop, (p) => startKind(p) !== null);
    }
    return at;
  };
  const result = (start: number, ambiguous = false, firstPageEnd = front.length): FrontZones => ({ start, uncertain, ambiguous, firstPageEnd });

  let mark = next(0, (p) => startKind(p) !== null);
  const markKind = mark < 0 ? null : startKind(paragraphs[mark]);
  if (mark >= 0 && mark < front.length) {
    // "Sadrzaj" ispred naslovnice ili naslov rada nalik poglavlju ("1. svjetski rat"): oznaka je okruzena naslovnicom.
    const chapter = next(mark + 1, (p) => startKind(p) === 'chapter');
    end = Math.min(front.length, chapter < 0 ? n : chapter);
    const before = coverEvidence(paragraphs.slice(0, mark));
    const after = coverEvidence(paragraphs.slice(mark + 1, end));
    const titled = before.placeYear >= 0 || next(0, isTitleLike, mark) >= 0;
    if (markKind === 'section') {
      ambiguous = after.last >= 0;
      if (!ambiguous && !titled && before.last < 0 && paragraphs.slice(0, mark).filter((p) => p.text).length <= 1) {
        // Sazetak ispred naslovnice: naslov rada tek slijedi, a prvi naslov iza sazetka moze biti upravo on.
        // Vise redaka ispred sazetka vec jest naslovnica (naslov, autor), iako nije oblikovan kao naslov.
        ambiguous = true;
        const heading = next(mark + 1, (p) => isTitleLike(p) && startKind(p) === null, end);
        if (heading >= 0) end = heading + 1;
      }
    } else {
      ambiguous = front.confident && after.placeYear >= 0 && before.last >= 0;
      if (!ambiguous && !titled && !INTRO.has(sectionName(paragraphs[mark].text))) {
        // Podnaslov na naslovnici koju zatvara njezin redak ("Zagreb") ne prekida naslovnicu.
        // Bez prijeloma stranice redak naslovnice mora stajati ispred prve recenice.
        const prose = next(mark + 1, isProse, end);
        const closed = before.last >= 0 && (front.confident || prose < 0 ? closedByCoverLine(mark)
          : next(mark + 1, (p) => p.headingLevel == null && !isProse(p) && (isPlaceYear(p.text) || isCoverLine(p)), prose) >= 0);
        const heading = next(mark + 1, (p) => isTitleLike(p) && !(closed && isSubtitle(p, paragraphs[mark])), end);
        if (heading >= 0) end = heading;
        const pageEnd = front.confident && end === front.length ? end : -1;
        ambiguous = isLoneTitle(paragraphs, mark, end, pageEnd, pageEnd >= 0 && before.last >= 0 && closedByCoverLine(mark), closedByCoverLine(mark, end));
      }
    }
    if (ambiguous) {
      doubt(0, end);
      mark = skipTitlePages(next(end, (p) => (markKind === 'section' && after.last < 0 ? startKind(p) === 'chapter' : startKind(p) !== null)));
    }
  } else if (front.confident && coverEvidence(front).last >= 0) mark = skipTitlePages(mark);
  const firstPageEnd = Math.min(front.length, mark < 0 ? n : mark);
  let position = firstPageEnd;
  const whole = front.confident && firstPageEnd === front.length;
  if (!ambiguous) {
    const page = paragraphs.slice(0, firstPageEnd);
    const closed = front.confident || firstPageEnd === mark;
    const { last, placeYear } = coverEvidence(page);
    const later = next(last + 1, isTitleLike, firstPageEnd);
    let start = -1;
    if (last < 0) start = undecided(0, firstPageEnd, whole);
    else if (later >= 0) {
      if (placeYear === last && next(0, isTitleLike, last) >= 0) start = firstChapter(later, firstPageEnd, false, whole);
      else if (!closed || next(last + 1, isProse, firstPageEnd) >= 0) start = undecided(last + 1, firstPageEnd, closed);
    }
    if (start >= 0) return result(start, false, Math.min(firstPageEnd, start));
  } else if (end < firstPageEnd) {
    const start = firstChapter(end, firstPageEnd, false, whole);
    if (start >= 0) return result(start, true, end);
  }

  const coverTitles = new Set(paragraphs.slice(0, position).filter(isTitleLike).map((p) => normalize(p.text)));
  const coverLines = new Set(paragraphs.slice(0, position).filter((p) => p.headingLevel == null && p.text).map((p) => normalize(p.text)));
  while (position < n && position !== mark) {
    let pageEnd = position + 1;
    while (pageEnd < n && pageEnd !== mark && !paragraphs[pageEnd].pageStart && !endsPage(paragraphs[pageEnd - 1])) pageEnd++;
    const page = paragraphs.slice(position, pageEnd);
    const lines = page.filter((p) => p.headingLevel == null);
    const evidence = coverEvidence(lines);
    const bounded = pageEnd < n || endsPage(paragraphs[n - 1]);
    const cover = bounded && (evidence.placeYear >= 0 || (evidence.last >= 0 && !page.some(isProse))
      || page.some((p) => isTitleLike(p) && coverTitles.has(normalize(p.text))));
    // Prvi naslov na stranici iza naslovnice je pocetak rada, i kad je odlomak ispod njega kratak.
    // Engleska naslovna stranica s recenicom: redak naslovnice, izjava o predaji ili redak s prve stranice (autor).
    const titlePage = bounded && (evidence.last >= 0 || lines.some((p) => isSubmission(p.text) || (!isProse(p) && wordCount(p.text) >= 2 && coverLines.has(normalize(p.text)))));
    const heading = cover ? -1 : firstChapter(position, pageEnd, false, titlePage);
    if (heading >= 0) return result(heading, ambiguous, firstPageEnd);
    position = pageEnd;
  }
  return result(mark, ambiguous, firstPageEnd);
}

/**
 * Naslovnica ciji se raspored boduje (`title.layout`): prva stranica, ali nikad dalje od pocetka rada.
 * Uvijek je podskup `coverParagraphIndices`, pa popravak ne moze pomaknuti ono sto se ovdje mjeri.
 */
export function titlePageParagraphs<T extends FrontParagraph>(paragraphs: readonly T[]): T[] & { confident: boolean } {
  const zones = frontZones(paragraphs);
  const page = paragraphs.slice(0, zones.firstPageEnd);
  const prose = page.filter(isProse).length;
  const confident = firstPageParagraphs(paragraphs).confident && !zones.ambiguous && page.filter((p) => p.text).length >= 2
    && prose < (coverEvidence(page).last >= 0 ? MAX_COVER_PROSE : 1);
  return Object.assign(page, { confident });
}

/** Indeksi odlomaka pouzdano omedjene naslovnice; prazno kad se ona ne prepozna. Naslov rada ondje nije poglavlje. */
export function confidentTitlePageIndices(paragraphs: readonly FrontParagraph[]): number[] {
  const page = titlePageParagraphs(paragraphs);
  return page.confident ? page.map((p) => p.index) : [];
}

/**
 * Indeksi odlomaka koje popravak naslova ne dira: sve ispred pocetka rada (korice, naslovna stranica,
 * zahvala) i nesigurni naslovi. Kad se pocetak rada ne prepozna, vrijedi pouzdano omedjena prva stranica.
 */
export function coverParagraphIndices(paragraphs: readonly FrontParagraph[]): Set<number> {
  const zones = frontZones(paragraphs);
  const end = zones.start >= 0 ? zones.start : firstPageParagraphs(paragraphs).confident ? zones.firstPageEnd : 0;
  return new Set(paragraphs.filter((_p, i) => i < end || zones.uncertain.has(i)).map((p) => p.index));
}

/**
 * Indeksi naslova koji jesu ili bi mogli biti naslov rada: naslovi iz `coverParagraphIndices` bez prednjih
 * dijelova ("Sazetak", "Zahvala"). Njihov se tekst ne mijenja.
 */
export function coverTitleIndices(paragraphs: readonly FrontParagraph[]): Set<number> {
  const cover = coverParagraphIndices(paragraphs);
  return new Set(paragraphs.filter((p) => cover.has(p.index) && isTitleLike(p) && startKind(p) !== 'section').map((p) => p.index));
}

/** Indeksi naslova za koje se ne zna jesu li naslov rada ili poglavlje; podskup `coverParagraphIndices`. */
export function uncertainHeadingIndices(paragraphs: readonly FrontParagraph[]): Set<number> {
  return new Set([...frontZones(paragraphs).uncertain].map((i) => paragraphs[i].index));
}
