/**
 * Sidrenje nalaza analize na odlomke za "Oznaceni pregled" (preview modal, slice 2).
 *
 * Cista, testabilna funkcija bez DOM-a i mreze. Iz rezultata analyzeDocx skuplja SAMO one
 * nalaze koji nose stvarnu lokaciju (indeks odlomka + tekstualni isjecak) i normalizira ih u
 * jedinstven oblik PreviewFlag s 1-based paragraphIndex koji odgovara analyze-docx paragraph.index
 * (i preview.paragraphs[].index). Dominantni Issue model (font, margine, prored, poravnanje,
 * opseg...) NEMA masinski citljivu lokaciju pa se NAMJERNO ne ukljucuje; taj sloj ide kao
 * globalna legenda u modalu, ne kao inline crvena oznaka.
 *
 * VAZNO o indeksima (tri konvencije koje se ovdje svode na 1-based):
 *   - typoLint / registerLint: paragraphIndex je 0-based (indeks u nizu paragraphs.map(p=>p.text)),
 *     pa se pribraja +1.
 *   - numericConsistency: `.paragraphIndex` je vec 1-based (analyze-docx paragraph.index).
 *   - missing/uncited/incompleteReferences: `.p` je vec 1-based (author-year.ts: p=idx+1 / p=i+1).
 *   - legalCitationEngine.bibliographyUncited: `.paragraph` je vec 1-based (legal-citation.ts: r.p).
 *
 * PRIVATNOST: puni tekst dokumenta i ovi isjecci su LOKALNI i nikad ne idu na mrezu
 * (sanitizeAnalysisResult u src/report/report.ts izbacuje `preview` i redaktira "odlomak N: <tekst>").
 */
import {
  KIND_HOMOGLIF_CIRILICA,
  KIND_LABELS_HR as TYPO_LABELS,
} from '../tools/typo-lint';
import { paragraphList } from '../scoring/checks';
import {
  KIND_DUGA_RECENICA,
  KIND_OD_STRANE,
  KIND_KOLOKVIJALIZAM,
  KIND_PRVO_LICE,
} from '../audits/register';
import { SUBMISSION_LABELS_HR } from '../audits/submission-lint';
import { describeNumericConflict } from '../audits/numeric-consistency-labels';
import { GRAMMAR_KIND_LABELS } from '../audits/grammar-hr-labels';

export type PreviewSeverity = 'error' | 'warning' | 'info';

/**
 * Oblikovanje jednog runa za "Vjeran prikaz" (faksimil). Aditivno uz `text` odlomka: renderer
 * rekonstruira vjeran tekst iz odlomka `text` (ground truth) i preko njega mapira ova svojstva.
 */
export interface PreviewRun {
  text: string;
  bold: boolean;
  italic: boolean;
  font: string | null;
  size: number | null;
  /** Podcrtano (w:u != none). Samo faksimil. */
  underline?: boolean;
  /** Verzal: prikazi velikim slovima (w:caps); tekst ostaje kako je unesen. Samo faksimil. */
  caps?: boolean;
  /** Kapitalke (w:smallCaps). Samo faksimil. */
  smallCaps?: boolean;
  /** Precrtano (w:strike). Samo faksimil. */
  strike?: boolean;
  /** Boja teksta kao CSS hex (npr. "#1F4E79") iz w:color; null/undefined = zadana. Samo faksimil. */
  color?: string | null;
}

/** Ugradjena slika (grb/logo) u odlomku za "Vjeran prikaz" (faksimil), kao data: URI. */
export interface PreviewImage {
  /** data: URI slike (npr. data:image/png;base64,...). Uvijek lokalan, nikad s mreze. */
  src: string;
  /** Sirina/visina u centimetrima iz wp:extent (EMU/360000); null kad dimenzija nije poznata. */
  wCm: number | null;
  hCm: number | null;
}

