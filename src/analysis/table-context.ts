import { attr, direct, els } from '../utils/helpers.ts';
import { paragraphText } from '../docx/parser.ts';
import { TABLE_CAPTION } from './element-captions.ts';

// Gledaj samo susjedni odlomak u istom dijelu rada. Ne preskači crtež ili polje.
function neighbour(t:Element, direction:'previousSibling'|'nextSibling') {
  for(let n=t[direction]; n; n=n[direction]) {
    if(n.nodeType!==1) continue;
    if(n.nodeName!=='w:p') return;
    const p=n as Element;
    if(els(p,'w:sectPr').length) return;
    if(paragraphText(p).trim()) return p;
    if(['w:drawing','w:pict','w:object','w:fldSimple','w:fldChar'].some(tag=>els(p,tag).length)) return;
  }
}

// Broj u jednostavnom SEQ polju može biti bez spremljenog rezultata.
// Naslov postoji, ali Word mora izračunati i prikazati broj.
export function unrenderedCaption(p:Element) {
  const style=attr(direct(direct(p,'w:pPr'),'w:pStyle'),'w:val');
  if(!/^(?:Caption|Natpis|Opis)$/iu.test(style??'')) return false;
  const fields=els(p,'w:fldSimple');
  if(fields.length!==1 || fields[0].parentNode!==p || els(fields[0],'w:t').some(t=>t.textContent?.trim()) ||
     els(p,'w:instrText').length || els(p,'w:del').length || els(p,'w:vanish').length) return false;
  const seq=/^\s*SEQ\s+(Tablica|Table|Tabela)(?:\s+\\\*\s+ARABIC)?\s*$/iu.exec(attr(fields[0],'w:instr')??'');
  if(!seq) return false;
  const children=Array.from(p.childNodes);
  const i=children.indexOf(fields[0]);
  const part=(ns:ChildNode[])=>ns.filter(n=>n.nodeName==='w:r').map(n=>n.textContent).join('').trim();
  return part(children.slice(0,i)).toLowerCase()===seq[1].toLowerCase() &&
    /^[.:–-]\s*\p{L}/u.test(part(children.slice(i+1)));
}

export function tableContext(table:Element) {
  if(els(table,'w:tblCaption').length || els(table,'w:tbl').length) return;
  const before=neighbour(table,'previousSibling'), after=neighbour(table,'nextSibling');
  if([before,after].some(p=>p && TABLE_CAPTION.test(paragraphText(p).trim()))) return;
  if(before && unrenderedCaption(before)) return 'seq';
  if(after && unrenderedCaption(after)) return;
  if(els(table,'w:fldSimple').length || els(table,'w:fldChar').length || els(table,'w:object').length) return;
  const cells=els(table,'w:tc');
  const content=(c:Element)=>els(c,'w:p').map(p=>paragraphText(p).trim()).join(' ').trim();
  if(cells.length && cells.every(c=>!content(c) && els(c,'a:blip').length>0)) return 'pictures';
  const lines=els(table,'w:tr').map(r=>els(r,'w:tc'));
  // Ljestvica u upitniku, ne izvještaj s rezultatima ankete.
  if(before && /^Za svaku tvrdnju označite stupanj slaganja na ljestvici od 1 do 5\b/iu.test(paragraphText(before).trim())
      && lines.length>=4 && lines.every(row=>row.length===2)
      && /^Br\.?$/iu.test(content(lines[0][0])) && /^Tvrdnja$/iu.test(content(lines[0][1]))
      && lines.slice(1).every(([num,label],i)=>/^\d+$/.test(content(num)) &&
        Number(content(num))===Number(content(lines[1][0]))+i && content(label))) return 'survey';
  if(lines.length<3 || !lines.every(row=>row.length===2) || !before) return;
  const title=paragraphText(before).trim();
  const labels=lines.map(r=>content(r[0]).toLowerCase().replace(/:$/,''));
  // Kartice s podacima o anketi ili prijavi teme, bez retka rezultata.
  if(labels[0]==='tema' && after && /^Uvodni tekst za ispitanike$/iu.test(paragraphText(after).trim())
      && ['ciljana skupina','broj pitanja','anonimnost','autor','kontakt'].every(s=>labels.includes(s))
      && labels.every(s=>['tema','ciljana skupina','procijenjeno trajanje','broj pitanja','anonimnost','autor','mentor','kontakt'].includes(s))) return 'form';
  if(/^Sažetak za predloženog mentora$/iu.test(title) && labels[0]==='radni naslov'
      && ['autor','predloženi mentor','rok prijave'].every(s=>labels.includes(s))
      && labels.every(s=>['radni naslov','autor','kategorija','disciplinarni okvir','predloženi mentor','rok prijave'].includes(s))) return 'form';
  if(/^popis kratica(?:\s|$)/iu.test(title) &&
     labels.slice(1).every(t=>/^[\p{L}\d.-]{2,16}$/u.test(t))) return 'glossary';
  if((/^temeljna dokumentacijska kartica$/iu.test(title) && ['naslov','autor','mentor'].every(s=>labels.includes(s))) ||
     (/^basic documentation card$/iu.test(title) && ['title','author','mentor'].every(s=>labels.includes(s))) ||
     (/^završni zadatak\b/iu.test(title) && ['pristupnik','studij','mentor'].every(s=>labels.includes(s))) ||
     (/^izjava o autorstvu\b/iu.test(title) && labels.includes('oib') && labels.includes('datum rođenja'))) return 'form';
}

