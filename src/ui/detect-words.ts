/** Usporedba naziva s tekstom naslovnice rijec po rijec, do padeza. Cisto, bez DOM-a. */

/**
 * SKLONIDBA NASLOVNICE. Naslovnica gotovo nikad ne pise naziv u nominativu: "na Fakultetu
 * politickih znanosti", "Filozofskog fakulteta u Rijeci", "studij Politologije". Doslovna
 * usporedba s katalogom takav tekst promasuje, a `normalize` uz to slijepi rijeci pa se padez ne
 * moze skinuti po rijeci. Zato ovdje zivi vlastita, RIJEC-PO-RIJEC normalizacija.
 *
 * Nije stemmer opce namjene i ne pokusava biti: pokriva imenicke i pridjevske nastavke koji se
 * pojavljuju u nazivima ustanova i studija, i nista vise.
 */
const CASE_ENDINGS = [
  'ovima', 'evima', 'ijama', 'ima', 'ama', 'oga', 'ome', 'omu', 'ega', 'emu',
  // `oj` je zenski pridjev u dativu i lokativu ("Muzickoj akademiji", "Zagrebackoj skoli").
  // Bez njega su cetiri jedinice bile neprepoznatljive u najcescoj recenici naslovnice
  // ("Rad obranjen NA Muzickoj akademiji"): muza, zsem, umas, mapu. Promaklo je jer je raniji
  // pokus lokativ tvorio samo muskim obrascem (`-om`), pa ta klasa nikad nije ni nastala.
  'oj', 'ih', 'im', 'og', 'om', 'em', 'um', 'ju', 'a', 'e', 'i', 'o', 'u',
];

/** Najkraci korijen koji jos nosi znacenje; ispod toga se razliciti nazivi pocinju spajati. */
const MIN_STEM = 4;

export interface RawToken {
  /** Rijec bez dijakritike, s ocuvanim velikim i malim slovima. */
  text: string;
  /** Sve izmedju prethodne rijeci i ove (razmak, interpunkcija, prijelom retka). */
  gap: string;
}

/** Rijeci teksta s razdjelnikom ispred svake. */
export function rawTokens(raw: string): RawToken[] {
  const plain = String(raw || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const out: RawToken[] = [];
  let end = 0;
  for (const m of plain.matchAll(/[a-zA-Z0-9]+/g)) {
    out.push({ text: m[0], gap: plain.slice(end, m.index) });
    end = m.index + m[0].length;
  }
  return out;
}

/** Rijeci teksta bez dijakritike i interpunkcije, s ocuvanim velikim i malim slovima. */
export const rawWords = (raw: string): string[] => rawTokens(raw).map((t) => t.text);

/** Rijeci teksta bez dijakritike i interpunkcije, ali S OCUVANIM granicama rijeci. */
export function detectWords(raw: string): string[] {
  return rawWords(raw).map((w) => w.toLowerCase());
}

/**
 * Korijeni jedne rijeci: osnovni (bez padeznog nastavka) i, kad je primjenjiva, varijanta bez
 * glasovne promjene. Sibilarizacija je razlog: "Rijeka" u lokativu daje "Rijeci", pa se `k` mijenja
 * u `c` i puko skidanje nastavka ta dva oblika NE spaja. Isto vrijedi za g/z i h/s.
 */
function stemVariants(word: string): string[] {
  let stem = word;
  for (const end of CASE_ENDINGS) {
    if (word.length - end.length >= MIN_STEM && word.endsWith(end)) {
      stem = word.slice(0, word.length - end.length);
      break;
    }
  }
  const out = [stem];
  const last = stem.slice(-1);
  if (last === 'c') out.push(stem.slice(0, -1) + 'k');
  else if (last === 'z') out.push(stem.slice(0, -1) + 'g');
  else if (last === 's') out.push(stem.slice(0, -1) + 'h');
  return out;
}

/** Podudaraju li se dvije rijeci do padeza (dijele barem jedan korijen). */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const va = stemVariants(a);
  const vb = stemVariants(b);
  return va.some((x) => vb.includes(x));
}

/** Stoji li niz rijeci `phrase` u tekstu tocno od pozicije `at`, do padeza. */
export function phraseAt(textWords: string[], phrase: string[], at: number): boolean {
  if (!phrase.length || at < 0 || at + phrase.length > textWords.length) return false;
  return phrase.every((w, j) => wordsMatch(textWords[at + j], w));
}

/**
 * Pojavljuje li se naziv (niz rijeci) u tekstu kao SUSJEDAN niz, do padeza. Susjednost je namjerna:
 * bez nje bi "Filozofski fakultet u Rijeci" pogadjao svaki tekst koji negdje spominje "filozofski"
 * i negdje "fakultet".
 */
export function phraseOccurs(textWords: string[], nameWords: string[]): boolean {
  return textWords.some((_, i) => phraseAt(textWords, nameWords, i));
}
