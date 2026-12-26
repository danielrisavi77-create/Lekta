/**
 * Numerirani retci koji nisu naslov: mjerna vrijednost, izracun, rucno utipkana fusnota i stavka rucnog
 * sadrzaja prelomljena u dva odlomka. Dijele ga provjera Word stilova i brana `heading-style-fixer`a,
 * jer bi popravak takav redak upisao kao Heading.
 */
import { hasTocLeader, runPageNumber } from './page-tail.ts';

/** "300 KS (224 kW)", "1306 Nm": broj bez tocke, jedinica, pa kraj, zagrada ili racunski znak. */
const MEASUREMENT = /^\s*\d+(?:[.,]\d+)*\s*(?:KS|[kM]?W|kWh|Nm|[kM]?N|[kM]?V|m?A|[kMG]?Pa|[kMGT]B|[kMG]?Hz|K|°C|m?L|[kM]?J|EUR|USD|HRK)\s*(?:$|[(/,;=±∙·×<>−\u2013-])/u;
const EQUATION = /\d.*[=≈].*\d/u;
/** Rijec od tri latinicna slova; matematicka slova iz Wordove jednadzbe to nisu. */
const WORD = /\p{Script=Latin}{3}/u;

/** "127.0.0.1 - korisnik [...]" je redak zapisnika; "2.3.1.2 Naslov" je poglavlje (bez nule i bez velikih brojeva). */
const isIpLine = (text: string): boolean => /^\s*(?:\d{1,3}\.){3}\d{1,3}(?=$|[\s:/])/.test(text)
  && text.trim().split(/[^\d.]/)[0].split('.').some((part) => part === '0' || Number(part) > 40);

export function isMeasurementLine(text: string): boolean {
  return isIpLine(text) || MEASUREMENT.test(text) || (/^\s*\d/.test(text) && EQUATION.test(text) && !WORD.test(text));
}

const SAME_SOURCE = /^\s*\d{1,3}[.)]?\s+(?:isto|ibid(?:em)?|op\.\s*cit|loc\.\s*cit)\.?\s*(?:$|,?\s*(?:str\.|s\.|p\.|pp\.)?\s*\d[\d\s,.\u2013-]*$)/iu;
/** Broj fusnote nema tocku; poglavlje "2 Kriza (2008)" iza godine nema interpunkciju. */
const NOTE_NUMBER = /^\s*\d{1,3}\s+(?=[\p{Lu}„“"«»])/u;
const NOTE_YEAR = /\((?:(?:1[5-9]|20)\d{2}[a-z]?|n\.d\.|b\.\s*d\.|b\.\s*g\.)\)\s*[.,:]/iu;
const NOTE_ACCESS = /https?:\/\/|doi\.org|mrežno izdanje|pristup ostvaren|pristupljeno|retrieved from|accessed (?:on )?\d|preuzeto (?:sa?|\d)/iu;
const NOTE_AUTHOR = /^\s*\d{1,3}\s+\p{Lu}[\p{L}'’-]*,\s+\p{Lu}[\p{L}'’-]*\.\s.*(?:[„“"]|\.\s*$)/u;

/** Rucno utipkana fusnota: "7 Isto", "12 Prezime, I. (2007). Naslov ...", "9 Naslov, mrežno izdanje ...". */
export function isTypedFootnote(text: string): boolean {
  return SAME_SOURCE.test(text)
    || (NOTE_NUMBER.test(text) && (NOTE_YEAR.test(text) || NOTE_ACCESS.test(text) || NOTE_AUTHOR.test(text)));
}

/**
 * Stavke rucnog sadrzaja bez vlastite vodilice: prvi redak prelomljene stavke stoji izmedu dva retka s
 * vodilicom, a stavka "Naslov 19" uz barem jedan. Naslov odmah iza sadrzaja ima takvog susjeda samo ispred.
 */
export function brokenTocRows(paragraphs: ReadonlyArray<{ text: string }>): Set<number> {
  const rows = paragraphs.flatMap((p, i) => (p.text.trim() ? [{ i, text: p.text, leader: hasTocLeader(p.text) && /\d\s*$/.test(p.text) }] : []));
  return new Set(rows.flatMap((row, at) => {
    if (row.leader) return [];
    const around = Number(rows[at - 1]?.leader ?? false) + Number(rows[at + 1]?.leader ?? false);
    return around === 2 || (around === 1 && runPageNumber(row.text) !== null) ? [row.i] : [];
  }));
}
