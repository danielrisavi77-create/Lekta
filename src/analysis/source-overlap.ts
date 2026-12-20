/**
 * Detektor doslovnog preklapanja (verbatim-copy): rad vs izvorna gradja koju je student uploadao
 * uz rad (izvjestaji, projekti, radovi koje je stvarno citirao). Port `check_overlap.py` (vanjski
 * "Katedra" skill), algoritam prenesen, kod NIJE 1:1 prijepis.
 *
 * Zasto ovo postoji: cross-check (source-claim-check.ts) provjerava "je li tvrdnja/broj iz rada
 * prisutan u izvoru" (potvrdjuje SADRZAJ). Ovo radi OBRNUTO: trazi odlomke koji su gotovo
 * doslovno prepisani iz izvora BEZ vidljive oznake citata (navodnici + referenca) - akademska
 * cestitost, ne cross-check sadrzaja.
 *
 * Metoda: word n-grami (zadano n=8) po odlomku rada naspram n-grama SVAKOG IZVORA (spojen tekst
 * cijele datoteke, ne po odlomku izvora). Preklapanje >= minOverlapCount n-grama = kandidat za
 * rucnu provjeru. NIJE Turnitin-razina alata (nema fuzzy/sinonim usporedbe) - hvata samo
 * blisko-doslovno podudaranje i daje lazne pozitivce za formulaicne/standardne fraze (nazivi
 * normi, standardne recenice iz propisa). Preklapanje NIJE samo po sebi plagijat: ako je odlomak
 * vec oznacen kao citat (navodnici + referenca odmah uz njega), to je ocekivano i u redu - alat
 * to samo istice da provjeris je li oznaka doista prisutna.
 */

import { STOP_PHRASES } from './source-overlap-stop-phrases';

export interface SourceOverlapOptions {
  n?: number;
  /** Zadano true: formulaicne fraze (STOP_PHRASES) se maskiraju prije n-gramiranja. */
  ignoreStopPhrases?: boolean;
  /**
   * Prozor winnowinga w (zadano 4). w=1 odabire svaki n-gram (ponasanje prije winnowinga).
   * Garancija: svaki zajednicki niz od >= n+w-1 rijeci daje barem jedan zajednicki otisak.
   */
  winnowWindow?: number;
  minParagraphWords?: number;
  minOverlapCount?: number;
}

export interface SourceOverlapBestMatch {
  sourceFileName: string;
  overlapCount: number;
  sampleNgram: string;
}

export interface SourceOverlapFinding {
  paragraphIndex: number;
  excerpt: string;
  looksMarked: boolean;
  bestMatch: SourceOverlapBestMatch | null;
  flagged: boolean;
}

export interface SourceOverlapReport {
  version: 1;
  paragraphsScanned: number;
  sourceFilesUsed: number;
  findings: SourceOverlapFinding[];
  flaggedCount: number;
}

// Sentinel koji se NE moze pojaviti u izlazu wordsOf (koji hvata samo slova), koristi se za
// spajanje rijeci u n-gram kljuc - obican join('') bi kolidirao (npr. "ab"+"c" === "a"+"bc").
// String.fromCharCode (ne doslovni escape literal) da izbjegnemo dvosmislenost kodiranja izvora.
const NGRAM_SEP = String.fromCharCode(1);

/** Rijeci (samo slova, hrvatska dijakritika ukljucena) iz teksta, malim slovima. */
export function wordsOf(text: string): string[] {
  return String(text || '').toLowerCase().match(/[a-zčćžšđ]+/g) || [];
}

/** Skup n-grama kao spojeni string-kljucevi (JS Set nema strukturnu jednakost za nizove/tuple). */
export function ngramKeySet(words: string[], n: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(NGRAM_SEP));
  return out;
}

/**
 * Stop fraze kao nizovi rijeci, indeksirani po prvoj rijeci, najdulje prve.
 *
 * Izbor MASKIRANJA (rezanje niza na segmente) umjesto iskljucivanja n-grama koji su u cijelosti
 * unutar fraze: fraze su kratke (3-9 rijeci) pa n-gram od 8 rijeci rijetko stane unutar jedne,
 * a upravo n-grami koji FRAZU DIJELE S OKOLNIM TEKSTOM stvaraju lazna preklapanja. Rezanje
 * ukljanja svaki n-gram koji dodiruje frazu, a doslovno kopiranje i dalje nalazi n-grame u
 * segmentima izmedju fraza. Primjenjuje se jednako na rad i na izvore, pa su kljucevi usporedivi.
 */
