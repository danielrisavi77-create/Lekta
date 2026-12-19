// Opseg: rijeci tijela prema rasponu fakulteta. Popis literature i ono sto slijedi nije tijelo.
import type { CoreDoc, CoreFinding } from './types.ts';
import { LITERATURE, countWords } from './text.ts';

export function bodyWords(doc: CoreDoc): number {
  let words = 0;
  let inLiterature = false;
  for (const b of doc.blocks) {
    if (b.kind === 'heading') {
      inLiterature = LITERATURE.test(b.text.trim());
      continue;
    }
    if (!inLiterature) words += countWords(b.text);
  }
  return words;
}

export function checkScope(doc: CoreDoc, min: number | null, max: number | null): CoreFinding[] {
  const n = bodyWords(doc);
  if (min === null && max === null) return [{ area: 'scope', id: 'scope-none', status: 'none', values: { n } }];
  if (min !== null && n < min) return [{ area: 'scope', id: 'scope-short', status: 'deviation', values: { n, min, missing: min - n } }];
  if (max !== null && n > max) return [{ area: 'scope', id: 'scope-long', status: 'deviation', values: { n, max, over: n - max } }];
  return [{ area: 'scope', id: 'scope-ok', status: 'ok', values: { n } }];
}
