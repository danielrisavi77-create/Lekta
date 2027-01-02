/**
 * Deterministicka provjera akademskog registra i jasnoce hrvatskog teksta (Faza 3, odluka B).
 *
 * READ-ONLY i NE-GENERATIVNA: samo oznacava (duge recenice, "od strane", kolokvijalizmi, prvo
 * lice), NIKAD ne prepisuje tekst ni ne ocjenjuje argument. Nalazi su INFORMATIVNI: forma
 * izraza, ne sadrzaj, i NE ulaze u bodovnu ocjenu (VISION.md carve-out, integritetska granica).
 *
 * Namjerno konzervativno (nizak false-positive): flag je poziv na provjeru, ne presuda. Prvo
 * lice je nudge "provjeri uputu kolegija" jer bezlicnost ovisi o profilu, a Lekta ne izmislja
 * pravila. Radi lokalno nad odlomcima, kao typoLint; details.registerLint se ne salje na mrezu
 * (sanitizeAnalysisResult zadrzava samo whitelist polja).
 *
 * Granice rijeci ne koriste lookbehind (Safari < 16.4): vodeca granica je grupa 1
 * (^|ne-slovo), termin je grupa 2, prateca granica je lookahead (ne trosi znak, pa susjedni
 * termini rade). \b se namjerno izbjegava jer je ASCII i pada pred hrvatskom dijakritikom.
 */
import { broj } from '../scoring/broj.ts';

export interface RegisterFinding {
  paragraphIndex: number;
  kind: string;
  excerpt: string;
  suggestion: string;
  /** Samo za agregatne nalaze (prvo lice): broj pojava u dokumentu. */
  count?: number;
}

// Nazivi provjera (kind): stabilni hrvatski identifikatori.
export const KIND_DUGA_RECENICA = 'duga-recenica';
export const KIND_OD_STRANE = 'od-strane';
export const KIND_KOLOKVIJALIZAM = 'kolokvijalizam';
export const KIND_PRVO_LICE = 'prvo-lice';

/** Prag duge recenice u rijecima (iznad = signal za jasnocu). */
const LONG_SENTENCE_WORDS = 40;

const EXCERPT_RADIUS = 24;
const EXCERPT_MAX = 70;

/** Vrsta stilskog izraza: razgovorni, kategorican ili prvo lice jednine. */
type StyleKind = 'colloquial' | 'absolute' | 'first-person';

interface StyleTerm {
  kind: StyleKind;
  word: string;
  alts: readonly string[];
  /**
   * Dopustena uporaba istog oblika: `before` je tekst do izraza, `after` tekst iza njega (mala slova).
   * Vraca true kad izraz NIJE stilska zamjerka ("puno radno vrijeme", "stvarno stanje").
   */
  allowed?: (before: string, after: string) => boolean;
}

/** Polozaj izraza u odlomku: [from, to) u znakovima, oblik iz teksta i prijedlozi zamjene. */
interface RegisterSpot {
  from: number;
  to: number;
  kind: StyleKind;
  word: string;
  alts: readonly string[];
}

/** Sljedeca rijec je imenica ili pridjev srednjeg roda, pa je i izraz pridjev ("puno ime", "stvarno stanje"). */
const NEUTER = /^\s+(?!(?:više|bolje|manje|lakše|teže|brže|veće|dobro|loše|važno|teško|lako|često|rijetko|malo|brzo|visoko|nisko|slabo|dugo|je|će|ne|se)(?!\p{L}))\p{L}*[oe](?!\p{L})/u;
/** Pridjev u nabrajanju: "stvarno i mjesno nadležan", "jako i slabo međudjelovanje". */
const COORDINATED = /^\s*(?:,|(?:i|ili|te|odnosno)(?!\p{L}))/u;
/** Ispred je rijec u istoj surecenici: "pitanje vezano uz ugovor" je pravilan pridjev, "Vezano uz temu, ..." nije. */
const AFTER_WORD = /[\p{L}\p{N})%]\s*$/u;

