import { attr, direct, els } from '../utils/helpers.ts';
import { paragraphText } from '../docx/parser.ts';
import { ANY_CAPTION, TABLE_CAPTION, IMAGE_CAPTION, SOURCE_BESIDE } from './element-captions.ts';
import { owningParagraph, type ParagraphIndexMap } from './issue-paragraphs.ts';

const text = (p: Element | null) => p?.nodeName === 'w:p' ? paragraphText(p).trim() : '';
function adjacent(node: Element, direction: 'previousSibling' | 'nextSibling', crossSection = false): Element | null {
  for (let n = node[direction]; n; n = n[direction]) {
    if (n.nodeType !== 1) continue;
    const p = n as Element;
    if (p.nodeName !== 'w:p' || text(p) || (!crossSection && els(p,'w:sectPr').length) || ['w:drawing','w:pict','w:object'].some(tag => els(p,tag).length)) return p;
  }
  return null;
}
const next = (node: Element) => adjacent(node, 'nextSibling');
const previous = (node: Element) => adjacent(node, 'previousSibling');

function hasBreakBefore(table: Element) {
  for (let n = table.previousSibling; n; n = n.previousSibling) {
    if (n.nodeType !== 1) continue;
    if (n.nodeName !== 'w:p') break;
    const p = n as Element;
    if (els(p,'w:sectPr').length || els(p,'w:lastRenderedPageBreak').length ||
        els(p,'w:br').some(b => attr(b,'w:type') === 'page')) return true;
  }
  return false;
}

interface Group { first: Element; last: Element }
function grid(table: Element) {
  const widths = els(direct(table,'w:tblGrid'),'w:gridCol').map(c => attr(c,'w:w'));
  if (widths.length < 2 || widths.some(w => !w || !(Number(w)>0))) return null;
  return JSON.stringify([attr(direct(direct(table,'w:tblPr'),'w:tblStyle'),'w:val'),widths]);
}

/** A one-row tail between a single caption and its source. Never rewrite the XML. */
export function logicalTables(tables: readonly Element[]): Group[] {
  const groups: Group[] = [];
  for (const table of tables) {
    const prior = groups.at(-1);
    if (prior && prior.first === prior.last && adjacent(table,'previousSibling',true) === prior.first
        && hasBreakBefore(table) && els(prior.first,'w:tr').length >= 2 && els(table,'w:tr').length === 1
        && !els(table,'w:tblHeader').length && !els(table,'w:tblCaption').length
        && TABLE_CAPTION.test(text(previous(prior.first)))
        && SOURCE_BESIDE.test(text(next(table))) && !ANY_CAPTION.test(text(next(table)))
        && grid(table) && grid(table) === grid(prior.first)) {
      prior.last = table;
    } else groups.push({first:table,last:table});
  }
  return groups;
}

/** One source can cover one logical element. A list entry or unrelated source cannot fill a gap. */
export function elementSources(tables: Group[], images: Element[], index: ParagraphIndexMap, allowed: ReadonlySet<number>) {
  const used = new Set<Element>();
  const imageHosts = new Set(images.map(owningParagraph));
  const items = [...tables, ...images.map(image => ({first:image,last:image}))];
  const links = items.map(({first,last}) => {
    const table = first.nodeName === 'w:tbl';
    const host = table ? first : owningParagraph(first);
    const at = index.get(table ? els(first,'w:p')[0] : host);
    const below = host && next(table ? last : host);
    const above = host && previous(host);
    const matcher = table ? TABLE_CAPTION : IMAGE_CAPTION;
    const isCaption = (p: Element | null) => !!p && allowed.has(index.get(p) ?? -1) && matcher.test(text(p));
    const own = isCaption(host) ? host : null;
    const before = isCaption(above) ? above : null;
    const after = isCaption(below) ? below : null;
    const anchoredSource = !table && host && !own && SOURCE_BESIDE.test(text(host)) ? host : null;
    const caption = own ?? (table || anchoredSource ? before ?? after : after ?? before);
    const standalone = (p: Element | null) => p && !ANY_CAPTION.test(text(p)) && SOURCE_BESIDE.test(text(p)) ? p : null;
    const line = after && caption === after ? next(after) : below;
    const beyondNote = line && !imageHosts.has(line) && /^(?:napomena|note)\s*:/i.test(text(line)) ? next(line) : line;
    const source = anchoredSource ?? (caption && SOURCE_BESIDE.test(text(caption)) ? caption
      : beyondNote && !imageHosts.has(beyondNote) ? standalone(beyondNote) : null);
    const unique = source && !used.has(source) ? source : null;
    if (unique) used.add(unique);
    return {kind:table ? 'table' : 'figure', paragraph:at, continued:first !== last,
      caption:caption ? index.get(caption) : undefined, source:unique ? index.get(unique) : undefined};
  });
  const missing = links.filter(l => l.source == null);
  return {links, count:links.length - missing.length, missing:missing.map(l=>l.paragraph)};
}

/** A boxed accounting example or numbered source listing is not a data table.
 * Keep an explicitly captioned grid, even when it contains only one cell. */
export function nonTabularExample(table: Element) {
  if (els(table,'w:tblCaption').length || TABLE_CAPTION.test(text(previous(table))) ||
      TABLE_CAPTION.test(text(next(table)))) return false;
  const rows=els(table,'w:tr');
  if (rows.length===1 && els(table,'w:tc').length===1) {
    const lines=els(table,'w:p').map(text);
    return lines.some(t=>/^\(\d+\)\s+knjiženje\b/i.test(t)) &&
      lines.filter(t=>/^konto\s+\d{3,}/i.test(t)).length>=2;
  }
  if (rows.length<3) return false;
  const cellText=(c:Element)=>els(c,'w:p').map(text).join(' ').trim();
  const heads=els(rows[0],'w:tc').map(cellText);
  return heads.length===2 && heads[0]==='Linija' && heads[1]==='Kod' &&
    rows.slice(1).every((r,i)=>{
      const cells=els(r,'w:tc');
      return cells.length===2 && cellText(cells[0])===(i+1)+':';
    });
}
