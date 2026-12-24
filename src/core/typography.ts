// DAN-1654: tekstualni detektori tipografije, zajednicki za analizu .docx-a (src/analysis/typography-structure.ts,
// koja ih zove po tekstualnom cvoru) i popravak jednog nalaza u editoru (./fix.ts, nad CoreDoc blokom).
// Cisti tekst: bez XML-a, DOM-a i mreze. Implementacija je premjestena bez izmjene, pa se nalazi analize ne mijenjaju.
export type TypographyCategory =
  | 'multiple-spaces'
  | 'punctuation-spacing'
  | 'missing-space-after-punctuation'
  | 'quotation-marks'
  | 'dash-consistency'
  | 'ellipsis'
  | 'nonbreaking-spaces'
  | 'decimal-comma'
  | 'percent-format'
  | 'date-format'
  | 'nested-quotes'
  | 'ordinal-numbers'
  | 'number-unit-spacing'
  | 'abbreviation-consistency'
  | 'repeated-punctuation'
  | 'text-tabs'
  | 'manual-line-breaks';

export type TypographyConfidence = 'high' | 'medium' | 'low';

export interface CroatianTypographyRules {
  quotationMarks?: { primary?: 'croatian' | 'english' | 'guillemets'; nested?: 'croatian' | 'english' | 'guillemets' };
  dash?: 'hyphen' | 'en' | 'em' | 'preserve';
  decimalSeparator?: ',' | '.';
  percentSpacing?: 'none' | 'space' | 'nbsp';
  dateFormat?: string;
  ordinalFormat?: 'dot' | 'no-dot';
  numberUnitSpacing?: 'space' | 'nbsp';
  nonbreakingPatterns?: string[];
  abbreviations?: Record<string, string>;
}

/**
 * KATEGORIJE KOJE MIJENJAJU SAMO RAZMAK (audit placenog popravka, 2026-12-09).
 *
 * Ugovor (CLAUDE.md): popravak ne dira autorski tekst; tipografski cistac je iznimka samo za FORMU.
 * Zato pouzdanost `high` (i time zadani odabir u sucelju) smiju imati SAMO ove tri kategorije: one
 * dodaju ili uklanjaju obican razmak. Sve sto mijenja znak (trotocka, ponovljeni znakovi, tabulator
 * i rucni prijelom u razmak, profilne kategorije) je `medium`: ponudeno, ali primijenjeno tek uz
 * izricit odabir korisnika.
 */
export const WHITESPACE_ONLY_CATEGORIES: ReadonlySet<TypographyCategory> = new Set<TypographyCategory>([
  'multiple-spaces', 'punctuation-spacing', 'missing-space-after-punctuation',
]);

