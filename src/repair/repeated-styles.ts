/**
 * Isti `w:styleId` zapisan vise puta u `word/styles.xml`.
 *
 * Googleovi Dokumenti pri izvozu znaju zapisati goli "normal", a iza njega puni "Normal" s istim id-om
 * (isto i za naslove). Analiza cita ZADNJI zapis (`parseStyles` u `src/docx/parser.ts`), pa ga cita i
 * krpa i popravak. Drugi programi mogu uzeti i raniji, a tada popravak ne bi bio vidljiv. Zato se stil
 * koji je popravak promijenio upisuje i na mjesta ranijih zapisa. Stil koji nije mijenjan se ne dira.
 */
interface StyleBlock { block: string; start: number; end: number }

// Samozatvarajuca alternativa ide PRVA: inace bi prazan stil "progutao" sljedeci (RE-24).
const STYLE_SOURCE = '<w:style\\b[^>]*/>|<w:style\\b[^>]*>[\\s\\S]*?</w:style>';

/** Zapis stila koji vrijedi: zadnji s tim id-om. */
export function findStyleBlock(stylesXml: string, styleId: string): StyleBlock | null {
  const at = stylesXml.lastIndexOf(`w:styleId="${styleId}"`);
  if (at < 0) return null;
  const style = new RegExp(STYLE_SOURCE, 'y');
  style.lastIndex = Math.max(0, stylesXml.lastIndexOf('<', at));
  const match = style.exec(stylesXml);
  return match ? { block: match[0], start: match.index, end: match.index + match[0].length } : null;
}

const styleKey = (block: string): string | null => {
  const tag = block.slice(0, block.indexOf('>'));
  const id = /\bw:styleId="([^"]*)"/.exec(tag)?.[1];
  return id === undefined ? null : `${/\bw:type="([^"]*)"/.exec(tag)?.[1] ?? 'paragraph'} ${id}`;
};

/** Ranije zapise promijenjenih stilova izjednaci sa zadnjim. Bez ponovljenih zapisa vraca isti niz. */
export function syncRepeatedStyles(originalXml: string, repairedXml: string): string {
  const lastBlocks = (xml: string) => {
    const last = new Map<string, string>();
    let repeated = false;
    for (const [block] of xml.matchAll(new RegExp(STYLE_SOURCE, 'g'))) {
      const key = styleKey(block);
      if (key === null) continue;
      repeated ||= last.has(key);
      last.set(key, block);
    }
    return { last, repeated };
  };
  const repaired = lastBlocks(repairedXml);
  if (!repaired.repeated) return repairedXml;
  const original = lastBlocks(originalXml).last;
  return repairedXml.replace(new RegExp(STYLE_SOURCE, 'g'), (block) => {
    const key = styleKey(block);
    const current = key === null ? undefined : repaired.last.get(key);
    return current === undefined || current === original.get(key!) ? block : current;
  });
}
