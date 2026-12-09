/**
 * Brana `heading-style-fixer`a: odlomci koji sigurno nisu naslov poglavlja.
 *
 * Audit placenog popravka (2026-12-09) nasao je tri razreda laznih kandidata, sva tri `high` i
 * predodabrana, pa ih je popravak upisivao kao Heading i oni su ulazili u sadrzaj:
 *
 *   1. ZAPIS LITERATURE "2. Barise, Nikola. Financijsko izvjescivanje ... Zagreb, 2019." na tri
 *      `effectus` dokumenta. Numerirani prefiks (+5) i kratkoca (+2) dizali su ga na prag, a
 *      `looksLikeBibliographyEntry` (src/analysis/heading-structure.ts) trazi inicijale, DOI, URL
 *      ili "(2019)", cega oblik "Prezime, Ime." nema. Posljedica: `reference.min-count` gubi zapis
 *      (3 dokumenta), `structure.heading.word-styles` pada (2 dokumenta), bod 98 -> 96.
 *   2. STAVKA RUCNOG SADRZAJA. "1. Uvod<tab>3" iskljucuje `TOC_ENTRY_TAIL`, ali tek dok tabulator
 *      postoji. Kad ga prvi prolaz popravka pretvori u razmak, drugi prolaz nakon ponovne analize
 *      vidi "1. Uvod 3" i upisuje ga kao Heading1 (izmjereno na 11 dokumenata: drugi prolaz nije
 *      bio no-op). Isto vrijedi za vodilice od tocaka ("2.1. Naslov ......... 3").
 *   3. NASTAVAK ZAPISA KOJI POCINJE GODINOM: "1995. Acta Theriologica, 44, 67-75." je prepoznat
 *      kao numerirani naslov razine 1.
 *
 * Modul ne cita XML i ne mijenja dokument; radi nad vec razrijesenim odlomcima analize.
 */

/** Naslov popisa literature, nakon skidanja vodece numeracije i zavrsne interpunkcije. */
const REFERENCE_HEADING = /^(?:literatura|izvori|izvori i literatura|literatura i izvori|bibliografija|references|bibliography|popis literature|popis izvora|popis literature i izvora|works cited)$/;

/** Naslov koji sigurno zatvara popis literature kad nema Word Heading stila. */
const BACK_MATTER_HEADING = /^(?:prilozi|prilog(?:\s+\S+)?|popis (?:slika|tablica|grafikona|kratica|priloga)|sazetak|summary|abstract|zivotopis|biografija|kazalo|appendix|appendices)$/;

/**
 * "N. Prezime, Ime." / "N. Prezime, Ime I." / "N. Prezime, I. Ime": broj, jedna rijec, zarez, pa
 * ime koje zavrsava tockom, zarezom ili inicijalom. Naslov "2. Hrvatska, Europa i svijet 2019."
 * ne prolazi, jer iza "Europa" ne stoji ni tocka, ni zarez, ni inicijal.
 */
const AUTHOR_FIRST_ENTRY = /^\s*\d{1,3}[.)]\s+\p{Lu}[\p{L}'’-]*,\s+\p{Lu}[\p{L}'’-]*(?:[.,]|(?:\s+\p{Lu}\.)+)/u;
const YEAR = /(?<!\d)(?:1[5-9]|20)\d{2}(?!\d)/;

/** Vodilica sadrzaja: tri ili vise tocaka ili trotocki, pa najvise broj stranice do kraja. */
const TOC_LEADER = /[.…]{3,}[\s.…]*\d{0,4}\s*$/u;

/** Godina na mjestu broja poglavlja ("1995. Acta ..."). */
const YEAR_PREFIX = /^\s*(?:1[5-9]|20)\d{2}\.\s/;

