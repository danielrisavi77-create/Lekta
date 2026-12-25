/**
 * L10: brojka iz sazetka ("120 ispitanika", "35 %") koje nema nigdje u tijelu rada. Brojke sazetka cita isti citac kao
 * brojcanu dosljednost (numeric-study-claims.ts i NUMBER_UNIT_RE); ovdje je samo usporedba s ostatkom rada.
 *
 * Nacelo: bolje propustiti nego krivo upozoriti. Isti broj u drugom zapisu, zaokruzen, zbroj ili razlika dvaju brojeva
 * iz istog odlomka te udio izracunat iz broja ispitanika nisu nalaz. Nalaz koji vec javlja brojcana dosljednost
 * ("120 u sazetku, 95 u metodologiji") ovdje se ne ponavlja.
 *
 * Poznate granice: brojevi do deset, novac, godine i trajanja te broj u slici ili formuli nisu pokriveni.
 */
import { NUMBER_UNIT_RE } from '../analysis/domains.ts';
import { captionsOf, summaryParts, type CoreBlock, type CoreDoc } from '../core/index.ts';
import type { NumericConflictCandidate } from './numeric-consistency.ts';
import { countedMentions, splitStudySentences, wordsToDigits } from './numeric-study-claims.ts';

export interface SummaryFigure { paragraphIndex: number; label: string }

interface Claim extends SummaryFigure { value: number; decimals: number; percent: boolean; unit: boolean; hedged: boolean }

const HUNDREDS: Readonly<Record<string, number>> = { sto: 100, stotinu: 100, dvjesto: 200, dvjesta: 200, tristo: 300, trista: 300, četiristo: 400, petsto: 500, šeststo: 600, sedamsto: 700, osamsto: 800, devetsto: 900 };
const ONES: Readonly<Record<string, number>> = { jedan: 1, jedna: 1, dva: 2, dvije: 2, tri: 3, četiri: 4, pet: 5, šest: 6, sedam: 7, osam: 8, devet: 9, deset: 10 };
const HUNDREDS_RE = new RegExp(`(?<![\\p{L}])(tisuću |(?:dvije|tri|četiri) tisuće )?(?:i )?(${Object.keys(HUNDREDS).join('|')})(?: (?:i )?(\\d{1,2}|${Object.keys(ONES).join('|')}))?(?![\\p{L}\\d])`, 'giu');
const SMALL_SHARE_RE = new RegExp(`(?<![\\p{L}])(${Object.keys(ONES).join('|')})(?= post(?:o|otaka|otka)(?![\\p{L}]))`, 'giu');
/** "dvanaestero", "petnaestak": osnovni broj za usporedbu. */
const COLLECTIVE_RE = /(?<![\p{L}])(\p{L}{0,12}(?:naest|deset))(?:ero|oro|erica|erice|orica|orice|ak)(?![\p{L}])/giu;
const FRACTIONS: ReadonlyArray<readonly [RegExp, readonly number[]]> = [
  [/polovic|(?<![\p{L}])pola(?![\p{L}])|svak\p{L}{1,3} drug/iu, [50]],
  [/trećin|svak\p{L}{1,3} treć/iu, [33.3, 66.7]],
  [/četvrtin|svak\p{L}{1,3} četvrt/iu, [25, 75]],
  [/petin|svak\p{L}{1,3} pet/iu, [20, 40, 60, 80]],
  [/desetin|svak\p{L}{1,3} deset/iu, [10, 90]],
];
const SCALE: Readonly<Record<string, number>> = { tisuć: 1e3, milijun: 1e6, 'mil.': 1e6, milijard: 1e9, mlrd: 1e9 };
/** Jedinice koje se lako zamijene s rijecju ili oznakom ("5 s time", "skupina 1 A"). */
const DOUBTFUL_UNIT = /^(?:s|A|N|°)$/;
const HEDGE_RE = /(?:oko|približno|otprilike|gotovo|skoro|(?:više|manje|veći|manji|već\p{L}|manj\p{L}) od|preko|ispod|iznad|najmanje|najviše|barem|do|blizu|nešto|prosječno|u prosjeku|(?:između|od) \d+(?:,\d+)? ?%? (?:i|do)|\d ?[-\u2010-\u2015]) ?$/iu;
/** Grafikon ili slika s udjelima: postotak moze stajati samo ondje, a sliku citac ne cita. */
const SHARES_RE = /ud(?:io|jel)|postot|struktur|raspodjel|distribu|odgovor|rezultat|graf|dijagram|spol|dob(?![\p{L}])/iu;
/** Iza broja stoji oznaka mjere; samo se tada isti broj trazi i u drugoj velicini jedinice (m i cm). */
const MEASURE_RE = /^\s?(?:[\p{L}°µ%]{1,3}(?![\p{L}])|(?:kilo|centi|mili|mega)?(?:met|lit|gram|vat|volt|herc|paskal))/iu;
const MIN_COUNT = 11;
const MIN_BODY_WORDS = 80;
const NUMBER_RE = /(?<![\d,])\d+(?:,\d+)?(?!\d)/g;

