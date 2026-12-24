/**
 * JEDINA enumeracija odlomaka `word/document.xml` koja odgovara indeksu iz analize.
 *
 * Analiza broji odlomke kroz `bodyParagraphs` (src/docx/parser.ts): svi `w:p`, i oni u tablicama,
 * okvirima i content controlima, OSIM onih u `mc:Fallback` uz koji stoji `mc:Choice`. Word okvir
 * pise dvaput (DrawingML u `mc:Choice`, VML u `mc:Fallback`), a citatelj vidi samo jedan zapis.
 *
 * Popravak naslova je brojao SVAKI `<w:p`, pa je svaki odlomak okvira pomaknuo sve indekse iza
 * sebe. Sidro je tada s pravom odbilo cijeli zahtjev (`stale-anchor`) i nijedan naslov nije bio
 * popravljen (B7, corpus-0052: 35 udvojenih odlomaka, p65 u zahtjevu naspram p100 u popravku).
 *
 * Ovo NIJE pracenje teksta: indeks analize pokazuje na tocno jedan odlomak, a `rawIndex` je isti taj
 * odlomak u brojanju kojim ga popravak nalazi. Istovjetnost s parserom dokazuje tests/repair-heading-enumeration.test.ts.
 */
interface EnumeratedParagraph {
  start: number;
  end: number;
  /** Redni broj medju SVIM `w:p`, s udvojenima iz `mc:Fallback` (1-baziran): `paragraphRanges` u xml-patch.ts. */
  rawIndex: number;
  /** XML odlomka bez ugnijezdenih odlomaka (okvira koje sidri), kao `ownsNode` u parseru. */
  ownXml: string;
}

// `[^<>]*` umjesto `[^>]*`: nezatvoren tag staje na sljedecem `<`, pa je skeniranje linearno.
const TOKEN = /<!--|<!\[CDATA\[|<\?|<(\/?)(?:(w:p)|(?:[\w.-]+:)?(AlternateContent|Choice|Fallback))(?=[\s/>])[^<>]*>/g;
const SKIPPED_BLOCK_END: Readonly<Record<string, string>> = { '<!--': '-->', '<![CDATA[': ']]>', '<?': '?>' };

interface Branch { kind: string; parent: Branch | undefined; hasChoice: boolean }

/** Zrcalo `inSuppressedFallback`: odlucuje NAJBLIZI `mc:Fallback`, i to samo kad uz njega stoji `mc:Choice`. */
function isSuppressed(branch: Branch | undefined): boolean {
  for (let b = branch; b; b = b.parent) if (b.kind === 'Fallback') return b.parent?.hasChoice === true;
  return false;
}

/** Odlomci istim redom i indeksom kao u analizi: element `[i]` je odlomak s `paragraphIndex` i + 1. */
export function enumerateAnalysisParagraphs(documentXml: string): EnumeratedParagraph[] {
  const all: Array<{ start: number; end: number; own: string[]; branch: Branch | undefined }> = [];
  const open: number[] = [];
  let branch: Branch | undefined;
  let consumed = 0;
  const token = new RegExp(TOKEN.source, TOKEN.flags);
  let match: RegExpExecArray | null;
  while ((match = token.exec(documentXml))) {
    const blockEnd = SKIPPED_BLOCK_END[match[0]];
    if (blockEnd) {
      const end = documentXml.indexOf(blockEnd, token.lastIndex);
      if (end < 0) break;
      token.lastIndex = end + blockEnd.length;
      continue;
    }
    const closing = match[1] === '/';
    const selfClosing = /\/\s*>$/.test(match[0]);
    if (!match[2]) {
      const kind = match[3];
      if (closing) { if (branch?.kind === kind) branch = branch.parent; continue; }
      if (kind === 'Choice' && branch) branch.hasChoice = true;
      if (!selfClosing) branch = { kind, parent: branch, hasChoice: false };
      continue;
    }
    const after = match.index + match[0].length;
    if (closing) {
      const index = open.pop();
      if (index === undefined) continue;
      all[index].own.push(documentXml.slice(consumed, after));
      all[index].end = after;
    } else {
      if (open.length) all[open[open.length - 1]].own.push(documentXml.slice(consumed, match.index));
      all.push({ start: match.index, end: selfClosing ? after : -1, own: [match[0]], branch });
      if (!selfClosing) open.push(all.length - 1);
    }
    consumed = after;
  }
  // `hasChoice` je poznat tek na kraju: `mc:Choice` smije stajati i iza `mc:Fallback`.
  return all.filter((p) => p.end >= 0).flatMap((p, i) => (isSuppressed(p.branch) ? [] : [{ start: p.start, end: p.end, rawIndex: i + 1, ownXml: p.own.join('') }]));
}
