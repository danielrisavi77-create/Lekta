type Para = {index:number; text:string; headingLevel?:number|null; cell?:unknown; imgRefs?:unknown[]};

// Only signal a structurally empty interval between real headings, never infer
// missing content from chapter length or from a table-of-contents entry.
export function emptyMainSections(paras: Para[], hasObject: (index:number)=>boolean) {
  const empty: {index:number; label:string}[] = [];
  for (const [i,p] of paras.entries()) {
    if (!p.headingLevel || p.cell || p.imgRefs?.length) continue;
    const match = /^(?:\d+\.?\s*)?(uvod|zaključak|introduction|conclusion)$/i.exec(p.text.trim());
    if (!match) continue;
    for (let j=i+1; j<paras.length; j++) {
      const q=paras[j];
      if (q.cell || q.imgRefs?.length || hasObject(q.index)) break;
      if (!q.text.trim()) continue;
      if (q.headingLevel && q.headingLevel<=p.headingLevel)
        empty.push({index:p.index,label:match[1]});
      break;
    }
  }
  return empty;
}
