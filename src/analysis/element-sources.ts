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

// Dva odvojena bloka s neprekinutim oznakama redaka i istim stupcima.
function numberedContinuation(a:Element,b:Element) {
  if(previous(b)!==a || !TABLE_CAPTION.test(text(previous(a))) || ANY_CAPTION.test(text(next(b)))) return false;
  for(let n=b.previousSibling;n && n!==a;n=n.previousSibling) {
    if(n.nodeType===1 && ['fldChar','fldSimple','del','ins','instrText'].some(tag=>els(n as Element,'w:'+tag).length)) return false;
  }
  const widths=(t:Element)=>els(direct(t,'w:tblGrid'),'w:gridCol').map(c=>Number(attr(c,'w:w')));
  const x=widths(a),y=widths(b);
  const style=(t:Element)=>attr(direct(direct(t,'w:tblPr'),'w:tblStyle'),'w:val');
  if(style(a)!==style(b) || x.length!==2 || y.length!==2 || !x.every((v,i)=>v>0 && y[i]>0 && Math.abs(v-y[i])<=5)) return false;
  if([a,b].some(t=>els(t,'w:tr').length<2 || ['tbl','tblCaption','tblHeader','vMerge','fldChar','fldSimple','del','ins'].some(tag=>els(t,'w:'+tag).length))) return false;
  let prefix='';
  return [...els(a,'w:tr'),...els(b,'w:tr')].every((r,i)=>{
    const cells=els(r,'w:tc');
    if(cells.length!==2 || !els(cells[1],'w:t').some(t=>t.textContent?.trim())) return false;
    const m=/^(\p{L}+\s+br\.)\s*(\d+)$/iu.exec(els(cells[0],'w:p').map(text).join(' '));
    if(!m || Number(m[2])!==i+1) return false;
    if(!i) prefix=m[1];
    return prefix===m[1];
  });
}

/** A one-row tail between a single caption and its source. Never rewrite the XML. */
export function logicalTables(tables: readonly Element[]): Group[] {
  const groups: Group[] = [];
  for (const table of tables) {
    const prior = groups.at(-1);
    if (prior && prior.first === prior.last && numberedContinuation(prior.first,table)) prior.last=table;
    else if (prior && prior.first === prior.last && adjacent(table,'previousSibling',true) === prior.first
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

const figureNumber=(s:string)=>/^(?:Slika|Figure)\s+(\d+(?:\.\d+)*)(?=[.:\s]|$)/iu.exec(s)?.[1];

/** Sam URL ispod slike prihvaćamo samo ako ga popis izrijekom navodi kao
 * izvor iste slike. Sam zapis u popisu ne pokriva izostanak izvora uz sliku. */
export function listedUrls(paragraphs:readonly {text:string}[]) {
  const sources=new Map<string,string>();
  let inside=false;
  for(const p of paragraphs) {
    const row=p.text.trim();
    if(!row) continue;
    if(/^(?:[\d.]+\s+)?(?:popis slika|list of figures)\s*:?$/iu.test(row)) { inside=true; continue; }
    if(!inside) continue;
    const id=figureNumber(row);
    if(!id) { inside=false; continue; }
    const match=/\b(?:dostupno na|izvor|source)\s*:?\s*(https?:\/\/[^\s,()]+)/iu.exec(row);
    sources.set(id,sources.has(id) ? '' : match?.[1]??'');
  }
  return sources;
}

/** One source can cover one logical element. A list entry or unrelated source cannot fill a gap. */
export function elementSources(tables: Group[], images: Element[], index: ParagraphIndexMap, allowed: ReadonlySet<number>, urls:ReadonlyMap<string,string>=new Map()) {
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
    const url=!table && after && caption===after && line && !imageHosts.has(line)
      ? /^\((https?:\/\/[^\s()]+)\)$/iu.exec(text(line))?.[1] : undefined;
    const matchedUrl=url && urls.get(figureNumber(text(caption))??'')===url ? line : null;
    const source = matchedUrl ?? anchoredSource ?? (caption && SOURCE_BESIDE.test(text(caption)) ? caption
      : beyondNote && !imageHosts.has(beyondNote) ? standalone(beyondNote) : null);
    const unique = source && !used.has(source) ? source : null;
    if (unique) used.add(unique);
    return {kind:table ? 'table' : 'figure', paragraph:at, continued:first !== last,
      caption:caption ? index.get(caption) : undefined, ...(unique && matchedUrl ? {listedUrl:true} : {}), source:unique ? index.get(unique) : undefined};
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