/** Isti zapis za sve oblike: "1.200", "1 200", "35 posto", "35.4 %", "stotinu dvadeset". */
function canonical(text: string): string {
  const digits = text
    .replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
    .replace(/(?<![\d.,])([1-9]\d{0,2})((?:\.\d{3})+|(?: \d{3})+)(?![\d]|[.,]\d)/g, (_all, head: string, rest: string) => head + rest.replace(/[. ]/g, ''))
    .replace(/(?<![\d.,])(\d+)\.(\d{1,3})(?![\d.])(?!\s?\p{L}*\.)/gu, '$1,$2')
    .replace(COLLECTIVE_RE, '$1');
  return wordsToDigits(digits)
    .replace(SMALL_SHARE_RE, (_all, word: string) => String(ONES[word.toLowerCase()]))
    .replace(HUNDREDS_RE, (_all, thousands: string | undefined, hundreds: string, rest: string | undefined) => {
      const lead = thousands ? (/^tis/i.test(thousands) ? 1 : ONES[(thousands.split(' ')[0] as string).toLowerCase()] ?? 1) : 0;
      return String(lead * 1000 + (HUNDREDS[hundreds.toLowerCase()] ?? 0) + (rest ? (ONES[rest.toLowerCase()] ?? Number(rest)) : 0));
    })
    .replace(/(\d)\s*(?:posto|postotaka|postotka)(?![\p{L}])/giu, '$1 %');
}

const numberOf = (raw: string): number => Number(raw.replace(/[.\s]/g, '').replace(',', '.'));
const decimalsOf = (raw: string): number => (raw.split(',')[1] ?? '').length;
const near = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance + 1e-9;

function claimsOf(block: number, text: string): Claim[] {
  const out: Claim[] = [];
  for (const sentence of splitStudySentences(canonical(text))) {
    const hedged = (index: number) => HEDGE_RE.test(sentence.slice(Math.max(0, index - 40), index));
    for (const m of countedMentions(sentence)) {
      const value = numberOf(m.raw);
      if (value >= MIN_COUNT) out.push({ paragraphIndex: block, label: m.label, value, decimals: 0, percent: false, unit: false, hedged: hedged(m.index) });
    }
    for (const m of sentence.matchAll(NUMBER_UNIT_RE)) {
      const [raw, unit] = [m[1] as string, m[2] as string];
      // Znamenka ispred je ostatak drugog zapisa ("1/3 %", "p < 0.05.3 m").
      if (DOUBTFUL_UNIT.test(unit) || /[\d.,/]$/.test(sentence.slice(0, m.index))) continue;
      const value = numberOf(raw);
      if (value === 0 || (unit === '%' && value >= 100)) continue;
      out.push({ paragraphIndex: block, label: `${raw} ${unit}`, value, decimals: decimalsOf(raw), percent: unit === '%', unit: true, hedged: hedged(m.index ?? 0) });
    }
  }
  return out;
}

