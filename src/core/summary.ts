// L10: gdje je sazetak rada, a gdje njegovo tijelo. Provjeru brojki radi src/audits/summary-figures.ts, jer citac
// brojki nije dio jezgre. Sazetak kojem se ne vidi kraj nije procitan, pa se vraca `null`.
import type { CoreBlock, CoreDoc } from './types.ts';
import { countWords, LITERATURE, normalizedWithoutLeadingNumber } from './text.ts';

const OWN = /^(?:prosireni )?sazetak(?: rada| (?:zavrsnog|diplomskog|doktorskog|seminarskog|specijalistickog)(?: rada)?)?(?: na hrvatskom(?: jeziku)?| hrvatski)?(?: (?:i kljucne rijeci|s kljucnim rijecima)(?: na hrvatskom(?: jeziku)?)?)?$/;
const FOREIGN = /^(?:(?:extended )?(?:abstract|summary)|zusammenfassung|resume|resumen|riassunto|sommario|sazetak (?:i kljucne rijeci |s kljucnim rijecima )?na \p{L}+(?: jeziku)?|abstract and keywords|summary and keywords)$/u;
/** Tekst odmah iza oznake: "Sazetak: U radu ...". */
const INLINE = /^\s*(sažetak|sazetak|abstract|summary)\s*[:.]\s*(?=\S)/iu;
const NEXT = /^(?:kljucne rijeci|kljucni pojmovi|keywords|key words|schlusselworter|sadrzaj|table of contents|contents|popis|zahvala|predgovor|izjava|zivotopis|literatura|bibliografija|prilo[gz]|dodat|temeljna dokumentacijska)(?: |$)|^(?:uvod|introduction)$/;
const KEYWORDS = /^\s*(?:ključne riječi|kljucne rijeci|keywords|key words|ključni pojmovi)(?:[:\s]|$)/iu;
const MAX_BLOCKS = 14;
const MAX_WORDS = 900;

type SummaryParts = {
  readonly summary: readonly { readonly block: number; readonly text: string }[];
  /** Sve osim sazetaka na svim jezicima i popisa literature. */
  readonly body: readonly CoreBlock[];
};

const nameOf = (b: CoreBlock): string => (b.text.length > 90 ? '' : normalizedWithoutLeadingNumber(b.text));

type Section = {
  readonly own: boolean;
  readonly name: string;
  readonly parts: readonly { readonly block: number; readonly text: string }[];
  /** Prvi blok iza cjeline (polozaj u popisu blokova). */
  readonly next: number;
  readonly table: boolean;
  readonly closedBy: 'known' | 'heading' | null;
};

/** Cjelina sazetka koja pocinje na zadanom polozaju, ili `null` kad ondje sazetak ne pocinje. */
function sectionAt(blocks: readonly CoreBlock[], at: number): Section | null {
  const b = blocks[at] as CoreBlock;
  const inline = b.kind === 'paragraph' ? INLINE.exec(b.text) : null;
  const name = inline ? normalizedWithoutLeadingNumber(inline[1] as string) : nameOf(b);
  const own = OWN.test(name);
  if (b.kind === 'table' || (!own && !FOREIGN.test(name))) return null;
  const parts: { block: number; text: string }[] = inline ? [{ block: b.index, text: b.text.slice(inline[0].length) }] : [];
  let next = at + 1;
  let table = false;
  let closedBy: Section['closedBy'] = null;
  while (next < blocks.length) {
    const n = blocks[next] as CoreBlock;
    const nextName = nameOf(n);
    if (KEYWORDS.test(n.text) || INLINE.test(n.text) || NEXT.test(nextName) || OWN.test(nextName) || FOREIGN.test(nextName)) closedBy = 'known';
    else if (n.kind === 'heading') closedBy = 'heading';
    if (closedBy) break;
    table ||= n.kind === 'table';
    parts.push({ block: n.index, text: n.text });
    next += 1;
  }
  return { own, name, parts, next, table, closedBy };
}

const tooLong = (s: Section): boolean => s.parts.length > MAX_BLOCKS || countWords(s.parts.map((p) => p.text).join(' ')) > MAX_WORDS;

export function summaryParts(doc: CoreDoc): SummaryParts | null {
  const blocks = doc.blocks.filter((b) => b.text.trim());
  const summary: { block: number; text: string }[] = [];
  const body: CoreBlock[] = [];
  let at = 0;
  while (at < blocks.length) {
    const section = sectionAt(blocks, at);
    if (!section) {
      body.push(blocks[at] as CoreBlock);
      at += 1;
      continue;
    }
    if (tooLong(section)) return null;
    if (section.own) summary.push(...section.parts);
    at = section.next;
  }
  const end = body.findIndex((b) => LITERATURE.test(b.text.trim()) && b.kind !== 'table');
  return summary.length > 0 ? { summary, body: withoutReferences(body, end) } : null;
}

type SummaryText = {
  readonly language: 'hr' | 'en';
  readonly parts: readonly { readonly block: number; readonly text: string }[];
  /** Kraj je poznata oznaka (kljucne rijeci, drugi sazetak, sadrzaj, uvod), ne bilo koji naslov. */
  readonly complete: boolean;
};

const ENGLISH = /^(?:(?:abstract|summary)(?: and keywords)?|sazetak (?:i kljucne rijeci |s kljucnim rijecima )?na engleskom(?: jeziku)?)$/;

/**
 * Hrvatski i engleski sazeci kojima se vidi i pocetak i kraj, svaki zasebno. Prosireni sazetak, sazetak s tablicom,
 * sazetak bez teksta i sazetak bez vidljivog kraja izostaju, jer im se duljina ne moze pouzdano izmjeriti.
 */
export function summaryTexts(doc: CoreDoc): SummaryText[] {
  const blocks = doc.blocks.filter((b) => b.text.trim());
  const out: SummaryText[] = [];
  let at = 0;
  while (at < blocks.length) {
    const s = sectionAt(blocks, at);
    const language = !s || s.name.startsWith('prosireni') ? null : s.own ? 'hr' : ENGLISH.test(s.name) ? 'en' : null;
    // "3.4. Sažetak" sažima poglavlje, ne rad.
    const chapter = /^\s*\d+\.\d/.test((blocks[at] as CoreBlock).text);
    if (s && language && !chapter && s.closedBy && !s.table && s.parts.length > 0 && !tooLong(s)) out.push({ language, parts: s.parts, complete: s.closedBy === 'known' });
    at = s ? s.next : at + 1;
  }
  return out;
}

/** Popis literature do sljedeceg naslova; prilozi iza njega ostaju dio rada. */
function withoutReferences(body: readonly CoreBlock[], from: number): readonly CoreBlock[] {
  if (from < 0) return body;
  const rest = body.findIndex((b, i) => i > from && (b.kind === 'heading' || b.kind === 'table'));
  return [...body.slice(0, from), ...(rest < 0 ? [] : body.slice(rest))];
}