/** Oblik na -o ili -e koji je glagol, a ne ime: "jako utječe", "puno radio", "su jako porasle". */
const VERB = /^\s+\p{L}+(?:uje|aje|eče|iče|aže|iše|[aiu]o)(?!\p{L})/u;
/** Iza pomocnog glagola oblik na -lo ili -le je perfekt: "su jako porasle", ali "jako kiselo tlo". */
const PERFECT = /^\s+\p{L}+l[eo](?!\p{L})/u;
const AUXILIARY = /(?:^|[^\p{L}])(?:je|su|nije|nisu|bi)\s+$/u;

const adjective = (before: string, after: string): boolean =>
  (NEUTER.test(after) && !VERB.test(after) && !(PERFECT.test(after) && AUXILIARY.test(before))) || COORDINATED.test(after);
const participle = (before: string): boolean => AFTER_WORD.test(before);

/**
 * JEDINI popis stilskih izraza (L9): cita ga registerLint i, kroz registerSpots, editor u Ducturi.
 * Kategoricni izrazi sluze samo savjetu koji student sam ukljuci u editoru. registerLint ih NE
 * prijavljuje: "uvijek" i "dokazuje" cesto su tocni, a presuda o tome bila bi ocjena sadrzaja.
 */
const STYLE_TERMS: readonly StyleTerm[] = [
  { kind: 'colloquial', word: 'puno', alts: ['mnogo', 'znatno'], allowed: adjective },
  { kind: 'colloquial', word: 'jako', alts: ['vrlo', 'izrazito'], allowed: adjective },
  // "stvarno nastali troskovi" i "stvarno nadlezan sud" su strucni izrazi
  { kind: 'colloquial', word: 'stvarno', alts: ['doista'], allowed: (b, a) => adjective(b, a) || /^\s+(?:nadlež|pravn|\p{L}+(?:[ea]n|al)(?:[iaoeu]|og|oga|om|omu|im|ih)?(?!\p{L}))/u.test(a) },
  // "dosta je" znaci da je dovoljno
  { kind: 'colloquial', word: 'dosta', alts: ['prilično', 'mnogo'], allowed: (_b, a) => /^\s*(?:$|[.,;:!?]|(?:je|mi|nam|im|jedan|jedn\p{L}+)(?!\p{L}))/u.test(a) },
  { kind: 'colloquial', word: 'skroz', alts: ['potpuno', 'posve'] },
  { kind: 'colloquial', word: 'super', alts: ['izvrsno', 'vrlo dobro'], allowed: (_b, a) => /^-/.test(a) },
  { kind: 'colloquial', word: 'ful', alts: ['vrlo', 'mnogo'] },
  { kind: 'colloquial', word: 'ekstra', alts: ['iznimno'], allowed: (_b, a) => /^(?:-|\s+djevičansk)/.test(a) },
  { kind: 'colloquial', word: 'okej', alts: ['u redu'] },
  { kind: 'colloquial', word: 'recimo', alts: ['primjerice', 'na primjer'] },
  // "u biti pojma" je imenica bit
  { kind: 'colloquial', word: 'u biti', alts: ['zapravo', 'u osnovi'], allowed: (_b, a) => /^\s+(?:pojma|stvari|ugovora|problema|svak|samog|tog|ov[eo]g|ove|te(?!\p{L})|ljudsk|čovjek)/u.test(a) },
  { kind: 'colloquial', word: 'vezano uz', alts: ['u vezi s'], allowed: participle },
  { kind: 'colloquial', word: 'vezano za', alts: ['u vezi s'], allowed: participle },
  { kind: 'absolute', word: 'dokazuje', alts: ['upućuje na', 'pokazuje'] },
  { kind: 'absolute', word: 'dokazuju', alts: ['upućuju na', 'pokazuju'] },
  { kind: 'absolute', word: 'uvijek', alts: ['često', 'u pravilu'] },
  { kind: 'absolute', word: 'nikad', alts: ['rijetko'] },
  { kind: 'absolute', word: 'nikada', alts: ['rijetko'] },
  { kind: 'absolute', word: 'svi', alts: ['većina'] },
  { kind: 'absolute', word: 'sigurno', alts: ['vjerojatno'] },
  { kind: 'absolute', word: 'nedvojbeno', alts: ['čini se da'] },
  { kind: 'absolute', word: 'očito', alts: ['može se reći'] },
  { kind: 'first-person', word: 'smatram', alts: ['čini se da'] },
  { kind: 'first-person', word: 'mislim', alts: ['može se pretpostaviti'] },
  { kind: 'first-person', word: 'vjerujem', alts: ['može se pretpostaviti'] },
  { kind: 'first-person', word: 'držim', alts: ['čini se da'] },
  { kind: 'first-person', word: 'zaključujem', alts: ['zaključuje se'] },
  { kind: 'first-person', word: 'analizirat ću', alts: ['analizira se'] },
  { kind: 'first-person', word: 'istražit ću', alts: ['istražuje se'] },
  { kind: 'first-person', word: 'pokušat ću', alts: ['nastoji se'] },
];