/** Jedan odlomak dokumenta za render pregleda; index je 1-based (poravnat s paragraph.index). */
export interface PreviewParagraph {
  index: number;
  text: string;
  headingLevel: number | null;
  /** OOXML poravnanje (w:jc): 'both' | 'center' | 'right' | 'left' | ... Samo za faksimil. */
  align?: string | null;
  /** Run-oblikovanje (bold/italic/font/velicina). Samo za faksimil; MVP pregled cita `text`. */
  runs?: PreviewRun[];
  /** Iza ovog odlomka je prijelom stranice (eksplicitni w:br type=page ili lastRenderedPageBreak). */
  pageBreakAfter?: boolean;
  /** Oznake fusnota u tijelu (superscript broj) s znakovnim offsetom unutar `text`; faksimil. */
  markers?: PreviewFootnoteMark[];
  /**
   * Efektivna velicina odlomka u tockama (faksimil): element dobiva ovu velicinu, a runovi
   * odstupaju samo kad se od nje razlikuju. Time naslov dobiva STVARNU velicinu iz dokumenta,
   * ne sinteticku CSS heading velicinu. null kad odlomak nema nijedan run s velicinom.
   */
  size?: number | null;
  /** Razmak prije odlomka u tockama (w:spacing w:before, efektivan iz stila); faksimil margin-top. */
  spaceBefore?: number | null;
  /** Razmak poslije odlomka u tockama (w:spacing w:after); faksimil margin-bottom. */
  spaceAfter?: number | null;
  /** Prored kao visekratnik (w:line, lineRule=auto); faksimil line-height. null = zadano. */
  lineHeight?: number | null;
  /** Ugradjene slike odlomka (grb/logo) kao data: URI; faksimil. Prazno/undefined kad ih nema. */
  images?: PreviewImage[];
  /**
   * Pripadnost celiji tablice (faksimil): kad je postavljeno, odlomak je unutar w:tc pa ga renderer
   * grupira u <table> (mentor|student i sl.), umjesto da celije naslaze okomito. MVP pregled to
   * zanemaruje (odlomci ostaju u tijeku). tableId/row/col su 0-based indeksi u dokumentu.
   */
  cell?: PreviewTableCell;
}

/** Pozicija odlomka unutar tablice (za faksimil grupiranje u <table>). */
export interface PreviewTableCell {
  tableId: number;
  row: number;
  col: number;
}

/** Oznaka fusnote u tijelu: id (prikazani broj) na znakovnom offsetu unutar teksta odlomka. */
export interface PreviewFootnoteMark {
  id: number;
  offset: number;
}

/** Jedna fusnota u pregledu (zaseban koordinatni prostor od tijela). */
export interface PreviewFootnote {
  id: number;
  text: string;
  /** Run-oblikovanje fusnote (bold/italic/font); faksimil. Velicina se ne primjenjuje (CSS skalira). */
  runs?: PreviewRun[];
}

/** Margine i velicina stranice (cm) iz sectPr; za faksimil layout. */
export interface PreviewPage {
  margins: { top: number | null; right: number | null; bottom: number | null; left: number | null } | null;
  size: { w: number | null; h: number | null } | null;
}

/** Oblik top-level polja `preview` koje analyzeDocx vraca (slice 1; obogaceno za faksimil). */
export interface PreviewModel {
  paragraphs: PreviewParagraph[];
  truncated: boolean;
  /** Fusnote dokumenta (renderiraju se na dnu). */
  footnotes?: PreviewFootnote[];
  /** Dominantni font tijela (za baznu tipografiju stranice); faksimil. */
  baseFont?: string | null;
  /** Dominantna velicina tijela u tockama; faksimil. */
  baseSize?: number | null;
  /** Margine/velicina stranice iz sectPr; faksimil. */
  page?: PreviewPage | null;
}

/** Izvor nalaza (za grupiranje i boju u UI-ju). */
export type PreviewFlagSource =
  | 'typo'
  | 'register'
  | 'reference-missing'
  | 'reference-uncited'
  | 'reference-incomplete'
  | 'legal-uncited'
  | 'submission'
  | 'numeric'
  | 'grammar'
  | 'existence'
  | 'issue-anchor'
  | 'footnote-anchor';

/** Usidren nalaz spreman za inline isticanje u pregledu. */
export interface PreviewFlag {
  /** 1-based indeks odlomka (poravnat s PreviewParagraph.index). 0 kad je nalaz vezan uz fusnotu. */
  paragraphIndex: number;
  /** Ako je postavljeno, nalaz cilja FUSNOTU (zaseban koordinatni prostor), ne odlomak tijela. */
  footnoteId?: number;
  /** Tekstualni isjecak koji renderer trazi unutar odlomka radi preciznog isticanja; moze biti ''. */
  excerpt: string;
  severity: PreviewSeverity;
  /** Stabilan identifikator vrste nalaza (kind ili kategorija izvora). */
  kind: string;
  /** Ljudska oznaka na hrvatskom. */
  title: string;
  source: PreviewFlagSource;
}

