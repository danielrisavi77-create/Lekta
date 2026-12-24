// Adapter: Lektini .docx odlomci (result.preview.paragraphs, `headingLevel` iz stila naslova) u model jezgre.
// Uzima samo naslove koje dokument sam oznacava; naslove pogodjene iz izgleda jezgra ne vidi (to je .docx analiza).
import type { CoreBlock, CoreDoc } from './types.ts';

export type LektaParagraph = { readonly index: number; readonly text: string; readonly headingLevel?: number | null; readonly numbered?: boolean; readonly inTable?: boolean };

export function coreDocFromParagraphs(paragraphs: readonly LektaParagraph[]): CoreDoc {
  const blocks: CoreBlock[] = paragraphs.map((p) => {
    const level = typeof p.headingLevel === 'number' && p.headingLevel > 0 ? Math.min(9, Math.floor(p.headingLevel)) : null;
    const numbered = p.numbered ? { numbered: true } : {};
    if (level !== null) return { index: p.index, kind: 'heading', text: p.text, level, ...numbered };
    return { index: p.index, kind: p.inTable ? 'table' : 'paragraph', text: p.text, ...numbered };
  });
  return { blocks };
}
