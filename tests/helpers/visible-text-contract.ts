/**
 * PROVJERA VIDLJIVOG TEKSTA PO DOPUSTENOM SKUPU PROMJENA (audit placenog popravka, 2026-12-09).
 *
 * Do sada je real-corpus harness drzao `croatian-typography-fixer` i `bibliography-repair-fixer` u
 * skupu "mijenja tekst po dizajnu", pa je provjera teksta bila preskocena za CIJELI dokument cim je
 * jedan od njih nesto promijenio. Tako su prolazili "1,5" -> "1, 5", "d.o.o." -> "d. o. o." i
 * "u .doc" -> "u.doc".
 *
 * Ovdje su dvije neovisne provjere, obje nad vidljivim tekstom (spojeni `w:t`, tabulator i rucni
 * prijelom kao razmak; rezultati polja izostavljeni jer ih Word regenerira):
 *
 * A. ZASTICENI OBLICI: decimalni broj i Vancouver zapis, lanac kratica ili inicijala, domena ili
 *    datoteka s nastavkom, token koji pocinje interpunkcijom (".doc") i oznaka (`<!DOCTYPE`). Svaki
 *    takav oblik iz ulaza mora postojati u izlazu jednak broj puta ili vise. Oracle je token, ne
 *    pravilo analize, pa ne dijeli njezine slijepe tocke.
 * B. ZNAKOVI: bez ikakvog razmaka, uz kanonizaciju SAMO za kategorije koje je zahtjev stvarno
 *    odabrao, tekst prije i poslije mora biti jednak. Vrijedi kad nijedan drugi fixer koji smije
 *    mijenjati tekst nije nista promijenio.
 *
 * Bez ovisnosti, da ga mutacija moze kopirati u privremeni direktorij.
 */

/** Fixeri koji po ugovoru (src/repair/CLAUDE.md) smiju mijenjati tekst i imaju vlastitu semantiku. */
export const EXEMPT_TEXT_FIXERS: ReadonlySet<string> = new Set(['heading-case-fixer', 'link-doi-fixer', 'toc-field-fixer', 'required-section-fixer']);
/** Fixeri koji mijenjaju tekst, ali se provjeravaju po dopustenom skupu promjena. */
export const CONTRACT_TEXT_FIXERS: ReadonlySet<string> = new Set(['croatian-typography-fixer', 'bibliography-repair-fixer']);