const REGISTER_LABELS: Record<string, string> = {
  [KIND_DUGA_RECENICA]: 'Duga rečenica',
  [KIND_OD_STRANE]: 'Konstrukcija „od strane”',
  [KIND_KOLOKVIJALIZAM]: 'Kolokvijalizam',
  [KIND_PRVO_LICE]: 'Prvo lice',
};

const EXCERPT_MAX = 80;

/** Skrati isjecak na razumnu duljinu za trazenje podniza (dulji isjecci ne pomazu lociranju). */
function trimExcerpt(s: unknown): string {
  const t = String(s ?? '').trim();
  return t.length > EXCERPT_MAX ? t.slice(0, EXCERPT_MAX).trimEnd() : t;
}

/** 0 ili veci cijeli broj (indeksi odlomaka nikad nisu negativni). */
function isParagraphOrdinal(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0;
}

/**
 * Skupi usidrene nalaze iz `result.details` u listu PreviewFlag (1-based paragraphIndex).
 * Prima labavo tipiziran `details` (analyzeDocx vraca `any`); tolerantan na polja koja fale.
 */
export function collectPreviewFlags(details: any): PreviewFlag[] {
  const flags: PreviewFlag[] = [];
  if (!details || typeof details !== 'object') return flags;

  // 1) Tipografija (typoLint): paragraphIndex 0-based -> 1-based
  for (const f of details.typoLint?.findings ?? []) {
    if (!isParagraphOrdinal(f?.paragraphIndex)) continue;
    flags.push({
      paragraphIndex: f.paragraphIndex + 1,
      excerpt: trimExcerpt(f.excerpt),
      severity: f.kind === KIND_HOMOGLIF_CIRILICA ? 'error' : 'warning',
      kind: String(f.kind ?? 'tipografija'),
      title: TYPO_LABELS[f.kind] ?? String(f.kind ?? 'Tipografska napomena'),
      source: 'typo',
    });
  }

  // 2) Registar i jasnoca (registerLint): 0-based -> 1-based; informativno (ne ulazi u ocjenu)
  for (const f of details.registerLint?.findings ?? []) {
    if (!isParagraphOrdinal(f?.paragraphIndex)) continue;
    flags.push({
      paragraphIndex: f.paragraphIndex + 1,
      excerpt: trimExcerpt(f.excerpt),
      severity: 'info',
      kind: String(f.kind ?? 'registar'),
      title: REGISTER_LABELS[f.kind] ?? String(f.kind ?? 'Registar i jasnoća'),
      source: 'register',
    });
  }

  // 2b) Gramatika i stil (grammarLint): 0-based -> 1-based; savjetodavno (ne ulazi u ocjenu)
  for (const f of details.grammarLint?.findings ?? []) {
    if (!isParagraphOrdinal(f?.paragraphIndex)) continue;
    flags.push({
      paragraphIndex: f.paragraphIndex + 1,
      excerpt: trimExcerpt(f.excerpt),
      severity: 'info',
      kind: String(f.kind ?? 'gramatika'),
      title: GRAMMAR_KIND_LABELS[f.kind] ?? String(f.kind ?? 'Gramatika i stil'),
      source: 'grammar',
    });
  }

  // 3) Citatnice bez podudaranja u literaturi (.p vec 1-based); isjecak = doslovna citatnica (raw)
  for (const c of details.missingReferences ?? []) {
    if (!isParagraphOrdinal(c?.p)) continue;
    flags.push({
      paragraphIndex: c.p,
      excerpt: trimExcerpt(c.raw ?? `${c.author ?? ''} ${c.year ?? ''}`),
      severity: 'error',
      kind: 'citat-bez-literature',
      title: 'Citatnica nije pronađena u literaturi',
      source: 'reference-missing',
    });
  }

  // 4) Izvori iz literature bez citata u tekstu (.p 1-based, u popisu literature)
  for (const r of details.uncitedReferences ?? []) {
    if (!isParagraphOrdinal(r?.p)) continue;
    flags.push({
      paragraphIndex: r.p,
      excerpt: trimExcerpt(r.text ?? `${r.author ?? ''} ${r.year ?? ''}`),
      severity: 'warning',
      kind: 'izvor-bez-citata',
      title: 'Izvor iz literature nije citiran u tekstu',
      source: 'reference-uncited',
    });
  }

  // 5) Mogući nepotpuni bibliografski zapisi (.p 1-based)
  for (const r of details.incompleteReferences ?? []) {
    if (!isParagraphOrdinal(r?.p)) continue;
    flags.push({
      paragraphIndex: r.p,
      excerpt: trimExcerpt(r.text),
      severity: 'warning',
      kind: 'nepotpun-zapis',
      title: 'Mogući nepotpun bibliografski zapis',
      source: 'reference-incomplete',
    });
  }

  // 6) Pravni engine: jedinice literature bez punog navoda u fusnotama (.paragraph 1-based)
  for (const b of details.legalCitationEngine?.bibliographyUncited ?? []) {
    if (!isParagraphOrdinal(b?.paragraph)) continue;
    flags.push({
      paragraphIndex: b.paragraph,
      excerpt: trimExcerpt(b.text),
      severity: 'warning',
      kind: 'pravni-izvor-bez-fusnote',
      title: 'Jedinica literature nije citirana u fusnotama',
      source: 'legal-uncited',
    });
  }

  // 7) Savjetodavni submission linter (naslov-tocka, izravni citat bez stranice, gola poveznica,
  //    nesklad autor-godina, nevaljan ISBN/DOI...). paragraphIndex je vec 1-based; 0 = razina dokumenta.
  for (const f of details.submissionLint?.findings ?? []) {
    if (!isParagraphOrdinal(f?.paragraphIndex) || f.paragraphIndex < 1) continue;
    flags.push({
      paragraphIndex: f.paragraphIndex,
      excerpt: trimExcerpt(f.excerpt),
      severity: f.severity === 'error' ? 'error' : f.severity === 'info' ? 'info' : 'warning',
      kind: String(f.kind ?? 'submission'),
      title: SUBMISSION_LABELS_HR[f.kind] ?? String(f.kind ?? 'Napomena za predaju'),
      source: 'submission',
    });
  }

  // 8) Brojke koje se ne slazu: svako pojavljivanje dobiva vlastitu oznaku (1-based), savjetodavno.
  for (const c of details.numericConsistency?.conflicts ?? []) {
    const text = describeNumericConflict(c);
    if (!text) continue;
    for (const o of c.occurrences) {
      if (!isParagraphOrdinal(o?.paragraphIndex) || o.paragraphIndex < 1) continue;
      flags.push({
        paragraphIndex: o.paragraphIndex,
        excerpt: trimExcerpt(o.excerpt),
        severity: 'info',
        kind: 'brojke',
        title: text.title,
        source: 'numeric',
      });
    }
  }

  return flags;
}