const STOP_BY_FIRST: Map<string, string[][]> = (() => {
  const m = new Map<string, string[][]>();
  for (const phrase of STOP_PHRASES) {
    const w = wordsOf(phrase);
    if (!w.length) continue;
    const list = m.get(w[0]) ?? [];
    list.push(w);
    m.set(w[0], list);
  }
  for (const list of m.values()) list.sort((a, b) => b.length - a.length);
  return m;
})();

/** Podijeli niz rijeci na segmente izmedju stop fraza (fraze se izbacuju). */
export function splitAtStopPhrases(words: string[]): string[][] {
  const segments: string[][] = [];
  let cur: string[] = [];
  let i = 0;
  while (i < words.length) {
    const cands = STOP_BY_FIRST.get(words[i]);
    const hit = cands?.find((p) => i + p.length <= words.length && p.every((w, k) => words[i + k] === w));
    if (hit) {
      if (cur.length) segments.push(cur);
      cur = [];
      i += hit.length;
    } else {
      cur.push(words[i++]);
    }
  }
  if (cur.length) segments.push(cur);
  return segments;
}

// --- Winnowing (Schleimer, Wilkerson, Aiken 2003) --------------------------------------------

// Prozor 2 uz prag od 2 zajednicka otiska: svaki doslovno kopiran niz od 2w+k-1 = 11 rijeci uvijek se
// oznaci (bez winnowinga je bilo 9 rijeci), a indeks izvora je oko trecinu manji. Prozor 4 stedi vise,
// ali bi granicu podigao na 15 rijeci, sto je presirok gubitak odziva za kratka kopiranja.
export const DEFAULT_WINNOW_WINDOW = 2;

const FNV_PRIME = 0x01000193;
/** FNV-1a 32 bit nad rijecju, s razlicitim pocetnim vrijednostima (dva neovisna hasha). */
function wordHash(word: string, seed: number): number {
  let h = seed;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), FNV_PRIME) >>> 0;
  return h;
}
const WORD_SEED_A = 0x811c9dc5;
const WORD_SEED_B = 0x9747b28c;

/**
 * Deterministicki hash n-grama (nema Math.random): dva 32-bitna hasha spojena u 53-bitni cijeli
 * broj (siguran u Number), pa su slucajni sudari zanemarivi i za velike izvore.
 */
function kgramHashes(words: string[], k: number): number[] {
  const a = words.map((w) => wordHash(w, WORD_SEED_A));
  const b = words.map((w) => wordHash(w, WORD_SEED_B));
  const out: number[] = [];
  for (let i = 0; i + k <= words.length; i++) {
    let ha = WORD_SEED_A;
    let hb = WORD_SEED_B;
    for (let j = 0; j < k; j++) {
      ha = Math.imul(ha ^ a[i + j], FNV_PRIME) >>> 0;
      hb = Math.imul(hb ^ b[i + j], FNV_PRIME) >>> 0;
    }
    out.push((ha >>> 0) * 0x200000 + (hb >>> 11));
  }
  return out;
}

/**
 * Winnowing otisci niza rijeci: pozicije n-grama ciji je hash minimum svog prozora od w uzastopnih
 * n-grama (kod izjednacenja desnije). Manje n-grama od w daje jedan prozor. Vraca pozicije
 * (rastuce, bez duplikata).
 */
export function winnowPositions(hashes: number[], w: number): number[] {
  if (!hashes.length) return [];
  const win = Math.max(1, Math.min(w, hashes.length));
  const out: number[] = [];
  let last = -1;
  for (let start = 0; start + win <= hashes.length; start++) {
    let m = start;
    for (let i = start + 1; i < start + win; i++) if (hashes[i] <= hashes[m]) m = i;
    if (m !== last) {
      out.push(m);
      last = m;
    }
  }
  return out;
}

/**
 * Skup winnowing otisaka n-grama svih segmenata izmedju stop fraza. Ako je zadan `samples`,
 * upisuje prvi tekst n-grama po otisku (za prikaz uzorka); izvori ga ne trebaju.
 */
export function maskedFingerprintSet(
  words: string[],
  n: number,
  w: number,
  stop: boolean,
  samples?: Map<number, string>,
): Set<number> {
  const out = new Set<number>();
  for (const seg of stop ? splitAtStopPhrases(words) : [words]) {
    const hashes = kgramHashes(seg, n);
    for (const pos of winnowPositions(hashes, w)) {
      const h = hashes[pos];
      out.add(h);
      if (samples && !samples.has(h)) samples.set(h, seg.slice(pos, pos + n).join(' '));
    }
  }
  return out;
}

