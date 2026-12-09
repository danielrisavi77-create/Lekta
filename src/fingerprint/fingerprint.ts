import { normalize, sectionName } from '../utils/helpers.ts';

/**
 * Otisak dokumenta (MONETIZATION_AND_ANTI_ABUSE.md sekcije 4 i 11).
 *
 * Identitet rada gradi se IZ signala koji prezive uredivanje, NIKAD iz hasha datoteke
 * (spremanje pod drugim imenom, .docx vs .pdf, sitne izmjene sve mijenjaju hash pa bi
 * re-check postenog korisnika brojao kao novi rad). Otisak = { titleNorm, authorNorm,
 * headings[], sectionCount }: normaliziran naslov, autor, sekvenca naslova H1/H2 i broj
 * sekcija. Server racuna otisak iz ISTOG payloada iz kojeg generira izvjestaj.
 *
 * Podudaranje je LABAVO i optimizirano za false-allow (radije propusti malo zloupotrebe
 * od 3 EUR nego blokiraj postenog usred predaje): match ako je jaki match naslova ILI
 * (slicnost sekvence naslova >= prag I match autora). Slicnost je Jaccard nad skupom
 * normaliziranih naslova, dakle neosjetljiv na promjenu redoslijeda sekcija (sto je
 * legitimna izmjena izmedu draftova).
 */

export interface HeadingInput {
  level: number;
  text: string;
}

/** Ulaz za otisak: parsirana struktura dokumenta (ne sirovi bajtovi). */
export interface FingerprintInput {
  title?: string | null;
  author?: string | null;
  /** Naslovi redom; koriste se razine 1 i 2. */
  headings?: HeadingInput[];
  /**
   * Vidljivi tekst svih odlomaka redom (H1 2026-12, samo popravak). Kad je zadan, otisak dobiva
   * `content` (otisak sadrzaja). Izvjestaj i povijest ga ne salju pa njihov otisak ostaje isti.
   */
  bodyParagraphs?: string[];
}

/**
 * Otisak SADRZAJA (H1 2026-12): bottom-k skica skupa shinglova od SHINGLE_WORDS uzastopnih rijeci.
 * Sprema samo 32-bitne FNV-1a otiske shinglova, ne tekst. Dva rada s istim naslovom i istim
 * nazivima poglavlja imaju razlicit sadrzaj pa im se skice gotovo ne preklapaju; isti rad nakon
 * ispravaka zadrzava vecinu shinglova.
 */
export interface ContentSignature {
  /** Broj rijeci tijela. */
  words: number;
  /** Broj RAZLICITIH shinglova (procjena presjeka i obuhvata treba velicine skupova). */
  shingles: number;
  /** Najmanjih CONTENT_SKETCH_SIZE otisaka shinglova, uzlazno, bez ponavljanja. */
  sketch: number[];
}

/** Otisak dokumenta. Isti oblik kao jsonb u document_slots.fingerprint. */
export interface DocumentFingerprint {
  titleNorm: string;
  authorNorm: string;
  /** Normalizirani naslovi H1/H2 redom (bez vodecih brojeva sekcija). */
  headings: string[];
  /** Broj sekcija (naslova 1. razine). */
  sectionCount: number;
  /** Otisak sadrzaja; samo kad je ulaz imao `bodyParagraphs` (popravak). Stari slotovi ga nemaju. */
  content?: ContentSignature;
}

export interface FingerprintMatchOptions {
  /** Prag slicnosti sekvence (default labav, 0.6). */
  threshold?: number;
}

/** Racuna otisak iz parsirane strukture. Naslov fallback na prvi Heading 1. */
export function computeFingerprint(input: FingerprintInput): DocumentFingerprint {
  const headingNodes = (input.headings ?? []).filter((h) => h && (h.level === 1 || h.level === 2));
  const firstH1 = (input.headings ?? []).find((h) => h && h.level === 1);

  const titleSource = input.title && input.title.trim() ? input.title : firstH1?.text ?? '';
  const titleNorm = normalize(titleSource);
  const authorNorm = normalize(input.author ?? '');

  const headings = headingNodes
    .map((h) => sectionName(h.text))
    .filter((h) => h.length > 0);

  const sectionCount = headingNodes.filter((h) => h.level === 1).length;

  const fp: DocumentFingerprint = { titleNorm, authorNorm, headings, sectionCount };
  if (input.bodyParagraphs) fp.content = computeContentSignature(input.bodyParagraphs);
  return fp;
}

