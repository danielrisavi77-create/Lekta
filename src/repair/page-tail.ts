/**
 * Rep "Naslov 3" (broj stranice na kraju odlomka) i vodilica od tocaka, u vremenu LINEARNOM u
 * duljini odlomka.
 *
 * Regularni izrazi koje ovo zamjenjuje (`^(.*\p{L}.*?)\s+\d{1,4}\s*$` i srodni) za svako slovo
 * odlomka iznova prolaze ostatak, dakle kvadratno, a vodilica `[.…]{3,}[\s.…]*\d{0,4}\s*$` na dugom
 * nizu tocaka i gore. Analiza radi na glavnoj niti, pa je rad od 102.000 rijeci s odlomcima od 600
 * rijeci na tome gubio 36 od 39 sekundi. Ovdje se cita samo rep, unatrag.
 *
 * Ishod je namjerno identican starim izrazima; razliku trazi `tests/page-tail.test.ts`.
 */

const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;
const LETTER = /\p{L}/u;

/** Pocetak zavrsnog niza ASCII znamenki u `text` (jednak `text.length` kad ga nema). */
function digitsStart(text: string): number {
  let i = text.length;
  while (i > 0 && text.charCodeAt(i - 1) >= 48 && text.charCodeAt(i - 1) <= 57) i--;
  return i;
}

/** `[sve ispred broja, broj]` kad odlomak zavrsava razmakom i brojem od najvise `maxDigits` znamenki. */
function splitTail(text: string, maxDigits: number): [string, string] | null {
  // `trimEnd` skida tocno skup `\s`.
  const trimmed = text.trimEnd();
  const start = digitsStart(trimmed);
  const digits = trimmed.length - start;
  if (digits < 1 || digits > maxDigits) return null;
  const title = trimmed.slice(0, start).trimEnd();
  return title.length < start ? [title, trimmed.slice(start)] : null;
}

/** Isto sto i `text.match(/^(.*\p{L}.*?)\s+(\d{1,4})\s*$/u)`: `[1]` je naslov, `[2]` broj. */
export function matchPageTail(text: string): readonly [string, string, string] | null {
  const tail = splitTail(text, 4);
  if (!tail || LINE_TERMINATOR.test(tail[0]) || !LETTER.test(tail[0])) return null;
  return [text, tail[0], tail[1]];
}

/**
 * Broj stranice do 999 kao u `/\p{L}.*?\s+(\d{1,3})\s*$/u`, ili `null`. Slovo mora biti u zadnjem
 * retku naslova, jer tocka u izrazu ne prelazi prijelom retka.
 */
export function runPageNumber(text: string): number | null {
  const tail = splitTail(text, 3);
  if (!tail) return null;
  const lastLine = tail[0].split(LINE_TERMINATOR).pop() ?? '';
  return LETTER.test(lastLine) ? Number(tail[1]) : null;
}

/** Isto sto i `/\t[.\s…]*\d+\s*$/`: tabulator, pa samo tocke i razmaci, pa broj stranice. */
export function hasTocEntryTail(text: string): boolean {
  const trimmed = text.trimEnd();
  let end = digitsStart(trimmed);
  // Pocetne stranice nose rimski broj ("1.\tUvod\ti").
  if (end === trimmed.length) end -= /(?:^|[\t .…])([ivxl]{1,6})$/.exec(trimmed.slice(-7))?.[1].length ?? 0;
  if (end === trimmed.length) return false;
  for (; end > 0; end--) {
    const ch = trimmed[end - 1];
    if (ch === '\t') return true;
    if (ch !== '.' && ch !== '…' && ch.trim() !== '') return false;
  }
  return false;
}

/** Isto sto i `/[.…]{3,}[\s.…]*\d{0,4}\s*$/u`: tri tocke ili trotocke zaredom, pa najvise broj. */
export function hasTocLeader(text: string): boolean {
  const trimmed = text.trimEnd();
  let end = digitsStart(trimmed);
  if (trimmed.length - end > 4) return false;
  let run = 0;
  for (; end > 0; end--) {
    const ch = trimmed[end - 1];
    if (ch === '.' || ch === '…') { if (++run === 3) return true; }
    else if (ch.trim() === '') run = 0;
    else return false;
  }
  return false;
}