// Samostalan prilog može imati vlastiti opisni naslov. To nije natpis "Tablica".
export function appendixTitle(table:Element) {
  const title=neighbour(table,'previousSibling');
  if(!title || !/^Prilog\s+\d+[.:]\s+\p{Lu}.{4,150}$/u.test(paragraphText(title).trim())) return;
  for(let n=table.nextSibling;n;n=n.nextSibling) {
    if(n.nodeType!==1) continue;
    if(n.nodeName==='w:sectPr') break;
    if(n.nodeName!=='w:p') return;
    const p=n as Element;
    if(['w:drawing','w:object','w:pict','w:fldChar','w:fldSimple'].some(tag=>els(p,tag).length)) return;
    const s=paragraphText(p).trim();
    if(/^Prilog\s+\d+[.:]\s+\p{Lu}/u.test(s)) break;
    if(s) return;
    if(els(p,'w:sectPr').length) break;
  }
  return title;
}

export function tableLayoutTargets(doc:Document) {
  const body=els(doc,'w:body')[0];
  if(!body) return [];
  const nodes=Array.from(body.childNodes).filter(n=>n.nodeType===1) as Element[];
  const result:number[]=[];
  for(const [i,t] of nodes.entries()) {
    if(t.nodeName!=='w:tbl' || els(t,'w:tblpPr').length) continue;
    const p=nodes[i-1];
    if(!p || p.nodeName!=='w:p') continue;
    const s=paragraphText(p).trim();
    if(!(TABLE_CAPTION.test(s) && /\d[.:]?\s+\p{L}/u.test(s) && s.length<=250) && appendixTitle(t)!==p) continue;
    if(['sectPr','br','pageBreakBefore','pPrChange','del','ins','drawing','pict','object','vanish','sdt','p','hyperlink'].some(tag=>els(p,'w:'+tag).length)) continue;
    if(els(p,'w:instrText').some(f=>!/^\s*(SEQ|STYLEREF)\s/i.test(f.textContent??''))) continue;
    const props=direct(p,'w:pPr');
    const flags=['w:keepNext','w:keepLines'].map(tag=>direct(props,tag));
    if(flags.every(Boolean) || flags.some(f=>f && /^(0|off|false)$/i.test(attr(f,'w:val')??''))) continue;
    result.push(i-1);
  }
  return result;
}