function decode(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

/**
 * Vidljivi tekst po odlomcima (`w:p` u redoslijedu pocetka, ugnijezdeni ukljuceni), bez `w:delText`,
 * `w:instrText` i rezultata polja. Indeks je 1-based, isti kao `paragraphRanges` u
 * bibliography-repair-fixeru.
 */
export function visibleParagraphs(xml: string): string[] {
  const out: string[] = [];
  const open: number[] = [];
  const fieldStack: boolean[] = [];
  let simpleDepth = 0;
  for (const m of xml.matchAll(/<w:p(?=[\s/>])[^>]*?(\/)?>|<\/w:p\s*>|<w:fldSimple\b[^>]*?(\/)?>|<\/w:fldSimple\s*>|<w:fldChar\b[^>]*>|<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>|<w:cr\s*\/>/g)) {
    const token = m[0];
    if (token.startsWith('</w:p')) { open.pop(); continue; }
    if (token.startsWith('<w:p') && !token.startsWith('<w:pPr')) {
      out.push('');
      if (!m[1]) open.push(out.length - 1);
      continue;
    }
    if (token.startsWith('<w:fldSimple')) { if (!m[2]) simpleDepth++; continue; }
    if (token.startsWith('</w:fldSimple')) { simpleDepth = Math.max(0, simpleDepth - 1); continue; }
    if (token.startsWith('<w:fldChar')) {
      const type = token.match(/w:fldCharType="(\w+)"/)?.[1];
      if (type === 'begin') fieldStack.push(false);
      else if (type === 'separate' && fieldStack.length) fieldStack[fieldStack.length - 1] = true;
      else if (type === 'end') fieldStack.pop();
      continue;
    }
    if (!open.length || simpleDepth > 0 || fieldStack.some(Boolean)) continue;
    const index = open[open.length - 1];
    if (m[3] !== undefined) out[index] += decode(m[3]);
    else if (/^<w:br\b/.test(token) && /w:type="(?:page|column)"/.test(token)) continue;
    else out[index] += ' ';
  }
  return out;
}

/** Svi razmaci (tab, prijelom, nedjeljivi) kao jedan obican razmak. */
function normalizeSpaces(text: string): string {
  return text.replace(/[\s   ]+/g, ' ');
}

const PROTECTED_FORMS: Array<{ name: string; re: RegExp }> = [
  { name: 'broj', re: /\d+(?:[.,;:]\d+)+/gu },
  { name: 'kratica', re: /(?<![\p{L}\p{N}])(?:\p{L}{1,3}\.){2,}/gu },
  { name: 'domena ili datoteka', re: /(?<![\p{L}\p{N}.])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.\p{Ll}{2,5}(?![\p{L}\p{N}])/gu },
  { name: 'token s interpunkcijom', re: /(?:^| )[.,;:][\p{L}\p{N}]+/gu },
  { name: 'oznaka', re: /<[!/]?[A-Za-z][^\s>]*/gu },
];

/** Token koji pripada poveznici ili DOI-ju: link-doi-fixer ga smije kanonizirati, pa nije mjerilo. */
function linkLike(text: string, start: number, end: number): boolean {
  const left = text.lastIndexOf(' ', start - 1) + 1;
  const rightSpace = text.indexOf(' ', end);
  const token = text.slice(left, rightSpace < 0 ? text.length : rightSpace);
  return /https?:|www\.|doi|@|\//i.test(token);
}

function protectedForms(text: string, decimalComma: boolean): Map<string, number> {
  // Oblici se traze nad izvornim velikim i malim slovima (nastavak domene je malim slovima, pocetak
  // recenice nije), a usporedba s izlazom ide bez razlike velikih slova (heading-case-fixer).
  let canonical = normalizeSpaces(text);
  if (decimalComma) canonical = canonical.replace(/(\d)\.(\d)/g, '$1,$2');
  const counts = new Map<string, number>();
  for (const form of PROTECTED_FORMS) {
    for (const m of canonical.matchAll(form.re)) {
      const start = m.index ?? 0;
      if (linkLike(canonical, start, start + m[0].length)) continue;
      const key = `${form.name} ${JSON.stringify(m[0].toLowerCase())}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

function occurrences(text: string, needle: string): number {
  let n = 0;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) n++;
  return n;
}

/** Kanonizacija znakova koju odabrane kategorije smiju proizvesti. `null` znaci: nije provjerljivo. */
function characterCanonical(text: string, categories: ReadonlySet<string>): string | null {
  if (categories.has('abbreviation-consistency')) return null;
  let out = text.replace(/[\s   ]+/g, '');
  if (categories.has('ellipsis')) out = out.replace(/…/g, '...');
  if (categories.has('repeated-punctuation')) out = out.replace(/([!?])\1+/g, '$1');
  if (categories.has('quotation-marks') || categories.has('nested-quotes')) out = out.replace(/["“”„‟«»]/g, '"').replace(/['‘’‚‹›]/g, "'");
  if (categories.has('dash-consistency')) out = out.replace(/[-\u2013\u2014]/g, '-');
  if (categories.has('decimal-comma')) out = out.replace(/(\d)\.(\d)/g, '$1,$2');
  if (categories.has('date-format') || categories.has('ordinal-numbers')) out = out.replace(/(\d)\./g, '$1');
  return out;
}

export interface VisibleTextContractInput {
  /** `word/document.xml` prije i poslije. */
  beforeXml: string;
  afterXml: string;
  /** Fixeri koji su stvarno nesto promijenili (changelog). */
  changedFixerIds: readonly string[];
  /** Kategorije koje je zahtjev croatian-typography-fixera odabrao. */
  typographyCategories: readonly string[];
  /** Odlomci (1-based, ulazni dokument) koje bibliography-repair-fixer smije prepisati. */
  bibliographyParagraphs?: readonly number[];
}

/** Popis krsenja ugovora vidljivog teksta; prazan je cisto. */
export function visibleTextContractProblems(input: VisibleTextContractInput): string[] {
  const changed = new Set(input.changedFixerIds);
  if (![...CONTRACT_TEXT_FIXERS].some((id) => changed.has(id))) return [];
  const categories = new Set(input.typographyCategories);
  const skip = new Set(input.bibliographyParagraphs ?? []);
  const before = visibleParagraphs(input.beforeXml);
  const after = visibleParagraphs(input.afterXml);
  const problems: string[] = [];

  const beforeKept = before.filter((_text, i) => !skip.has(i + 1));
  const afterJoined = normalizeSpaces(after.join(' ')).toLowerCase();
  const afterCanonical = categories.has('decimal-comma') ? afterJoined.replace(/(\d)\.(\d)/g, '$1,$2') : afterJoined;
  const forms = protectedForms(beforeKept.join(' '), categories.has('decimal-comma'));
  for (const [key, count] of [...forms].sort(([a], [b]) => a.localeCompare(b))) {
    const literal = JSON.parse(key.slice(key.indexOf(' "') + 1)) as string;
    const found = occurrences(afterCanonical, literal);
    if (found < count) problems.push(`zasticen oblik promijenjen: ${key} (prije ${count}, poslije ${found})`);
  }

  const otherTextFixer = [...changed].some((id) => EXEMPT_TEXT_FIXERS.has(id) || id === 'bibliography-repair-fixer');
  if (!otherTextFixer) {
    const a = characterCanonical(before.join(''), categories);
    const b = characterCanonical(after.join(''), categories);
    if (a !== null && b !== null && a !== b) {
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      problems.push(`znakovi izvan odabranih kategorija: ${JSON.stringify(a.slice(Math.max(0, i - 15), i + 15))} -> ${JSON.stringify(b.slice(Math.max(0, i - 15), i + 15))}`);
    }
  }
  return problems;
}
