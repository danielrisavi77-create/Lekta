// Obvezni dijelovi. Isto pravilo kao Lektin analyzeRequiredSectionsStructure (src/analysis/required-sections-structure.ts),
// nad pravim naslovima dokumenta umjesto OOXML odlomaka. Dva ili vise podudarnih naslova je dvojba, nikad "nedostaje".
import type { CoreDoc, CoreFinding } from './types.ts';
import { matchesAlias, normalize } from './text.ts';

/** Lektine ugradjene oznake i aliasi, jedan redak po vrsti dijela. */
const BUILTIN: readonly (readonly string[])[] = [
  ['sažetak', 'sazetak', 'summary'],
  ['abstract'],
  ['ključne riječi', 'kljucne rijeci', 'ključne rijeci'],
  ['keywords', 'key words'],
  ['izjava o izvornosti', 'izjava o akademskoj čestitosti', 'akademska čestitost'],
  ['popis kratica', 'list of abbreviations', 'abbreviations'],
  ['popis slika', 'list of figures', 'figures'],
  ['popis tablica', 'list of tables', 'tables'],
  ['prilozi', 'prilog', 'appendices', 'appendix', 'dodatak', 'dodaci', 'privitak'],
  // Nije Lektina vrsta, ali popis literature je obvezan dio gotovo svakog profila.
  ['literatura', 'popis literature', 'bibliografija', 'izvori', 'popis izvora', 'reference', 'references'],
];

/** Aliasi obveznog dijela: njegov ugradjeni redak kad je oznaka jedan od njih, inace sama oznaka. */
export function aliasesOf(label: string): string[] {
  const own = normalize(label);
  const row = BUILTIN.find((aliases) => aliases.some((a) => normalize(a) === own));
  return (row ? row : [label]).map(normalize);
}

export function checkSections(doc: CoreDoc, required: readonly string[]): CoreFinding[] {
  if (required.length === 0) return [{ area: 'sections', id: 'sections-none', status: 'none', values: {} }];
  const headings = doc.blocks.filter((b) => b.kind === 'heading');
  const out: CoreFinding[] = [];
  const missing: string[] = [];
  for (const label of required) {
    const aliases = aliasesOf(label);
    const found = headings.filter((h) => matchesAlias(h.text, aliases));
    if (found.length === 1) continue;
    if (found.length > 1) out.push({ area: 'sections', id: 'section-doubt', status: 'info', values: { name: label, n: found.length }, block: found[1]?.index });
    else missing.push(label);
  }
  if (missing.length > 0) out.unshift({ area: 'sections', id: 'sections-missing', status: 'deviation', values: { names: missing.join(', '), n: missing.length } });
  if (out.length === 0) out.push({ area: 'sections', id: 'sections-ok', status: 'ok', values: { n: required.length } });
  return out;
}
