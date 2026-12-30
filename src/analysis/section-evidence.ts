import { normalize, sectionName } from '../utils/helpers.ts';

type Row = {text:string; headingLevel?:number|null; cell?:unknown;imgRefs?:unknown[]};
export type Inventory = {profileId?:string; tables:boolean; drawings:boolean; charts:boolean;drawingCount?:number};

// Evaluate only non-TOC paragraphs. A descriptive name for the main body is
// supported by chapters between the introduction and conclusion, not by length alone.
export function sectionEvidence(rows:readonly Row[], inventory?:Inventory, contents:readonly Row[]=[], all:readonly Row[]=rows) {
  const names = new Set(rows.map(p=>sectionName(p.text)));
  const intro=rows.findIndex(p=>sectionName(p.text)==='uvod');
  const end=rows.findIndex((p,i)=>i>intro && sectionName(p.text)==='zakljucak');
  const middle=intro>=0 && end>intro ? rows.slice(intro+1,end) : [];
  // An unstyled heading needs independent evidence in the contents.
  const entries=new Set(contents.map(p=>sectionName(p.text.replace(/(?:\t|\.{2,}|…+)\s*\d+\s*$/u,''))));
  const repeated=new Set(middle.filter(p=>!p.cell && p.text.length<140 &&
    entries.has(sectionName(p.text)) && !/^(?:tablica|slika|grafikon|prilog)/.test(sectionName(p.text)))
    .map(p=>sectionName(p.text)).filter(Boolean));
  const chapter=middle.findIndex(p=>!p.cell && p.text.trim().length>2 && p.text.length<160 &&
    (p.headingLevel===1 || (repeated.size>=2 && repeated.has(sectionName(p.text))) || /^\d{1,2}\.\s+\p{Lu}/u.test(p.text.trim())) &&
    !/^(?:literatura|prilog|popis|sazetak|sadrzaj)/.test(sectionName(p.text)));
  const body=chapter>=0 && middle.slice(chapter+1).some(p=>!p.cell && !p.headingLevel && p.text.trim().length>=80);
  // The marker is case-sensitive even though the word "prilog" is not:
  // a preposition in "prilog u tekstu" is not an appendix identifier.
  const appendix=rows.some(p=>{
    const t=p.text.trim();
    const marker=/^(?:prilog|privitak|dodatak|appendix)\s+(\d+|[A-Z])(?:[.:)– -]|$)/iu.exec(t);
    return !p.cell && marker && /^[A-Z0-9]/.test(marker[1]) &&
      (p.headingLevel || (t.length<120 && !/\s+(?:prikazuje|sadrži|je|donosi)\b/i.test(t)));
  });
  const mentioned=rows.some(p=>{
    for (const match of p.text.matchAll(/\b(?:prilog(?:u|a|e|om)?|privitku|dodatku)\s+(\d+|[A-Z])\b/giu))
      if (/^[A-Z0-9]/.test(match[1])) return true;
    return false;
  });
  const table=inventory?.tables || rows.some(p=>/^(?:tablica|tab\.)\s*\d/i.test(p.text));
  const chart=inventory?.charts || rows.some(p=>/^(?:grafikon|graf|chart)\s*\d/i.test(p.text));
  const image=inventory?.drawings || rows.some(p=>/^(?:slika|sl\.|figure)\s*\d/i.test(p.text));
  const umbrella=rows.findIndex(p=>sectionName(p.text)==='popisilustracija');
  // The heading must be outside the TOC, but the list itself often uses TOC styles.
  const at=umbrella<0 ? -1 : all.indexOf(rows[umbrella]);
  const list:Row[]=[];
  if (at>=0) for(const row of all.slice(at+1,at+101)) {
    if (row.headingLevel || /^(?:prilozi|literatura|zakljucak|zivotopis)$/.test(sectionName(row.text))) break;
    list.push(row);
  }
  const graphHosts=rows.flatMap((p,i)=>p.imgRefs?.length ? [i] : []);
  const allGraphs=inventory?.profileId?.startsWith('libertas-') && !!inventory.drawingCount && !rows.some(p=>/^slika\s+\d/i.test(p.text)) && graphHosts.length===inventory.drawingCount &&
    graphHosts.every(i=>{
      const caption=rows[i-1]?.text.trim();
      return caption && /^grafikon\s+\d/i.test(caption) && list.some(q=>q.text.trim().replace(/(?:\t|\.{2,}|…+)\s*\d+$/,'').trim()===caption);
    });
  const listed=(name:string, label:RegExp)=>names.has(name) || list.some(p=>label.test(p.text));
  const id=inventory?.profileId;
  return (label:string) => {
    const key=normalize(label);
    if (/^(?:obrad[au]|razrad[au])teme$/.test(key)) return body ? 'present' : undefined;
    if (key==='literaturu' && (names.has('literatura') || names.has('popisliterature'))) return 'present';
    if (key==='sazetaksummary' && names.has('sazetak') && names.has('summary')) return 'present';
    if (!inventory) return;
    if (id?.startsWith('libertas-') && key==='popistablicaslikaigrafikona') {
      if ((table || chart || image) && (!table || listed('popistablica',/^tablica\s+\d/i)) &&
          (!chart || listed('popisgrafikona',/^grafikon\s+\d/i)) &&
          (!image || allGraphs || listed('popisslika',/^slika\s+\d/i))) return 'present';
    }
    const efzg=id==='efzg-seminarski';
    const conditional=/\(ukoliko ih ima\)/i.test(label);
    if (!efzg && !conditional) return;
    const base=normalize(label.replace(/\(ukoliko ih ima\)/i,''));
    if (names.has(base)) return 'present';
    if (base==='prilog' || base==='prilozi') {
      if (appendix || names.has('prilozi')) return 'present';
      if (!mentioned) return 'manual';
    }
    if (base==='popistablica' && !table) return 'manual';
    if (base==='popisslika' && !image && !chart) return 'manual';
    if (base==='popisgrafikona' && !chart) return 'manual';
  };
}
