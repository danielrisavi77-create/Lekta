// Slike i tablice. Isto prepoznavanje kao Lektin analyzeElementStructure (src/analysis/element-structure.ts):
// naslov "Tablica 2." ili "Slika 3:" prepoznaje se po oznaci, a poziv je oznaka s brojem u bilo kojem padezu
// ("u Tablici 1"). Provjerava se: brojevi idu 1, 2, 3; broj upotrijebljen dvaput; element na koji tekst ne upucuje.
import type { CoreDoc, CoreFinding } from './types.ts';

type Kind = 'table' | 'figure' | 'chart';
const LABELS: Record<Kind, string[]> = { table: ['tablica', 'tabela', 'table'], figure: ['slika', 'figure'], chart: ['grafikon', 'chart'] };
/** Lektin REFERENCE_STEMS: korijen i nastavci hrvatske imenice. */
const STEMS: Record<Kind, string[]> = {
  table: ['tablic(?:a|e|i|u|om|ama)', 'tabel(?:a|e|i|u|om|ama)', 'tables?'],
  figure: ['slik(?:a|e|i|u|om|ama)', 'figures?'],
  chart: ['grafikon(?:a|u|e|om|ima)?', 'charts?'],
};
const CAPTION = /^\s*(Tablica|Tabela|Table|Slika|Figure|Grafikon|Chart)\s*(?:broj\s*)?(\d+(?:\.\d+)*)\s*[.:)\-]?\s*(.*?)\s*$/iu;
const KINDS = Object.keys(LABELS) as Kind[];
const kindOf = (label: string): Kind | null => KINDS.find((k) => LABELS[k].includes(label.toLocaleLowerCase('hr'))) ?? null;
const referenceRegex = (kind: Kind) => new RegExp(`\\b(?:${STEMS[kind].join('|')})\\s+(?:broj\\s+)?(\\d+(?:\\.\\d+)*)\\b`, 'giu');

export type Caption = { readonly kind: Kind; readonly number: string; readonly block: number; readonly description: string };

/** Naslovi elemenata: blok koji pocinje oznakom i brojem. */
export function captionsOf(doc: CoreDoc): Caption[] {
  const out: Caption[] = [];
  for (const b of doc.blocks) {
    if (b.kind === 'heading') continue;
    const m = CAPTION.exec(b.text);
    const kind = m ? kindOf(m[1] as string) : null;
    if (m && kind) out.push({ kind, number: m[2] as string, block: b.index, description: (m[3] ?? '').trim() });
  }
  return out;
}

export function checkElements(doc: CoreDoc): CoreFinding[] {
  const captions = captionsOf(doc);
  if (captions.length === 0) return [{ area: 'elements', id: 'elements-none', status: 'none', values: {} }];
  const out: CoreFinding[] = [];
  const captionBlocks = new Set(captions.map((c) => c.block));
  for (const kind of KINDS) {
    const own = captions.filter((c) => c.kind === kind);
    if (own.length === 0) continue;
    const seen = new Set<string>();
    own.forEach((c, i) => {
      const repeated = seen.has(c.number);
      seen.add(c.number);
      if (repeated) out.push({ area: 'elements', id: 'caption-duplicate', status: 'deviation', values: { kind, number: c.number }, block: c.block });
      else if (/^\d+$/.test(c.number) && c.number !== String(i + 1)) out.push({ area: 'elements', id: 'caption-number', status: 'deviation', values: { kind, number: c.number, expected: i + 1 }, block: c.block });
    });
    const referred = new Set<string>();
    for (const b of doc.blocks) {
      if (captionBlocks.has(b.index) || b.kind === 'heading') continue;
      for (const m of b.text.matchAll(referenceRegex(kind))) referred.add(m[1] as string);
    }
    for (const c of own) if (!referred.has(c.number)) out.push({ area: 'elements', id: 'caption-unreferenced', status: 'info', values: { kind, number: c.number }, block: c.block });
  }
  if (out.length === 0) out.push({ area: 'elements', id: 'elements-ok', status: 'ok', values: { n: captions.length } });
  return out;
}