// "odlomak N" ili "odlomak N: <tekst>"; tekst ide do sljedeceg ';' ili kraja segmenta.
const ISSUE_ANCHOR_RE = /odlomak\s+(\d+)(?:\s*:\s*([^;]*))?/gi;

function normSeverity(s: unknown): PreviewSeverity {
  return s === 'error' || s === 'warning' || s === 'info' ? s : 'warning';
}

/** Parovi (odlomak, isjecak) koje opis nalaza imenuje kao "odlomak N" ili "odlomak N: <tekst>". */
function anchorsInDetail(detail: string): Array<[number, string]> {
  return [...detail.matchAll(ISSUE_ANCHOR_RE)]
    .map((m): [number, string] => [Number(m[1]), trimExcerpt(m[2] ?? '')])
    .filter(([p]) => Number.isInteger(p) && p >= 1);
}

/**
 * Usidri nalaze (Issue) na odlomke. Izvor je strukturirano polje `issue.paragraphs` (DAN-1653);
 * opis se tada cita samo za isjecak uz ISTI odlomak. Nalaz bez polja cita se iz opisa kao prije,
 * a kategorija 'formatting' se ondje NAMJERNO preskace: bez popisa mjesta font, margine i prored
 * su svojstva cijelog dokumenta (renderPreviewSide), ne oznaka na jednom mjestu.
 */