/** Broj rijeci u shinglu. Cetiri: dovoljno rijetko za razlikovanje radova, dovoljno kratko da izmjena recenice ne brise pola rada. */
const SHINGLE_WORDS = 4;
/** Velicina bottom-k skice. */
const CONTENT_SKETCH_SIZE = 128;
/** Ispod ovoliko razlicitih shinglova sadrzaj nije dovoljan za identitet (podudaranje sadrzajem ne prolazi). */
const CONTENT_MIN_SHINGLES = 32;
/** Najmanja procijenjena Jaccardova slicnost skupova shinglova za ponovni popravak. */
export const CONTENT_MIN_JACCARD = 0.25;
/** Najmanji procijenjeni udio manjeg rada sadrzan u vecem. */
export const CONTENT_MIN_CONTAINMENT = 0.5;

/** FNV-1a, 32 bita, nad UTF-16 jedinicama; isti rezultat u Nodeu, pregledniku i Denu. */
function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Rijeci odlomka: mala slova, bez dijakritika (d za dj), samo slova i brojke. Linearni skener, bez regexa. */
function words(text: string, out: string[]): void {
  const t = text.replace(/[\u0111\u0110]/g, 'd').normalize('NFD').toLowerCase();
  let cur = '';
  for (const ch of t) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 0x300 && c <= 0x36f) continue; // kombinirajuci dijakritik
    const isAlnum = (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || (c > 0x7f && ch.toUpperCase() !== ch.toLowerCase());
    if (isAlnum) cur += ch;
    else if (cur) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
}

/** Otisak sadrzaja iz vidljivog teksta odlomaka (redom). Granice odlomaka se ne broje u shinglove. */
export function computeContentSignature(paragraphs: readonly string[]): ContentSignature {
  const w: string[] = [];
  for (const p of paragraphs) words(String(p ?? ''), w);
  const set = new Set<number>();
  for (let i = 0; i + SHINGLE_WORDS <= w.length; i += 1) {
    set.add(fnv1a32(w.slice(i, i + SHINGLE_WORDS).join(' ')));
  }
  const sorted = Uint32Array.from(set).sort();
  return { words: w.length, shingles: set.size, sketch: Array.from(sorted.subarray(0, CONTENT_SKETCH_SIZE)) };
}

/** Je li skica valjana i dovoljna (stari ili rucno slozen jsonb ne smije srusiti ni proci podudaranje). */
function usableSignature(c: ContentSignature | undefined): c is ContentSignature {
  return !!c && Array.isArray(c.sketch) && Number.isFinite(c.shingles) && c.shingles >= CONTENT_MIN_SHINGLES
    && c.sketch.length === Math.min(CONTENT_SKETCH_SIZE, c.shingles)
    && c.sketch.every((x) => Number.isInteger(x) && x >= 0);
}

/**
 * Procjena slicnosti dvaju otisaka sadrzaja: Jaccard iz bottom-k skice unije (k = manja skica, pa je
 * clanstvo svakog elementa odlucivo iz obiju skica) i obuhvat manjeg skupa u vecem iz Jaccarda i
 * velicina skupova. null kad sadrzaj nije dovoljan za odluku.
 */
export function contentResemblance(a: ContentSignature | undefined, b: ContentSignature | undefined): { jaccard: number; containment: number } | null {
  if (!usableSignature(a) || !usableSignature(b)) return null;
  const setA = new Set(a.sketch);
  const setB = new Set(b.sketch);
  const k = Math.min(a.sketch.length, b.sketch.length);
  const union = Array.from(new Set([...a.sketch, ...b.sketch])).sort((x, y) => x - y).slice(0, k);
  let both = 0;
  for (const x of union) if (setA.has(x) && setB.has(x)) both += 1;
  const jaccard = both / k;
  const inter = (jaccard / (1 + jaccard)) * (a.shingles + b.shingles);
  const containment = Math.min(1, inter / Math.min(a.shingles, b.shingles));
  return { jaccard, containment };
}

