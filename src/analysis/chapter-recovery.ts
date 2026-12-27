import type { HeadingCandidate } from './heading-structure';

type Row = { index:number; text:string; headingLevel?:number|null; cell?:unknown; numbered?:boolean;
  decimalRoot?:boolean; decimalListId?:string; decimalStart?:number; runs?:Array<{bold?:boolean}> };

// Tekst naslovnice i opisi ilustracija ne određuju dubinu susjednih poglavlja.
export function hierarchyExclusions(rows:readonly Row[]) {
  const skip=new Set<number>();
  const front=rows.slice(0,80);
  const title=front.findIndex(p=>/^(završni|diplomski) rad\b/iu.test(p.text.trim()));
  const university=front.some(p=>/^sveučilište\b/iu.test(p.text.trim()));
  const names=new Set<string>();
  if (title>=0 && university) {
    const end=front.findIndex((p,i)=>i>title && /^(?:uvod|sažetak|sadržaj|zadatak\b)/iu.test(p.text.trim()));
    const repeatedTitle=front.slice(title+1).some(q=>q.text.trim()===front[title].text.trim());
    const cover=front.slice(0,end<0 ? (repeatedTitle ? front.length : title+10) : end);
    for(const p of cover) {
      const t=p.text.trim();
      if (/^(?:sveučilište|fakultet|završni rad|diplomski rad)\b/iu.test(t) ||
          /^[\p{L} ]+,.*\b(?:19|20)\d{2}/u.test(t)) skip.add(p.index);
      if (p.headingLevel && /^\p{Lu}[\p{L}-]+(?: \p{Lu}[\p{L}-]+){1,2}$/u.test(t) &&
          !/rad$/iu.test(t) && front.some(q=>q.index!==p.index && q.text.trim()===t)) {
        names.add(t);
        skip.add(p.index);
      }
    }
  }
  for(const p of rows) {
    const t=p.text.trim();
    if ((!t && !p.numbered) || /^(?:sadržaj|table of contents|contents)$/iu.test(t) ||
        /^(?:tablica|slika|grafikon)\s+\d+[.:]\s+\S/iu.test(t) ||
        (p.index<=80 && names.has(t))) skip.add(p.index);
  }
  return skip;
}

const code=(r:Row)=>/^(\d+(?:\.\d+)*)\.?\s*(?=\p{L})/u.exec(r.text.replace(/\*{2,}/g,'').trim())?.[1];
const bold=(r:Row)=>r.runs?.some(run=>run.bold);
const clean=(r:Row)=>!r.cell && r.text.trim().length>0 && (r.text.length<=125 || (r.text.length<=160 && r.text.includes('**') && bold(r))) &&
  !/[\n\t|]|[;?]$/.test(r.text.trim()) && !/\s\d+$/.test(r.text.trim());