// LITERATURA i dalje se ne skenira (bibliografski zapisi se OCEKIVANO poklapaju s izvorima).
const LIT_HEADING_RE = /^\s*(?:\d+\.?\s*)?(LITERATURA|POPIS LITERATURE|REFERENCE|BIBLIOGRAFIJA|POPIS IZVORA|IZVORI)\s*$/i;

// NAPOMENA (adaptacija Python izvornika): Python `\w` u `[\wčćžšđ\-]` je Unicode-svjestan (vec
// hvata malu dijakritiku), pa je eksplicitno navodjenje čćžšđ ondje tehnicki suvisno. JS `\w` je
// UVIJEK ASCII-only, pa ovdje MORA eksplicitno navesti slova - inace bi hrvatski autor s
// dijakritikom u prezimenu (npr. "Ćosić") tiho prekinuo prepoznavanje citatne oznake.
const CITATION_MARK_RE = /\[\d+[\d,\s–-]*\]|\([A-ZČĆŠŽĐ][A-Za-z0-9čćžšđČĆŽŠĐ_-]+.{0,60}?\d{4}[a-z]?\)/;

/** Gruba provjera: ima li odlomak navodnike I referencu (citat/broj-godina) u blizini. */
export function looksMarkedAsQuote(text: string): boolean {
  const t = String(text || '');
  const hasQuotes = t.includes('„') || t.includes('“') || t.includes('"');
  const hasCitation = CITATION_MARK_RE.test(t);
  return hasQuotes && hasCitation;
}

const EXCERPT_MAX = 100;
function snip(s: string, n = EXCERPT_MAX): string {
  const t = String(s ?? '').trim();
  return t.length > n ? t.slice(0, n).trimEnd() : t;
}

/**
 * Usporedi odlomke rada (>= minParagraphWords rijeci, prije LITERATURA sekcije) s n-gram skupom
 * svakog izvora; prijavi odlomke ciji je najbolji poklapajuci izvor >= minOverlapCount n-grama.
 */
export function buildSourceOverlapReport(
  thesisParagraphs: Array<{ index: number; text: string }>,
  sourceDocs: Array<{ fileName: string; paragraphs: string[] }>,
  options: SourceOverlapOptions = {},
): SourceOverlapReport {
  const n = options.n ?? 8;
  const minParagraphWords = options.minParagraphWords ?? 15;
  const minOverlapCount = options.minOverlapCount ?? 2;
  const stop = options.ignoreStopPhrases !== false;
  const w = options.winnowWindow ?? DEFAULT_WINNOW_WINDOW;

  const sourceNgrams = sourceDocs
    .map((s) => ({ fileName: s.fileName, ngrams: maskedFingerprintSet(wordsOf(s.paragraphs.join(' ')), n, w, stop) }))
    .filter((s) => s.ngrams.size > 0);

  const findings: SourceOverlapFinding[] = [];
  let paragraphsScanned = 0;
  let inLit = false;

  for (const p of thesisParagraphs) {
    const raw = p.text || '';
    if (LIT_HEADING_RE.test(raw.trim())) inLit = true;
    if (inLit) continue;

    const words = wordsOf(raw);
    if (words.length < minParagraphWords) continue;
    paragraphsScanned++;

    const samples = new Map<number, string>();
    const pn = maskedFingerprintSet(words, n, w, stop, samples);
    if (!pn.size || !sourceNgrams.length) continue;

    let best: SourceOverlapBestMatch | null = null;
    for (const s of sourceNgrams) {
      let count = 0;
      let sampleKey: number | null = null;
      for (const key of pn) {
        if (s.ngrams.has(key)) {
          count++;
          if (sampleKey === null) sampleKey = key;
        }
      }
      if (!best || count > best.overlapCount) {
        best = { sourceFileName: s.fileName, overlapCount: count, sampleNgram: sampleKey !== null ? (samples.get(sampleKey) ?? '') : '' };
      }
    }

    if (best && best.overlapCount >= minOverlapCount) {
      const marked = looksMarkedAsQuote(raw);
      findings.push({
        paragraphIndex: p.index,
        excerpt: snip(raw),
        looksMarked: marked,
        bestMatch: best,
        flagged: !marked,
      });
    }
  }

  return {
    version: 1,
    paragraphsScanned,
    sourceFilesUsed: sourceNgrams.length,
    findings,
    flaggedCount: findings.filter((f) => f.flagged).length,
  };
}