export function collectIssueAnchors(issues: any[]): PreviewFlag[] {
  const flags: PreviewFlag[] = [];
  for (const it of issues ?? []) {
    if (!it) continue;
    const named = anchorsInDetail(typeof it.detail === 'string' ? it.detail : '');
    const listed = paragraphList(Array.isArray(it.paragraphs) ? it.paragraphs : []);
    const places: Array<[number, string]> = listed.length
      ? listed.map((p) => [p, named.find(([n, ex]) => n === p && ex)?.[1] ?? ''])
      : it.category === 'formatting' ? [] : named;
    for (const [paragraphIndex, excerpt] of places) {
      flags.push({
        paragraphIndex,
        excerpt,
        severity: normSeverity(it.severity),
        kind: String(it.category ?? 'nalaz'),
        title: String(it.title ?? 'Nalaz'),
        source: 'issue-anchor',
      });
    }
  }
  return flags;
}

/** Stabilni checkId -> izvor strukturiranih preview flagova (za precizne lokacije). */
export const REF_SOURCE_BY_CHECK_ID: Readonly<Record<string, PreviewFlagSource>> = {
  'citation.author-year.missing-reference': 'reference-missing',
  'reference.uncited': 'reference-uncited',
  'reference.completeness': 'reference-incomplete',
};

/**
 * Isti odlomak i isti nalaz jednom: oznaka iz opisa bez isjecka otpada kad strukturirani izvor
 * iste provjere vec oznacava taj odlomak (i nosi isjecak).
 */
export function withoutCovered(anchors: readonly PreviewFlag[], structured: readonly PreviewFlag[]): PreviewFlag[] {
  const covered = new Set(structured.map((f) => f.paragraphIndex));
  return anchors.filter((f) => f.footnoteId != null || f.excerpt !== '' || !covered.has(f.paragraphIndex));
}

// "bilj. N" (oznaka fusnote u opisu nalaza pravnog enginea i oblikovanja oznaka fusnota).
const FOOTNOTE_ANCHOR_RE = /bilj\.\s*(\d+)/gi;

/**
 * Usidri nalaze vezane uz FUSNOTE (zaseban koordinatni prostor). Legal Citation Engine i
 * provjera oznaka fusnota utiskuju "bilj. N" u opis (op.cit/Ibid/potpunost prvog navoda,
 * skracenice id., propisi, sudska praksa, ukosena oznaka...). Uzimamo samo broj fusnote (poruka
 * je dijagnostika, ne tekst fusnote, pa se ne moze locirati kao podniz); nalaz cilja cijelu
 * fusnotu. Naslov Issue-a nosi vrstu problema.
 */
export function collectFootnoteAnchors(issues: any[]): PreviewFlag[] {
  const flags: PreviewFlag[] = [];
  for (const it of issues ?? []) {
    if (!it || typeof it.detail !== 'string') continue;
    FOOTNOTE_ANCHOR_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    const seenInIssue = new Set<number>();
    while ((m = FOOTNOTE_ANCHOR_RE.exec(it.detail))) {
      const id = Number(m[1]);
      if (!Number.isInteger(id) || id < 1 || seenInIssue.has(id)) continue;
      seenInIssue.add(id);
      flags.push({
        paragraphIndex: 0,
        footnoteId: id,
        excerpt: '',
        severity: normSeverity(it.severity),
        kind: String(it.category ?? 'fusnota'),
        title: String(it.title ?? 'Nalaz u fusnoti'),
        source: 'footnote-anchor',
      });
    }
  }
  return flags;
}

/**
 * Verdikti OPT-IN provjere postojanja koji se sidre u pregledu. found i unchecked se NAMJERNO
 * preskacu: found nije problem (ne zatrpavamo pregled zelenim oznakama), a unchecked je neparsabilan
 * unos bez lokacijske vrijednosti (posteno, ne pripisujemo mrezi neparsabilnost). Ostaju samo
 * sumnjivi: not-found/weak (provjeri) i not-indexed (domaci izvor, provjeri u Dabru/Hrcku).
 */