export function riskyText(text: string): boolean {
  return /(?:https?:\/\/|www\.|doi\.org|\bdoi:\s*10\.|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|```|<[!?/]?[A-Za-z])/i.test(text);
}

/** Tekst je rizican samo zbog poveznice, DOI-ja ili e-poste (ne koda ili oznaka): razmaci izvan njih su sigurni. */
export function onlyLinkRisk(text: string): boolean {
  return riskyText(text) && !riskyText(text.replace(/\S*(?:https?:\/\/|www\.|doi\.org|\bdoi:|@)\s*\S*/gi, ' '));
}

/** Cijeli razmakom omeden token oko pozicije. */
function tokenAt(text: string, index: number): string {
  let start = index;
  while (start > 0 && !/\s/.test(text[start - 1])) start--;
  let end = index;
  while (end < text.length && !/\s/.test(text[end])) end++;
  return text.slice(start, end);
}

/**
 * Tocka ispred slova dobiva razmak SAMO kad je cijeli token "rijec.Rijec": prethodna rijec ima
 * barem tri slova (nije inicijal ni kratica kao `d.o.o.`, `n.d.`, `I.B.`), sljedeca pocinje velikim
 * pa malim slovima (nije domena `Cancer-Pain.org` ni nastavak `.docx`) i token nema drugih znakova
 * (crtica, kosa crta, znamenka, druga tocka).
 */
function sentenceBoundaryDot(text: string, dot: number): boolean {
  const token = tokenAt(text, dot).replace(/^[(\[„"“'«]+/, '').replace(/[,;:!?)\]”"“'»]+$/, '').replace(/\.$/, '');
  return /^\p{L}\p{Ll}{2,}\.\p{Lu}\p{Ll}{2,}$/u.test(token);
}

export function categoryForSafe(text: string, add: (category: TypographyCategory, start: number, end: number, proposed: string, confidence: TypographyConfidence, evidence: string[]) => void, following = ''): void {
  for (const match of text.matchAll(/ {2,}/g)) add('multiple-spaces', match.index ?? 0, (match.index ?? 0) + match[0].length, ' ', 'high', ['više uzastopnih unutarnjih razmaka']);
  // Interpunkcija koja POCINJE token (`.doc`, `.pdf`, `,5`) nije greskom odvojena od prethodne rijeci.
  // Desni kontekst ide i preko granice cvora: Word cesto razbije `u .pdf` na runove `u .` i `pdf`
  // (provjera pravopisa, rsid), pa je `.` na kraju cvora izgledao kao zavrsna tocka (vub, 2026-12-09:
  // "u .pdf formatu" je postajalo "u.pdf formatu").
  for (const match of text.matchAll(/\s+([,.;:!?])/gu)) {
    const end = (match.index ?? 0) + match[0].length;
    if (/^[\p{L}\p{N}]/u.test(text.slice(end) + following)) continue;
    // Trotocka i tockice rucnog sadrzaja (`Uvod ....... 3`): razmak ispred niza tocaka nije greska.
    if (match[1] === '.' && /^\./.test(text.slice(end) + following)) continue;
    add('punctuation-spacing', match.index ?? 0, end, match[1], 'high', ['razmak neposredno prije interpunkcije']);
  }
  for (const match of text.matchAll(/([,;!?])(?=[\p{L}\p{N}])/gu)) {
    const index = match.index ?? 0;
    const previous = index > 0 ? text[index - 1] : '';
    // Na pocetku cvora ili tokena lijevi kontekst nije poznat, ili je interpunkcija dio tokena.
    if (!previous || /\s/.test(previous)) continue;
    // Decimalni zarez i Vancouver zapis (`1,5`, `2019;24(2)`): zarez i tocka-zarez izmedu znamenki.
    if ((match[1] === ',' || match[1] === ';') && /\d/.test(previous) && /\d/.test(text[index + 1] ?? '')) continue;
    // Oznaka (`<!DOCTYPE`, `<?xml`).
    if (previous === '<') continue;
    add('missing-space-after-punctuation', index, index + 1, `${match[1]} `, 'high', ['nedostaje razmak nakon interpunkcije']);
  }
  for (const match of text.matchAll(/(?<![\d.])\.(?=[\p{L}])/gu)) {
    if (!sentenceBoundaryDot(text, match.index ?? 0)) continue;
    add('missing-space-after-punctuation', match.index ?? 0, (match.index ?? 0) + 1, '. ', 'high', ['nedostaje razmak nakon točke']);
  }
  for (const match of text.matchAll(/([!?])\1+/g)) add('repeated-punctuation', match.index ?? 0, (match.index ?? 0) + match[0].length, match[1], 'medium', ['ponovljen je isti interpunkcijski znak; mijenja znakove, pa traži izričit odabir']);
  // Tocno tri tocke: niz od cetiri i vise (crta za popunjavanje, izostavak) nije trotocka.
  for (const match of text.matchAll(/(?<!\.)\.\.\.(?!\.)/g)) add('ellipsis', match.index ?? 0, (match.index ?? 0) + 3, '…', 'medium', ['tri točke mogu se zapisati jednim znakom trotočke; mijenja znakove, pa traži izričit odabir']);
}

export function profileOccurrences(text: string, rules: CroatianTypographyRules, add: (category: TypographyCategory, start: number, end: number, proposed: string, confidence: TypographyConfidence, evidence: string[]) => void): void {
  if (rules.decimalSeparator === ',') for (const m of text.matchAll(/(?<![\w])\d+\.(\d+)(?![\w])/g)) add('decimal-comma', m.index ?? 0, (m.index ?? 0) + m[0].length, `${m[0].slice(0, m[0].indexOf('.'))},${m[1]}`, 'medium', ['profil traži decimalni zarez']);
  if (rules.percentSpacing === 'space' || rules.percentSpacing === 'nbsp') for (const m of text.matchAll(/(\d)\s*%/g)) add('percent-format', m.index ?? 0, (m.index ?? 0) + m[0].length, `${m[1]}${rules.percentSpacing === 'nbsp' ? '\u00a0' : ' '}%`, 'medium', ['profil definira razmak uz postotak']);
  if (rules.numberUnitSpacing === 'space' || rules.numberUnitSpacing === 'nbsp') for (const m of text.matchAll(/(\d)(?=(?:km|cm|mm|kg|g|mg|m|h|min|s)\b)/gi)) add('number-unit-spacing', m.index ?? 0, (m.index ?? 0) + m[0].length + 0, `${m[1]}${rules.numberUnitSpacing === 'nbsp' ? '\u00a0' : ' '}`, 'medium', ['profil definira razmak između broja i jedinice']);
  if (rules.dash && rules.dash !== 'preserve') {
    const wanted = rules.dash === 'en' ? '–' : rules.dash === 'em' ? '—' : '-';
    for (const m of text.matchAll(/(?<!https?:)[-–—](?!\d)/g)) if (m[0] !== wanted) add('dash-consistency', m.index ?? 0, (m.index ?? 0) + 1, wanted, 'medium', ['profil definira vrstu crtice']);
  }
  if (rules.abbreviations) for (const [from, to] of Object.entries(rules.abbreviations)) for (const m of text.matchAll(new RegExp(`\\b${from.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\b`, 'g'))) add('abbreviation-consistency', m.index ?? 0, (m.index ?? 0) + m[0].length, to, 'medium', ['profil definira standardnu kraticu']);
  if (rules.quotationMarks?.primary) {
    const quote = rules.quotationMarks.primary === 'guillemets' ? ['«', '»'] : rules.quotationMarks.primary === 'english' ? ['“', '”'] : ['„', '“'];
    let opening = true;
    for (const m of text.matchAll(/["“”„‟«»]/g)) { const replacement = opening ? quote[0] : quote[1]; opening = !opening; if (m[0] !== replacement) add('quotation-marks', m.index ?? 0, (m.index ?? 0) + 1, replacement, 'medium', ['profil definira tipografske navodnike']); }
  }
  if (rules.quotationMarks?.nested) {
    const quote = rules.quotationMarks.nested === 'guillemets' ? ['‹', '›'] : rules.quotationMarks.nested === 'english' ? ['‘', '’'] : ['‚', '’'];
    for (const m of text.matchAll(/'([^']+)'/g)) add('nested-quotes', m.index ?? 0, (m.index ?? 0) + m[0].length, `${quote[0]}${m[1]}${quote[1]}`, 'medium', ['profil definira ugniježđene navodnike']);
  }
  if (rules.nonbreakingPatterns) for (const pattern of rules.nonbreakingPatterns) {
    if (!pattern || pattern.length > 100) continue;
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of text.matchAll(new RegExp(escaped, 'g'))) {
      const replacement = m[0].replace(/ /g, '\u00a0');
      if (replacement !== m[0]) add('nonbreaking-spaces', m.index ?? 0, (m.index ?? 0) + m[0].length, replacement, 'medium', ['profil definira nedjeljivi obrazac']);
    }
  }
  if (rules.dateFormat) for (const m of text.matchAll(/\b\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\b/g)) if (!/\.$/.test(m[0])) add('date-format', m.index ?? 0, (m.index ?? 0) + m[0].length, `${m[0]}.`, 'medium', ['profil definira završnu točku datuma']);
  if (rules.ordinalFormat === 'dot') for (const m of text.matchAll(/\b\d+(?=\s+(?:poglavlje|stranica|razina|mjesto)\b)/gi)) add('ordinal-numbers', m.index ?? 0, (m.index ?? 0) + m[0].length, `${m[0]}.`, 'medium', ['profil traži točku uz redni broj']);
}