/** Jaccard slicnost dvaju skupova normaliziranih naslova; 0 kad je unija prazna. */
export function sequenceSimilarity(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 0;
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter += 1;
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** Ispod ovoliko znakova (normalizirano, bez razmaka) naslov ne nosi identitet rada. */
const MIN_DISTINCTIVE_TITLE_CHARS = 12;

/**
 * Genericki naslovi (normalizirani): naslovi poglavlja, vrste rada i naslovnice ustanove. Naslov
 * popravka je najdulji odlomak prije prvog naslova ili prvi Heading 1, pa rad bez naslovnice dobiva
 * "uvod", a naslovnica bez naslova rada ime ustanove (H1 2026-12).
 */
const GENERIC_TITLES: ReadonlySet<string> = new Set([
  'uvod', 'uvodnarazmatranja', 'uvodnerazmatranje', 'sadrzaj', 'kazalo', 'zakljucak', 'zakljucci',
  'zakljucnarazmatranja', 'sazetak', 'abstract', 'summary', 'literatura', 'popisliterature',
  'bibliografija', 'izvori', 'predgovor', 'zahvala', 'zahvale', 'prilozi', 'introduction',
  'conclusion', 'conclusions', 'contents', 'tableofcontents', 'references', 'bibliography',
  'zavrsnirad', 'diplomskirad', 'seminarskirad', 'doktorskirad', 'doktorskadisertacija',
  'specijalistickirad', 'poslijediplomskispecijalistickirad', 'seminar', 'rad',
]);
/** Pocetci imena ustanova (naslovnica bez naslova rada). Uski, da naslov "Fakultetski sport..." ostane razlikovan. */
const GENERIC_TITLE_PREFIXES = [
  'sveucilisteu', 'sveucilistesjever', 'sveucilistejosip', 'sveucilistejurj', 'veleucilisteu',
  'visokaskola', 'fakultetza', 'universityof',
];

/** Nosi li normalizirani naslov identitet rada: dovoljno dug i nije genericki naslov ni ime ustanove. */
export function isDistinctiveTitle(titleNorm: string): boolean {
  // Otisak slota dolazi iz jsonb-a (anonimiziran ili star redak): nepoznat oblik nije razlikovan.
  if (typeof titleNorm !== 'string' || titleNorm.length < MIN_DISTINCTIVE_TITLE_CHARS) return false;
  if (GENERIC_TITLES.has(titleNorm)) return false;
  return !GENERIC_TITLE_PREFIXES.some((p) => titleNorm.startsWith(p));
}

/** Jaki match naslova: oba naslova jednaka i razlikovna (prazan, kratak ili genericki nikad). */
function strongTitleMatch(a: DocumentFingerprint, b: DocumentFingerprint): boolean {
  return isDistinctiveTitle(a.titleNorm) && a.titleNorm === b.titleNorm;
}

/** Match autora: oba normalizirana autora neprazna i jednaka. */
function authorMatch(a: DocumentFingerprint, b: DocumentFingerprint): boolean {
  return a.authorNorm.length > 0 && a.authorNorm === b.authorNorm;
}

/**
 * Labavo podudaranje otisaka (slot match). Match ako je jaki match naslova ILI
 * (slicnost sekvence >= prag I match autora). Simetricno.
 */
export function fingerprintMatch(
  a: DocumentFingerprint,
  b: DocumentFingerprint,
  options: FingerprintMatchOptions = {},
): boolean {
  if (strongTitleMatch(a, b)) return true;
  const threshold = options.threshold ?? 0.6;
  const sim = sequenceSimilarity(a.headings, b.headings);
  return sim >= threshold && authorMatch(a, b);
}

/**
 * STROGO podudaranje za besplatan ponovni POPRAVAK (H1 2026-12). Popravak je skuplji od izvjestaja i
 * otisak racuna server iz uploadanih bajtova, pa naslov (najdulji odlomak naslovnice ili prvi H1) i
 * nazivi poglavlja nisu dovoljni: drugi rad istog naslova ili dva rada koja pocinju s "Uvod" su
 * davali besplatan popravak bilo cega uz jedan placeni slot.
 *
 * - Slot S otiskom sadrzaja: presudjuje sadrzaj (Jaccard >= CONTENT_MIN_JACCARD i obuhvat >=
 *   CONTENT_MIN_CONTAINMENT). Naslov se ne trazi: ispravak naslovnice ili dodan sazetak ispred prvog
 *   naslova mijenja procjenu naslova, a sadrzaj je jaci dokaz istog rada. Kandidat bez dovoljnog
 *   sadrzaja nikad ne prolazi (fail-closed).
 * - Naslijedjeni slot BEZ otiska sadrzaja (vezan prije ove promjene ili kroz izvjestaj): razlikovni
 *   isti naslov I slicnost razlikovnih naslova poglavlja >= prag. Pozivatelj nakon takvog
 *   ponovnog popravka veze sadrzaj na slot (`bindContent` u slot-logic.ts), pa vrijedi jednom po slotu.
 */
export function repairFingerprintMatch(
  slot: DocumentFingerprint,
  candidate: DocumentFingerprint,
  options: FingerprintMatchOptions = {},
): boolean {
  if (slot.content !== undefined && slot.content !== null) {
    const r = contentResemblance(slot.content, candidate.content);
    return r !== null && r.jaccard >= CONTENT_MIN_JACCARD && r.containment >= CONTENT_MIN_CONTAINMENT;
  }
  if (!strongTitleMatch(slot, candidate)) return false;
  const threshold = options.threshold ?? 0.6;
  const distinct = (h: string[]) => h.filter((x) => !GENERIC_TITLES.has(x));
  const a = distinct(slot.headings ?? []);
  const b = distinct(candidate.headings ?? []);
  return a.length > 0 && sequenceSimilarity(a, b) >= threshold;
}