const TERM_BY_WORD = new Map(STYLE_TERMS.map((t) => [t.word, t]));
/** Izrazi s popisa, zatim opci oblici prvog lica: perfekt ("napravila sam") i futur ("opisat ću"). */
const STYLE_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}])(${STYLE_TERMS.map((t) => t.word).sort((a, b) => b.length - a.length).join('|')}|\\p{L}+(?:o|la) sam|\\p{L}+t ću|ću)(?=$|[^\\p{L}\\p{N}])`,
  'giu',
);

/** Rasponi unutar navodnika: tudje rijeci (citat, izjava ispitanika) nisu autorov stil. */
function quotedRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(/[„“][^„“”"]*[“”"]|"[^"]*"|»[^»«]*«|«[^»«]*»/g)) out.push([m.index, m.index + m[0].length]);
  return out;
}

/** Stilski izrazi u jednom odlomku, s polozajem; preskace citate i dopustene uporabe istog oblika. */
export function registerSpots(text: string): RegisterSpot[] {
  const out: RegisterSpot[] = [];
  const quoted = quotedRanges(text);
  let q = 0;
  for (const m of text.matchAll(STYLE_RE)) {
    const from = m.index + m[1].length;
    const to = from + m[2].length;
    while (q < quoted.length && quoted[q][1] <= from) q += 1;
    if (q < quoted.length && quoted[q][0] < from) continue;
    const before = text.slice(Math.max(0, from - 24), from).toLowerCase();
    const after = text.slice(to, to + 40).toLowerCase();
    const term = TERM_BY_WORD.get(m[2].toLowerCase());
    if (term?.allowed?.(before, after)) continue;
    // "to sam po sebi": zamjenica, ne glagol u prvom licu
    if (!term && /^\s+po\s+seb/.test(after)) continue;
    out.push({ from, to, kind: term?.kind ?? 'first-person', word: m[2], alts: term?.alts ?? [] });
  }
  return out;
}

function excerptAt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - EXCERPT_RADIUS);
  const end = Math.min(text.length, index + length + EXCERPT_RADIUS);
  let ex = text.slice(start, end).trim();
  if (ex.length > EXCERPT_MAX) ex = ex.slice(0, EXCERPT_MAX).trimEnd();
  return ex;
}

/** Grubo cijepanje na recenice bez lookbehind: niz znakova do ukljucivo terminatora. */
function sentences(text: string): string[] {
  return (text.match(/[^.!?]+[.!?]*/g) || []).map((s) => s.trim()).filter(Boolean);
}

function wordCount(s: string): number {
  return (s.match(/[\p{L}\p{N}]+/gu) || []).length;
}

// 1. Duge recenice (jasnoca): recenica iznad praga je tesko citljiva.
function checkLongSentences(p: string, pi: number, out: RegisterFinding[]): void {
  for (const s of sentences(p)) {
    const wc = wordCount(s);
    if (wc > LONG_SENTENCE_WORDS) {
      out.push({
        paragraphIndex: pi,
        kind: KIND_DUGA_RECENICA,
        excerpt: s.length > EXCERPT_MAX ? s.slice(0, EXCERPT_MAX).trimEnd() : s,
        suggestion: `rečenica ima ${broj(wc, ['riječ', 'riječi', 'riječi'])}; razmisli o dijeljenju na kraće radi jasnoće`,
      });
    }
  }
}

/** "od strane 12", "od strane do strane", "od strane literature": strana je stranica ili tudja, kao u grammar-hr. */
const STRANA_NOT_AGENT = /^\s*(?:\d|do(?!\p{L})|(?:literatur|držav|valut)\p{L}*)/u;

// 2. "od strane": birokratska pasivna konstrukcija koju stilski prirucnici odvracaju.
function checkOdStrane(p: string, pi: number, out: RegisterFinding[]): void {
  const re = /(^|[^\p{L}\p{N}])(od strane)(?=$|[^\p{L}\p{N}])/giu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p)) !== null) {
    const at = m.index + m[1].length;
    if (STRANA_NOT_AGENT.test(p.slice(re.lastIndex, re.lastIndex + 24).toLowerCase())) continue;
    out.push({
      paragraphIndex: pi,
      kind: KIND_OD_STRANE,
      excerpt: excerptAt(p, at, m[2].length),
      suggestion: 'izbjegavaj "od strane"; koristi aktivnu recenicu ili instrumental (npr. "napisao je autor")',
    });
  }
}

// 3. Kolokvijalizmi: razgovorni izrazi izvan akademskog registra.
function checkColloquial(p: string, pi: number, spots: readonly RegisterSpot[], out: RegisterFinding[]): void {
  for (const spot of spots) {
    if (spot.kind !== 'colloquial') continue;
    out.push({
      paragraphIndex: pi,
      kind: KIND_KOLOKVIJALIZAM,
      excerpt: excerptAt(p, spot.from, spot.word.length),
      suggestion: `razgovorni izraz "${spot.word}"; formalnije: ${spot.alts.join(' / ')}`,
    });
  }
}

/** Sto o prvom licu jednine kaze uputa fakulteta; bez podatka (`undefined`) nalaz samo upucuje na uputu. */
type FirstPersonRule = 'allowed' | 'avoid';

// 4. Prvo lice jednine: jedan agregatni nalaz (nudge). Bezlicnost ovisi o uputi fakulteta: gdje je
//    uputa dopusta nalaza nema, gdje je trazi nalaz to kaze, a bez podatka poziva na provjeru.
function checkFirstPerson(paragraphs: string[], spots: readonly RegisterSpot[][], rule: FirstPersonRule | undefined, out: RegisterFinding[]): void {
  if (rule === 'allowed') return;
  const first = spots.map((list) => list.filter((spot) => spot.kind === 'first-person'));
  const count = first.reduce((sum, list) => sum + list.length, 0);
  const pi = first.findIndex((list) => list.length > 0);
  if (pi < 0) return;
  const advice = rule === 'avoid'
    ? 'uputa tvojeg fakulteta traži bezlični oblik ili treće lice'
    : 'mnoge upute traže bezlični oblik ili treće lice, provjeri uputu kolegija';
  out.push({
    paragraphIndex: pi,
    kind: KIND_PRVO_LICE,
    excerpt: excerptAt(paragraphs[pi], first[pi][0].from, first[pi][0].word.length),
    count,
    suggestion: `prvo lice jednine (${broj(count, ['mjesto', 'mjesta', 'mjesta'])}); ${advice}`,
  });
}

/** Pokrece sve provjere registra nad odlomcima; nalazi sortirani po indeksu odlomka. */
export function registerLint(paragraphs: string[], settings?: { firstPerson?: FirstPersonRule } | null): RegisterFinding[] {
  const out: RegisterFinding[] = [];
  const spots = paragraphs.map(registerSpots);
  paragraphs.forEach((p, pi) => {
    checkLongSentences(p, pi, out);
    checkOdStrane(p, pi, out);
    checkColloquial(p, pi, spots[pi], out);
  });
  checkFirstPerson(paragraphs, spots, settings?.firstPerson, out);
  out.sort((a, b) => a.paragraphIndex - b.paragraphIndex);
  return out;
}

/** Sazetak nalaza: ukupan broj i raspodjela po vrsti provjere. */
export function registerLintSummary(findings: RegisterFinding[]): { total: number; byKind: Record<string, number> } {
  const byKind: Record<string, number> = {};
  for (const f of findings) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  return { total: findings.length, byKind };
}