interface BodyNumber { value: number; decimals: number; share: boolean; unit: boolean }
interface Body { numbers: BodyNumber[]; groups: number[][]; totals: Set<number>; words: number }

/** Uzastopni brojevi iz istog odlomka ili tablice; zbroj ili razlika mogu biti brojka iz sazetka. */
function derived(values: readonly number[]): number[] {
  const out: number[] = [];
  for (let stride = 1; stride <= 4; stride += 1) {
    for (let i = 0; i < values.length; i += 1) {
      let sum = values[i] as number;
      for (let j = i + stride, n = 0; j < values.length && n < 5; j += stride, n += 1) {
        if (n === 0) out.push(Math.abs(sum - (values[j] as number)));
        sum += values[j] as number;
        out.push(sum);
      }
    }
  }
  return out;
}

function readBody(blocks: readonly CoreBlock[], notes: readonly string[]): Body {
  const body: Body = { numbers: [], groups: [], totals: new Set(), words: 0 };
  let table: number[] | null = null;
  let previous: number[] = [];
  const read = (text: string, cell: boolean) => {
    // Broj stranice u navodu nije brojka o kojoj rad govori.
    const flat = canonical(text).replace(/(?<![\p{L}])(?:str|s|pp?)\.\s*\d+(?:\s*[-\u2013]\s*\d+)?/giu, ' ');
    body.words += (flat.match(/\p{L}{2,}/gu) ?? []).length;
    const share = cell || /%|post[oa]|udi?[oj]/iu.test(flat);
    const values: number[] = [];
    for (const m of flat.matchAll(NUMBER_RE)) {
      const value = numberOf(m[0]);
      values.push(value);
      body.numbers.push({ value, decimals: decimalsOf(m[0]), share, unit: cell || MEASURE_RE.test(flat.slice(m.index + m[0].length, m.index + m[0].length + 12)) });
      const word = /^\s*(tisuć|milijun|mil\.|milijard|mlrd)/iu.exec(flat.slice(m.index + m[0].length, m.index + m[0].length + 12))?.[1]?.toLowerCase();
      // Omjer "0,91" i udio "91 %" isti su podatak.
      if (value < 1 && decimalsOf(m[0]) >= 2) body.numbers.push({ value: value * 100, decimals: decimalsOf(m[0]) - 2, share: true, unit: false });
      if (word) body.numbers.push({ value: value * (SCALE[word] as number), decimals: 0, share: false, unit: false });
    }
    for (const [re, parts] of FRACTIONS) if (re.test(flat)) for (const part of parts) body.numbers.push({ value: part, decimals: 0, share: true, unit: false });
    for (const m of countedMentions(flat)) if (numberOf(m.raw) >= MIN_COUNT) body.totals.add(numberOf(m.raw));
    if (!cell) table = null;
    else if (!table) body.groups.push((table = []));
    if (table) table.push(...values);
    else {
      // Dvije skupine ispitanika cesto su opisane u susjednim odlomcima.
      if (values.length && previous.length) body.groups.push([...previous, ...values]);
      if (values.length) body.groups.push((previous = values));
    }
  };
  for (const b of blocks) read(b.kind === 'heading' ? b.text.replace(/^\s*\d+(?:\.\d+)*\.?\s/, '') : b.text, b.kind === 'table');
  for (const n of notes) read(n, false);
  return body;
}

