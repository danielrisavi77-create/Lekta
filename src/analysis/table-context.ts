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
function unrenderedCaption(p:Element) {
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

// Sama vrsta dokumenta nije dovoljna. Namjenu radne mreže moraju potvrditi
// susjedni opis, zaglavlje i redci.
export function workingGrid(table:Element, kind:string) {
  if(!['presentation','preparation','questionnaire','bibliography','instructions'].includes(kind)) return;
  if(['tblCaption','tbl','del','ins','drawing','pict','object','fldChar','fldSimple','vMerge','gridSpan'].some(tag=>els(table,'w:'+tag).length)) return;
  const before=neighbour(table,'previousSibling');
  if(!before || unrenderedCaption(before)) return;
  const after=neighbour(table,'nextSibling');
  if(after && unrenderedCaption(after)) return;
  const clean=(p:Element)=>paragraphText(p).trim().replace(/\s+/gu,' ').toLowerCase();
  const title=clean(before);
  if(TABLE_CAPTION.test(title) || (after && TABLE_CAPTION.test(clean(after)))) return;
  const [headers,...rows]=els(table,'w:tr').map(r=>els(r,'w:tc').map(c=>els(c,'w:p').map(clean).join(' ').trim()));
  if(!headers || headers.some(h=>!h || h.includes('|')) || rows.length<2 || !rows.every(r=>r.length===headers.length && r.every(Boolean))) return;
  const head=headers.join('|');
  const questionIds=/^q\d+(?:\s*[,–-]\s*q\d+)*$/u;

  if(kind==='presentation' && /^raspodjela(?: govornika)?$/u.test(title) && head==='govornik|slajdovi|trajanje|fokus' &&
     rows.every(r=>/^\d+(?:\s*[,–-]\s*\d+)*$/u.test(r[1]) && /^[≈~]?\s*\d+:[0-5]\d$/u.test(r[2]))) return 'raspored izlaganja';

  if(kind==='preparation') {
    if(/^legenda\b/u.test(title) && /^govornik\|fokus pitanja\|pitanja\b/u.test(head) && headers.length===3 &&
       rows.every(r=>questionIds.test(r[2]))) return 'raspodjela pitanja';
    if(/\bpitanja\b/u.test(title) && head==='pitanje|na što paziti' &&
       rows.filter(r=>r[0].endsWith('?')).length>=2) return 'podsjetnik za odgovore';
    if(/istraživački dizajn/u.test(title) && /^pojam\|(?:značenje u radu|što znači u tvom radu)$/u.test(head) &&
       rows.every(r=>/\p{L}/u.test(r[0]) && /\p{L}/u.test(r[1]))) return 'pojmovnik za pripremu';
  }

  if(kind==='questionnaire') {
    if(/^mapiranje varijabli\b/u.test(title) && head==='koncept|varijabla|pitanja|mjera' &&
       rows.every(r=>questionIds.test(r[2]))) return 'poveznica varijabli i pitanja';
    const section=neighbour(before,'previousSibling');
    if(section && /\bcodebook$/u.test(clean(section)) && /^varijabla\|pitanje(?: \(skraćeno\))?\|skala\|kodiranje\|uloga(?:\|smjer hipoteze)?$/u.test(head) &&
       rows.every(r=>/^q(?:\d+[a-z]?|_ac)\s/u.test(r[1]))) return 'šifrarnik upitnika';
  }

  if(kind==='bibliography' && /izvore|izvora/u.test(title) && headers.length>=4 && headers[0]==='#' && /^izvor\b/u.test(headers[1]) &&
      headers.slice(2).every(h=>/^pogl\.\s*\d+$/u.test(h)) &&
      rows.every((r,i)=>Number(r[0])===i+1 && r.slice(2).every(c=>/^[✓—]$/u.test(c)))) return 'kazalo izvora po poglavljima';

  if(kind==='instructions') {
    if(/provjeru ispunjavanja/u.test(title) && /^zahtjev(?: \([^|]+\))?\|specifikacija\|status$/u.test(head) &&
       rows.every(r=>r[2].length<=32 && /[✓☑☐]$/u.test(r[2]))) return 'kontrolni popis za predaju';
    if(/statistika rada$/u.test(title) && head==='metrika|vrijednost' &&
       ['stranica','broj riječi','broj poglavlja','broj tablica'].every(label=>rows.some(r=>r[0].includes(label))) &&
       rows.every(r=>/^(?:ukupno stranica|stranice teksta|broj (?:riječi|paragrafa|poglavlja|potpoglavlja|tablica|izvora)|hrvatski izvori|aktualni izvori|peer-reviewed članci)(?: |$)/u.test(r[0]) && /^~?[\d\s]+(?:\([\d.,]+\s*%\))?$/u.test(r[1]))) return 'brojač elemenata rada';
  }
}
