/**
 * Rucno utipkan sadrzaj postaje REZULTAT zivog polja, umjesto da stoji pokraj njega.
 *
 * Do 2026-12-24 je `toc-field-fixer` umetao polje iznad rucnih stavki, pa je student nakon osvjezavanja
 * u Wordu imao dva sadrzaja. Ovdje isti odlomci ostaju u dokumentu kao spremljeni rezultat polja: tekst
 * se ne mijenja dok Word ne osvjezi polje, a tada ga zamijeni stvarnim naslovima i stranicama.
 *
 * Granica: stavka ciji naslov u radu POSTOJI, ali bez stila naslova, nestala bi pri osvjezavanju. Tada je
 * stanje `mismatch` i rucni sadrzaj ostaje jedini. Stavka kojoj u radu nista ne odgovara je zastarjela, pa
 * ne sprjecava pretvorbu: sadrzaj je popis naslova, a ne autorov tekst.
 */
import { headingStyleLevels, paragraphHeadingLevel } from './heading-case.ts';
import { balancedRanges } from './run-level.ts';

const ENTRY = /^(.*?)(?:[.\u00b7\u2026\s]{2,}|\t+\s*)(?:\d{1,4}|[ivxlc]+)\s*$/i;

function textOf(xml: string): string {
  return [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>|<w:tab\s*\/>/g)].map((m) => m[1] ?? '\t').join('');
}

/** Usporedba bez rednog broja, razmaka i velikih slova: `1.2. Metoda` u sadrzaju i `Metoda` s automatskim brojem su isti naslov. */
function key(text: string): string {
  return text.replace(/&[a-z]+;/g, ' ').replace(/^\s*(?:\d+(?:\.\d+)*\.?|[ivxlc]+\.)\s+/i, '').toLocaleLowerCase('hr-HR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** `from` je polozaj neposredno iza naslova "Sadržaj". */
export function wrapManualToc(documentXml: string, stylesXml: string, from: number): { status: 'none' | 'mismatch' } | { status: 'wrapped'; xml: string } {
  const paragraphs = balancedRanges(documentXml, 'w:p');
  const levels = headingStyleLevels(stylesXml);
  const entries: Array<[number, number]> = [];
  let edge = from;
  for (const [open, close] of paragraphs) {
    if (open < from) continue;
    if (documentXml.slice(edge, open).trim()) break;
    const xml = documentXml.slice(open, close);
    if (!ENTRY.test(textOf(xml)) || /<w:(?:fldChar|fldSimple|sdt|ins|del|hyperlink|drawing|pict|sectPr|br)\b/.test(xml)) break;
    entries.push([open, close]);
    edge = close;
  }
  if (entries.length < 2) return { status: 'none' };
  const headings = new Set<string>();
  const plain = new Set<string>();
  for (const [open, close] of paragraphs) {
    if (open >= from && open < edge) continue;
    const xml = documentXml.slice(open, close);
    const text = key(textOf(xml));
    if (text && text.length < 200) ((paragraphHeadingLevel(xml, levels) ?? 9) <= 3 ? headings : plain).add(text);
  }
  const lost = entries.some(([open, close]) => {
    const text = key(textOf(documentXml.slice(open, close)).match(ENTRY)![1]);
    return !headings.has(text) && plain.has(text);
  });
  if (!headings.size || lost) return { status: 'mismatch' };

  const begin = '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>'
    + '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r>'
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
  const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
  const block = documentXml.slice(entries[0][0], edge);
  const first = block.match(/^<w:p\b[^>]*>(?:\s*<w:pPr\b[^>]*\/>|\s*<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>)?/)![0].length;
  const last = block.length - '</w:p>'.length;
  const xml = documentXml.slice(0, entries[0][0])
    + '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtEndPr/><w:sdtContent>'
    + block.slice(0, first) + begin + block.slice(first, last) + end + block.slice(last)
    + '</w:sdtContent></w:sdt>'
    + documentXml.slice(edge);
  return { status: 'wrapped', xml };
}