const EXISTENCE_FLAG: Record<string, { severity: PreviewSeverity; title: string }> = {
  'not-found': { severity: 'warning', title: 'Izvor nije pronađen u CrossRef' },
  weak: { severity: 'warning', title: 'Slab pogodak u CrossRef, provjeri' },
  'not-indexed': { severity: 'info', title: 'Domaći izvor, provjeri u Dabru/Hrčku' },
};

/** Jedan verdikt provjere postojanja usidren na odlomak literature (details.references[].p). */
export interface ExistenceVerdictInput {
  /** 1-based indeks odlomka reference. */
  p: number;
  /** Verdikt iz verify-existence (found/weak/not-found/not-indexed/unchecked). */
  verdict: string;
}

/**
 * Sidra verdikte OPT-IN online provjere postojanja (verify-existence) na odlomke literature preko
 * `.p`. Provjera je post-analiza, korisnicki klik; verdikti NISU u result.details (ostaju lokalno
 * stanje UI-ja, ne idu na mrezu) pa ih pozivatelj prosljedjuje eksplicitno. Namjerno BEZ isjecka
 * (excerpt=''): flagKey tada razlucuje po naslovu pa se ne sudara s reference-* flagom na istom
 * odlomku (ista referenca moze biti i "nije citirana" i "nije pronadjena" -> oba ostaju vidljiva).
 */
export function collectExistenceFlags(verdicts: ExistenceVerdictInput[] | null | undefined): PreviewFlag[] {
  const flags: PreviewFlag[] = [];
  if (!Array.isArray(verdicts)) return flags;
  for (const v of verdicts) {
    if (!v || !isParagraphOrdinal(v.p) || v.p < 1) continue;
    const spec = EXISTENCE_FLAG[String(v.verdict)];
    if (!spec) continue;
    flags.push({
      paragraphIndex: v.p,
      excerpt: '',
      severity: spec.severity,
      kind: `existence-${v.verdict}`,
      title: spec.title,
      source: 'existence',
    });
  }
  return flags;
}

/**
 * Kljuc za deduplikaciju: ista lokacija (odlomak ILI fusnota) + isti isjecak (prefiks 40 znakova)
 * je isti nalaz. Bez isjecka razlucujemo naslovom, da dva razlicita nalaza bez isjecka na istoj
 * lokaciji (npr. citat bez lokatora i neispravna poveznica) ostanu odvojena.
 */
function flagKey(f: PreviewFlag): string {
  const loc = f.footnoteId != null ? `f${f.footnoteId}` : `p${f.paragraphIndex}`;
  const ex = f.excerpt.slice(0, 40).toLowerCase().replace(/\s+/g, ' ').trim();
  return ex ? `${loc}|ex:${ex}` : `${loc}|t:${f.title}`;
}

/**
 * Skupi SVE usidrene nalaze za pregled: strukturirani (typo/register/reference) plus nalazi
 * usidreni iz opisa Issue-a (odlomci) i fusnota, uz deduplikaciju. Strukturirani se dodaju prvi
 * pa imaju prednost (npr. nepotpuna referenca ostaje iz reference-incomplete, ne iz Issue opisa).
 * Opcionalni `existence` su verdikti OPT-IN provjere postojanja (izvan result.details, prosljeduju
 * se eksplicitno); dodaju se zadnji i bez isjecka pa ne istiskuju nijedan strukturirani flag.
 */
export function collectAllPreviewFlags(
  result: any,
  existence?: ExistenceVerdictInput[] | null,
): PreviewFlag[] {
  const structured = collectPreviewFlags(result?.details);
  const sourceByTitle = new Map<string, PreviewFlagSource>();
  for (const c of result?.checks ?? []) {
    const source = REF_SOURCE_BY_CHECK_ID[c?.id];
    if (source && c.issue) sourceByTitle.set(c.issue.title, source);
  }
  const merged = [
    ...structured,
    ...(result?.issues ?? []).flatMap((it: any) => {
      const source = sourceByTitle.get(it?.title);
      return withoutCovered(collectIssueAnchors([it]), source ? structured.filter((f) => f.source === source) : []);
    }),
    ...collectFootnoteAnchors(result?.issues),
    ...collectExistenceFlags(existence),
  ];
  const seen = new Set<string>();
  const out: PreviewFlag[] = [];
  for (const f of merged) {
    const k = flagKey(f);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}