function fold(text: string): string {
  return text.replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function headingKey(text: string): string {
  return fold(text)
    .replace(/^\s*(?:(?:\d+\.)*\d+\.?|[ivxlcdm]+\.)\s+/, '')
    .replace(/[\s.:;]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Oblik zapisa literature "N. Prezime, Ime. ... godina" (razred 1). */
export function looksLikeAuthorFirstEntry(text: string): boolean {
  return AUTHOR_FIRST_ENTRY.test(text) && YEAR.test(text);
}

export interface GuardParagraph {
  index: number;
  text: string;
  headingLevel?: number | null;
}

/**
 * Indeksi odlomaka koji leze u odjeljku literature (razred 1, neovisno o obliku zapisa).
 *
 * Odjeljak pocinje odlomkom ciji je cijeli tekst naslov literature, sa stilom ili bez njega, a
 * zavrsava na sljedecem odlomku s Word Heading stilom ili na naslovu zavrsnih dijelova (prilozi,
 * popisi, sazetak). Sam naslov literature nije u skupu: on smije biti naslov.
 */
export function bibliographySectionIndices(paragraphs: readonly GuardParagraph[]): Set<number> {
  const inside = new Set<number>();
  let open = false;
  for (const paragraph of [...paragraphs].sort((a, b) => a.index - b.index)) {
    const key = headingKey(String(paragraph.text ?? ''));
    if (REFERENCE_HEADING.test(key)) { open = true; continue; }
    if (!open) continue;
    if (paragraph.headingLevel != null || BACK_MATTER_HEADING.test(key)) { open = false; continue; }
    inside.add(paragraph.index);
  }
  return inside;
}

/** "Naslov 3": tekst sa slovom, razmak (ili tabulator) i broj stranice na kraju. */
const PAGE_TAIL = /^(.*\p{L}.*?)\s+\d{1,4}\s*$/u;

/**
 * Stavka rucnog sadrzaja (razred 2):
 *   - vodilica od tocaka;
 *   - niz uzastopnih "Naslov 3" s brojevima stranica koji ne padaju (`tocRunIndices`), i kad ga
 *     od naslova "Sadrzaj" dijele TOC polje ili obvezni dijelovi umetnuti u prvom prolazu;
 *   - "Naslov 3" kad isti "Naslov" postoji kao zaseban odlomak u dokumentu (stavke razdvojene
 *     praznim odlomcima).
 * Naslov koji sam zavrsava brojem ("Agenda 2030") izvan sadrzaja ostaje, jer u dokumentu nema
 * odlomka "Agenda", a godina nije broj stranice.
 */
export function tocEntryIndices(paragraphs: readonly GuardParagraph[]): Set<number> {
  // Usporedba bez vodece numeracije: prvi prolaz skida rucni broj s naslova ("2. Razrada" postaje
  // "Razrada" s Word numeracijom), a stavka sadrzaja ga zadrzava ("2. Razrada 7").
  const texts = new Set(paragraphs.map((paragraph) => headingKey(String(paragraph.text ?? ''))).filter((key) => /\p{L}/u.test(key)));
  const out = new Set<number>();
  for (const paragraph of paragraphs) {
    const text = String(paragraph.text ?? '');
    if (TOC_LEADER.test(text)) { out.add(paragraph.index); continue; }
    const tail = text.match(PAGE_TAIL);
    if (tail && texts.has(headingKey(tail[1]))) out.add(paragraph.index);
  }
  for (const index of tocRunIndices(paragraphs)) out.add(index);
  return out;
}

/** "Naslov 3" s brojem stranice do 999 (godina "2030" nije broj stranice). */
const RUN_PAGE_TAIL = /\p{L}.*?\s+(\d{1,3})\s*$/u;

/**
 * Niz od barem dva UZASTOPNA odlomka koji zavrsavaju brojem stranice, s brojevima koji ne padaju:
 * oblik rucnog sadrzaja i kad ga od naslova "Sadrzaj" dijele umetnuti odlomci (TOC polje, obvezni
 * dijelovi iz prvog prolaza popravka).
 */
function tocRunIndices(paragraphs: readonly GuardParagraph[]): number[] {
  const sorted = [...paragraphs].sort((a, b) => a.index - b.index);
  const out: number[] = [];
  let run: Array<{ index: number; page: number }> = [];
  const flush = () => { if (run.length >= 2) out.push(...run.map((r) => r.index)); run = []; };
  for (const paragraph of sorted) {
    const page = String(paragraph.text ?? '').match(RUN_PAGE_TAIL);
    const last = run[run.length - 1];
    if (page && (!last || (paragraph.index === last.index + 1 && Number(page[1]) >= last.page))) {
      run.push({ index: paragraph.index, page: Number(page[1]) });
      continue;
    }
    flush();
    if (page) run.push({ index: paragraph.index, page: Number(page[1]) });
  }
  flush();
  return out;
}

/**
 * Indeksi odlomaka koje `heading-style-fixer` ne smije predloziti kao naslov.
 *
 * Unija svih razreda; pozivatelj ih izbacuje iz kandidata prije izvodjenja razina, pa takav
 * odlomak ne utjece ni na hijerarhiju ni na plan numeriranja.
 */
export function headingStyleRejects(paragraphs: readonly GuardParagraph[]): Set<number> {
  const rejected = bibliographySectionIndices(paragraphs);
  for (const index of tocEntryIndices(paragraphs)) rejected.add(index);
  for (const paragraph of paragraphs) {
    const text = String(paragraph.text ?? '');
    if (looksLikeAuthorFirstEntry(text) || YEAR_PREFIX.test(text)) rejected.add(paragraph.index);
  }
  return rejected;
}
