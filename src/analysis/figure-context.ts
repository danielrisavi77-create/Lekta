import { attr, direct, els, sectionName } from '../utils/helpers.ts';
import { paragraphText } from '../docx/parser.ts';
import { IMAGE_CAPTION, TABLE_CAPTION } from './element-captions.ts';
import { owningParagraph } from './issue-paragraphs.ts';

/** Dimenzije i boja pravokutnika nisu dovoljne za prepoznavanje razdjelnice. */
export function horizontalRule(pict:Element):boolean {
  if(pict.nodeName!=='w:pict') return false;
  const shapes=Array.from(pict.childNodes).filter(n=>n.nodeType===1);
  if(shapes.length!==1 || shapes[0].nodeName!=='v:rect') return false;
  const rect=shapes[0] as Element;
  return /^(?:t|true|1)$/i.test(rect.getAttribute('o:hr')??'') &&
    !Array.from(rect.childNodes).some(n=>n.nodeType===1);
}

function adjacentParagraph(p:Element,dir:'previousSibling'|'nextSibling') {
  for(let n=p[dir];n;n=n[dir]) {
    if(n.nodeType!==1) continue;
    if(n.nodeName!=='w:p') return;
    const candidate=n as Element;
    if(['sectPr','drawing','pict','object','ins','del','vanish'].some(tag=>els(candidate,'w:'+tag).length)) return;
    if(paragraphText(candidate).trim()) return candidate;
    if(['fldSimple','fldChar','instrText'].some(tag=>els(candidate,'w:'+tag).length)) return;
  }
}

function pendingSequence(p:Element) {
  const fields=els(p,'w:fldSimple');
  if(fields.length!==1 || fields[0].parentNode!==p || els(fields[0],'w:t').some(t=>t.textContent?.trim()) ||
     els(p,'w:instrText').length || els(p,'w:fldChar').length) return false;
  const seq=/^\s*SEQ\s+(Slika|Grafikon|Figure|Chart)(?:\s+\\\*\s+ARABIC)?\s*$/iu.exec(attr(fields[0],'w:instr')??'');
  if(!seq) return false;
  const children=Array.from(p.childNodes);
  const i=children.indexOf(fields[0]);
  const part=(ns:ChildNode[])=>ns.filter(n=>n.nodeName==='w:r').map(n=>n.textContent).join('').trim();
  return part(children.slice(0,i)).toLowerCase()===seq[1].toLowerCase() && /^[.:–-]\s*\p{L}/u.test(part(children.slice(i+1)));
}

/** Alternativne oznake samo uz stvarnu sliku i Wordov stil natpisa. */
export function extraFigureTitles(images:readonly Element[]) {
  const claimed=new Set<Element>();
  let deferred=0;
  for(const image of images) {
    const host=owningParagraph(image);
    if(!host || paragraphText(host).trim() || els(host,'w:sectPr').length) continue;
    const above=adjacentParagraph(host,'previousSibling');
    const below=adjacentParagraph(host,'nextSibling');
    if([above,below].some(p=>p && IMAGE_CAPTION.test(paragraphText(p).trim()))) continue;
    if(!below || claimed.has(below)) continue;
    const style=attr(direct(direct(below,'w:pPr'),'w:pStyle'),'w:val');
    if(!/^(?:Caption|Natpis|Opis)$/iu.test(style??'')) continue;
    if(pendingSequence(below)) deferred++;
    else if(!/^(?:Dijagram|Isječak koda|Kod)\s+\d+(?:\.\d+)*\s*[.:–—-]\s*\p{Lu}/u.test(paragraphText(below).trim())) continue;
    claimed.add(below);
  }
  return {total:claimed.size,deferred};
}

/** Potrebni su naslov i stavke obiju navedenih vrsta s brojevima stranica. */
export function combinedIllustrationList(paragraphs:readonly {text:string}[]) {
  for(const [i,p] of paragraphs.entries()) {
    const title=p.text.trim();
    if(!/^popis (?:tablica i (?:slika|grafikona)|(?:slika|grafikona) i tablica)$/iu.test(title)) continue;
    let tables=false,images=false;
    const expected=/grafikona/iu.test(title) ? /^Grafikon/iu : /^Slika/iu;
    for(let j=i+1;j<paragraphs.length;j++) {
      const row=paragraphs[j].text.trim();
      if(!row) continue;
      if(!/[\s.…]\d{1,4}$/u.test(row)) break;
      if(TABLE_CAPTION.test(row)) tables=true;
      else if(IMAGE_CAPTION.test(row) && expected.test(row)) images=true;
      else break;
      if(tables && images) return true;
    }
  }
  return false;
}

const ILLUSTRATION_LIST=new Set(['popisilustracija','listofillustrations']);
const LIST_SUBHEAD=/^(?:popis\s+)?(?:tablic[ea]|slik[ea]|grafikon[ia]|tables|figures|charts)\s*:?$/iu;
const LISTED_PAGE=/[\s.…_]\d{1,4}$/u;

/** Vrste koje zajednički "Popis ilustracija" stvarno navodi, s podnaslovima po vrsti ili bez njih. */
export function illustrationListKinds(paragraphs:readonly {text:string}[]) {
  let tables=false,images=false;
  for(const [i,p] of paragraphs.entries()) {
    if(!ILLUSTRATION_LIST.has(sectionName(p.text))) continue;
    for(let j=i+1;j<paragraphs.length;j++) {
      const row=paragraphs[j].text.trim();
      if(!row) continue;
      if(LIST_SUBHEAD.test(row)) continue;
      if(!LISTED_PAGE.test(row)) break;
      if(TABLE_CAPTION.test(row)) tables=true;
      else if(IMAGE_CAPTION.test(row)) images=true;
      else break;
    }
  }
  return {tables,images};
}

/** Pojedinačni sken priloga s upravnim oznakama već ima naslov dokumenta. */
export function scannedDecision(node:Element, at:number|undefined, paragraphs:readonly {text:string}[]) {
  if(!at || paragraphs[at-1]?.text.trim() || els(node,'a:blip').length!==1) return false;
  const extent=els(node,'wp:extent')[0];
  const w=Number(extent?.getAttribute('cx')), h=Number(extent?.getAttribute('cy'));
  return w>=14*360000 && h>=19*360000 && h>w &&
    /^Prilog\s+\d+[.:]\s+Odluka\s+Etič(?:kog|koga)\s+povjerenstva\s+\p{L}/iu.test(paragraphs[at-2]?.text.trim()??'') &&
    /^KLASA:\s*\d+[\d/-]+,\s*URBROJ:\s*\d+[\d/-]+\b/iu.test(paragraphs[at]?.text.trim()??'');
}
