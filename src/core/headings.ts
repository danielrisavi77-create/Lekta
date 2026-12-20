// Naslovi i numeracija. Provjera razina je Lektin `warningsFor` (text.ts: levelWarnings) nad pravim naslovima
// dokumenta; jezgra ne pogada kandidate, to ostaje .docx analizi.
import type { CoreDoc, CoreFinding } from './types.ts';
import { headingNumberPrefix, levelWarnings } from './text.ts';

const DEFAULT_MAX_LEVEL = 3;

/** Brojevi na pocetku naslova idu 1, 2, 3; podrazine 1.1, 1.2 unutar svog poglavlja. */
function numberingGaps(headings: readonly { index: number; level: number; prefix: string | null }[]): CoreFinding[] {
  const out: CoreFinding[] = [];
  const last = new Map<string, number>();
  for (const h of headings) {
    if (!h.prefix || !/^\d/.test(h.prefix)) continue;
    const parts = h.prefix.replace(/[.)]$/, '').split('.').map(Number);
    const up = parts.slice(0, -1).join('.');
    const own = parts[parts.length - 1] as number;
    const before = last.get(up) ?? 0;
    if (own !== before + 1) {
      out.push({ area: 'headings', id: 'numbering-gap', status: 'deviation', values: { number: h.prefix.replace(/[.)]$/, ''), expected: [...parts.slice(0, -1), before + 1].join('.') }, block: h.index });
    }
    last.set(up, own);
    last.set(parts.join('.'), 0);
  }
  return out;
}

export function checkHeadings(doc: CoreDoc, maxLevel = DEFAULT_MAX_LEVEL): CoreFinding[] {
  const headings = doc.blocks
    .filter((b) => b.kind === 'heading')
    .map((b) => ({ index: b.index, level: b.level ?? 1, text: b.text.trim(), prefix: headingNumberPrefix(b.text) }));
  if (headings.length === 0) return [{ area: 'headings', id: 'no-headings', status: 'info', values: {} }];
  const out: CoreFinding[] = [];
  const warned = new Set<number>();
  for (const w of levelWarnings(headings)) {
    // Preskocena razina je ujedno i siroce; citatelju je dovoljan jedan nalaz po naslovu.
    if (w.kind === 'orphan-level' && warned.has(w.index)) continue;
    warned.add(w.index);
    const h = headings.find((x) => x.index === w.index);
    out.push({ area: 'headings', id: w.kind, status: 'deviation', values: { text: h?.text ?? '', level: h?.level ?? 0 }, block: w.index });
  }
  for (const h of headings) {
    if (h.text === '') out.push({ area: 'headings', id: 'empty-heading', status: 'deviation', values: {}, block: h.index });
    else if (h.level > maxLevel) out.push({ area: 'headings', id: 'too-deep', status: 'deviation', values: { text: h.text, level: h.level, max: maxLevel }, block: h.index });
  }
  const numbered = headings.filter((h) => h.prefix !== null);
  if (numbered.length > 0 && numbered.length < headings.length) {
    out.push({ area: 'headings', id: 'mixed-numbering', status: 'deviation', values: { numbered: numbered.length, total: headings.length } });
  }
  out.push(...numberingGaps(headings));
  if (out.length === 0) out.push({ area: 'headings', id: 'headings-ok', status: 'ok', values: { n: headings.length } });
  return out;
}