function sameShare(claim: Claim, body: Body): boolean {
  const own = 0.5 * 10 ** -claim.decimals;
  // "Vise od 60 %" smije stajati uz 65 %; izvedena vrijednost mora biti blize.
  const direct = claim.hedged ? Math.max(3, claim.value * 0.1) : own;
  const within = (value: number, decimals = claim.decimals) => near(claim.value, value, claim.hedged ? 3 : Math.max(own, 0.5 * 10 ** -decimals));
  if (body.numbers.some((n) => n.share && (near(claim.value, n.value, direct) || within(n.value, n.decimals) || within(100 - n.value, n.decimals)))) return true;
  return body.groups.some((g) => {
    if (derived(g).some((v) => within(v))) return true;
    // "Radi 36 studenata, a ne rade 44": cjelina je zbroj dvaju susjednih brojeva.
    if (g.some((v, i) => i > 0 && v + (g[i - 1] as number) >= MIN_COUNT && [v, g[i - 1] as number].some((part) => within((part / (v + (g[i - 1] as number))) * 100)))) return true;
    const wholes = g.length > 40 ? [...body.totals] : [...body.totals, ...g];
    return g.some((part) => wholes.some((whole) => whole >= MIN_COUNT && part <= whole && Number.isInteger(part) && (within((part / whole) * 100) || within(100 - (part / whole) * 100))));
  });
}

function sameCount(claim: Claim, body: Body): boolean {
  const tolerance = claim.hedged ? claim.value * 0.25 : 0;
  // Zaokruzen velik broj u tijelu ("3,9 milijuna") odgovara punom zapisu.
  if (body.numbers.some((n) => near(claim.value, n.value, Math.max(tolerance, n.value >= 1e5 && n.decimals === 0 ? n.value * 0.02 : 0)))) return true;
  // "Na svakom od 12 mjesta uzeta su 3 uzorka": umnozak dvaju susjednih brojeva.
  return body.groups.some((g) => derived(g).includes(claim.value) || g.some((v, i) => i > 0 && v * (g[i - 1] as number) === claim.value));
}

function sameMeasure(claim: Claim, body: Body): boolean {
  const tolerance = claim.hedged ? 0.1 : claim.decimals === 0 && claim.value < 10 ? 0 : (0.5 * 10 ** -claim.decimals) / claim.value;
  return body.numbers.some((n) => {
    if (n.value === 0) return false;
    // "2,5 m" i "250 cm" ista su mjera.
    const power = Math.round(Math.log10(claim.value / n.value));
    return (power === 0 || (n.unit && Math.abs(power) <= 6)) && near((n.value * 10 ** power) / claim.value, 1, tolerance);
  }) || body.groups.some((g) => derived(g).some((v) => near(v / claim.value, 1, tolerance)));
}

/** Isti broj iz istog odlomka vec je u nalazu brojcane dosljednosti koji student vidi. */
const reported = (claim: Claim, conflicts: readonly NumericConflictCandidate[]): boolean =>
  conflicts.some((c) => c.study && c.occurrences.some((o) => o.paragraphIndex === claim.paragraphIndex && numberOf(canonical(o.value).replace(/[^\d,]/g, '')) === claim.value));

export function summaryFigures(doc: CoreDoc, notes: readonly string[], conflicts: readonly NumericConflictCandidate[], nativeChart = false): SummaryFigure[] {
  const parts = summaryParts(doc);
  if (!parts) return [];
  const claims = parts.summary.flatMap((p) => claimsOf(p.block, p.text));
  if (!claims.length) return [];
  const body = readBody(parts.body, notes);
  if (body.words < MIN_BODY_WORDS) return [];
  const hidden = nativeChart || captionsOf(doc).some((c) => c.kind === 'chart' || (c.kind === 'figure' && SHARES_RE.test(c.description)));
  const seen = new Set<string>();
  return claims.filter((c) => {
    const key = `${c.value}|${c.percent}`;
    if (seen.has(key) || reported(c, conflicts)) return false;
    if (c.percent ? hidden || sameShare(c, body) : c.unit ? sameMeasure(c, body) : sameCount(c, body)) return false;
    seen.add(key);
    return true;
  }).map(({ paragraphIndex, label }) => ({ paragraphIndex, label }));
}
