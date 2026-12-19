// Sadrzaj. Rucno upisan sadrzaj je Lektin `manualTocCandidates` (src/analysis/field-integrity.ts) nad blokovima:
// promjena stranice ostavila bi ga zastarjelim. Dulji rad s dovoljno naslova dobiva napomenu o automatskom sadrzaju.
import type { CoreDoc, CoreFinding } from './types.ts';

const TITLE = /^\s*(?:sadr[žz]aj|contents|table of contents)\s*:?$/i;
const ENTRY = /(?:[.·…]{2,}\s*\d+\s*$)|(?:\t\s*\d+\s*$)/;
/** Broj naslova od kojeg je sadrzaj koristan. */
export const CONTENTS_FROM_HEADINGS = 4;

/** Naslov sadrzaja, pa barem jedan redak koji zavrsava brojem stranice. */
export function manualContents(doc: CoreDoc): { block: number; entries: number } | null {
  const blocks = doc.blocks;
  for (let i = 0; i < blocks.length; i += 1) {
    const title = blocks[i];
    if (!title || !TITLE.test(title.text)) continue;
    let entries = 0;
    for (let j = i + 1; j < blocks.length; j += 1) {
      const next = blocks[j];
      if (!next || !next.text.trim() || (next.kind === 'heading' && (next.level ?? 1) <= 1)) break;
      if (ENTRY.test(next.text)) entries += 1;
      else if (entries > 0) break;
    }
    if (entries > 0) return { block: title.index, entries };
  }
  return null;
}

export function checkContents(doc: CoreDoc): CoreFinding[] {
  const manual = manualContents(doc);
  if (manual) return [{ area: 'contents', id: 'contents-manual', status: 'deviation', values: { n: manual.entries }, block: manual.block }];
  const headings = doc.blocks.filter((b) => b.kind === 'heading' && !TITLE.test(b.text)).length;
  return headings >= CONTENTS_FROM_HEADINGS
    ? [{ area: 'contents', id: 'contents-auto', status: 'info', values: { n: headings } }]
    : [{ area: 'contents', id: 'contents-short', status: 'none', values: { n: headings } }];
}
