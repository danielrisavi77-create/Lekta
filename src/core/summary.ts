// L10: gdje je sazetak rada, a gdje njegovo tijelo. Provjeru brojki radi src/audits/summary-figures.ts, jer citac
// brojki nije dio jezgre. Sazetak kojem se ne vidi kraj nije procitan, pa se vraca `null`.
import type { CoreBlock, CoreDoc } from './types.ts';
import { countWords, LITERATURE, normalizedWithoutLeadingNumber } from './text.ts';

const OWN = /^(?:prosireni )?sazetak(?: rada| (?:zavrsnog|diplomskog|doktorskog|seminarskog|specijalistickog)(?: rada)?)?(?: na hrvatskom(?: jeziku)?| hrvatski)?(?: i kljucne rijeci)?$/;
const FOREIGN = /^(?:(?:extended )?(?:abstract|summary)|zusammenfassung|resume|resumen|riassunto|sommario|sazetak na \p{L}+(?: jeziku)?|abstract and keywords|summary and keywords)$/u;
/** Tekst odmah iza oznake: "Sazetak: U radu ...". */
const INLINE = /^\s*(sažetak|sazetak|abstract|summary)\s*[:.]\s*(?=\S)/iu;
const NEXT = /^(?:kljucne rijeci|kljucni pojmovi|keywords|key words|schlusselworter|sadrzaj|table of contents|contents|popis|zahvala|predgovor|izjava|zivotopis|literatura|bibliografija|prilo[gz]|dodat|temeljna dokumentacijska)(?: |$)|^(?:uvod|introduction)$/;
const KEYWORDS = /^\s*(?:ključne riječi|kljucne rijeci|keywords|key words|ključni pojmovi)\s*:/iu;
const MAX_BLOCKS = 14;
const MAX_WORDS = 900;

type SummaryParts = {
  readonly summary: readonly { readonly block: number; readonly text: string }[];
  /** Sve osim sazetaka na svim jezicima i popisa literature. */
  readonly body: readonly CoreBlock[];
};

const nameOf = (b: CoreBlock): string => (b.text.length > 90 ? '' : normalizedWithoutLeadingNumber(b.text));

export function summaryParts(doc: CoreDoc): SummaryParts | null {
  const blocks = doc.blocks.filter((b) => b.text.trim());
  const summary: { block: number; text: string }[] = [];
  const body: CoreBlock[] = [];
  let at = 0;
  while (at < blocks.length) {
    const b = blocks[at] as CoreBlock;
    const inline = b.kind === 'paragraph' ? INLINE.exec(b.text) : null;
    const name = nameOf(b);
    const own = inline ? /^sa/i.test(inline[1] as string) : OWN.test(name);
    if (b.kind === 'table' || (!own && !inline && !FOREIGN.test(name))) {
      body.push(b);
      at += 1;
      continue;
    }
    const part: { block: number; text: string }[] = inline ? [{ block: b.index, text: b.text.slice(inline[0].length) }] : [];
    let next = at + 1;
    while (next < blocks.length) {
      const n = blocks[next] as CoreBlock;
      const nextName = nameOf(n);
      const closed = n.kind === 'heading' || KEYWORDS.test(n.text) || INLINE.test(n.text) || NEXT.test(nextName) || OWN.test(nextName) || FOREIGN.test(nextName);
      if (closed) break;
      part.push({ block: n.index, text: n.text });
      next += 1;
    }
    if (part.length > MAX_BLOCKS || countWords(part.map((p) => p.text).join(' ')) > MAX_WORDS) return null;
    if (own) summary.push(...part);
    at = next;
  }
  const end = body.findIndex((b) => LITERATURE.test(b.text.trim()) && b.kind !== 'table');
  return summary.length > 0 ? { summary, body: withoutReferences(body, end) } : null;
}

/** Popis literature do sljedeceg naslova; prilozi iza njega ostaju dio rada. */
function withoutReferences(body: readonly CoreBlock[], from: number): readonly CoreBlock[] {
  if (from < 0) return body;
  const rest = body.findIndex((b, i) => i > from && (b.kind === 'heading' || b.kind === 'table'));
  return [...body.slice(0, from), ...(rest < 0 ? [] : body.slice(rest))];
}