// Plan je ograničen na prijavljene odlomke i dokazive roditelje ili susjede.
// Bez uklanjanja prefiksa, stvaranja brojeva ili izmjene autorskog teksta.
export function recoverChapters(rows:readonly Row[], manual:number[], jumps:number[], max:number, numbering:number[]=[]) {
  const reported=new Set(manual), skipped=new Set(jumps);
  const plan=new Map<number,HeadingCandidate>();
  function add(p:Row,level:number,why:string) {
    if (!clean(p) || level>max || p.headingLevel===level || (p.numbered && !p.decimalRoot)) return;
    plan.set(p.index,{paragraphIndex:p.index,text:p.text.trim(),proposedLevel:level,confidence:'medium',
      score:8,selectedByDefault:true,existingHeading:!!p.headingLevel,numbered:false,numberPrefix:null,evidence:[why]});
  }
  const hs=rows.filter(r=>r.headingLevel && r.text.trim());
  // Krivu razinu potvrđuju i roditelj i sljedeći broj. Ne mijenjaj broj u tekstu.
  const badNumbers=new Set(numbering);
  for(const [i,p] of hs.entries()) {
    if(!badNumbers.has(p.index) || p.numbered || !i || !hs[i+1]) continue;
    const parent=code(hs[i-1]), level=hs[i-1].headingLevel!;
    if(parent && level===parent.split('.').length && code(p)===parent+'.1' &&
        hs[i+1].headingLevel===level+1 && code(hs[i+1])===parent+'.2') {
      add(p,level+1,'Broj potvrđuju roditelj i sljedeće potpoglavlje');
    }
  }
  for(const [i,p] of hs.entries()) {
    if(!skipped.has(p.index) || p.numbered) continue;
    const prev=hs[i-1], base=prev?.headingLevel??0;
    const depth=p.headingLevel!;
    const path=code(p), parent=prev && code(prev);
    if(parent && path===parent+'.1' && parent.split('.').length===depth-1 &&
       hs[i+1] && code(hs[i+1])===parent+'.2' && !prev.numbered) {
      add(prev,depth-1,'Dubina roditelja potvrđena brojevima dvaju potpoglavlja');
      continue;
    }
    if(!base && depth===2 && hs[i+1]?.headingLevel===1 && !path && bold(p)) {
      add(p,1,'Prvi naslov prije niza glavnih poglavlja');
      continue;
    }
    const group:Row[]=[];
    for(let j=i;j<hs.length && hs[j].headingLevel!>base;j++) group.push(hs[j]);
    if(group.some(q=>q.headingLevel!==depth || q.numbered || !clean(q))) continue;
    if(!base && depth===2 && group.length>=3 && group.every((q,j)=>code(q)===String(j+1) ||
       (j===group.length-1 && /^literatura$/i.test(q.text.trim())))) {
      group.forEach(q=>add(q,1,'Jedinstven niz glavnih poglavlja od broja 1'));
    } else if(depth===base+2 && group.every(q=>!code(q) && bold(q)) &&
      (group.length>=2)) {
      group.forEach(q=>add(q,base+1,'Susjedni naslovi iste dubine bez međurazine'));
    }
  }
  if(manual.length && max>=2) {
    // Wordov popis mora započeti Uvodom. Redni broj potvrđuju ručno upisana djeca.
    const lists:Row[][]=[];
    let current:Row[]=[];
    const counts=new Map<string,number>();
    for(const r of rows) if(r.decimalRoot && r.decimalListId) {
      const ordinal=(counts.get(r.decimalListId)??0)+1;
      counts.set(r.decimalListId,ordinal);
      const number=(r.decimalStart??1)+ordinal-1;
      if(number===1 && /^uvod$/iu.test(r.text.trim())) {
        current=[];
        lists.push(current);
      } else if(!current.length || number!==current.length+1) {
        current=[];
        continue;
      }
      current.push(r);
    }
    for(const roots of lists) {
      if(roots.length<2 || !rows.some(r=>r.index>roots[0].index && r.index<roots[1].index &&
        r.text.trim().length>=55 && !r.headingLevel && !r.numbered) || !/^uvod$/iu.test(roots[0].text.trim()) ||
        roots.some(r=>!clean(r) || (r.headingLevel && r.headingLevel!==1))) continue;
      const children:Row[]=[];
      const nested:Row[]=[];
      for(const [i,r] of roots.entries()) {
        const subset=rows.filter(q=>q.index>r.index && q.index<(roots[i+1]?.index??Infinity));
        let next=1, child=1;
        for(const q of subset) {
          if(q.headingLevel || q.decimalRoot) break;
          if(!reported.has(q.index)) continue;
          if(!clean(q) || q.numbered) break;
          if(max>=3 && next>1 && code(q)===[i+1,next-1,child].join('.')) {
            nested.push(q);
            child++;
            continue;
          }
          if(code(q)!==String(i+1)+'.'+next) break;
          child=1;
          children.push(q);
          next++;
        }
      }
      const earlier=new Set(hs.filter(q=>q.index<roots[0].index).map(q=>q.text.trim().toLowerCase()));
      if(children.some(q=>earlier.has(q.text.trim().toLowerCase()))) continue;
      if(children.length>=2 && children.some(q=>code(q)?.endsWith('.2'))) {
        nested.forEach(r=>add(r,3,'Potvrđen slijed treće razine'));
        roots.forEach(r=>add(r,1,'Wordov popis od Uvoda s potvrđenim podnaslovima'));
        children.forEach(r=>add(r,2,'Oznaka odgovara Wordovu rednom broju roditelja'));
      }
    }
    // Oznake podebljanja mogu biti zalijepljene uz broj. Čitaju se samo za usporedbu.
    for(const [i,p] of rows.entries()) {
      const n=code(p);
      if(!n || !/^[1-9]\d?$/.test(n) || !clean(p) || p.numbered ||
        !(p.headingLevel===1 || (bold(p) && p.text.includes('**')))) continue;
      const children:Row[]=[];
      for(let j=i+1;j<rows.length;j++) {
        const q=rows[j], key=code(q);
        if(!key && !q.headingLevel) continue;
        if(!clean(q) || q.numbered || key!==n+'.'+(children.length+1) ||
            !(reported.has(q.index) || q.headingLevel===2 || (q.text.includes('**') && bold(q)))) break;
        children.push(q);
      }
      if(children.length<2 || !children.some(q=>reported.has(q.index))) continue;
      add(p,1,'Nadnaslov potvrđen uzastopnim potpoglavljima');
      children.forEach(q=>add(q,2,'Uzastopna potpoglavlja s potvrđenim roditeljem'));
    }
  }
  const numbered=rows.filter(q=>q.headingLevel || reported.has(q.index));
  if(manual.length && numbered.length>=5 && numbered.slice(0,3).every(q=>q.headingLevel===1) &&
     numbered.every((q,i)=>clean(q) && !q.numbered && code(q)===String(i+1) && bold(q) &&
       (!q.headingLevel || q.headingLevel===1))) {
    numbered.forEach(q=>add(q,1,'Nastavak potvrđenog niza glavnih poglavlja'));
  }
  return [...plan.values()].sort((a,b)=>a.paragraphIndex-b.paragraphIndex);
}
