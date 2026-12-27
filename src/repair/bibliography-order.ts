/** Sort only consecutive whole entries. Missing anchors, skipped entries and
 * headings separate groups. Never move a reference across those boundaries. */
type Entry = {id:string;paragraphIndices:number[];rawText:string;sortKey?:string};
export function localBibliographyOrder(entries:readonly Entry[]) {
  const order=entries.map(e=>e.id);
  const usable=(e:Entry)=>e.paragraphIndices?.length===1 && Number.isInteger(e.paragraphIndices[0]) &&
    e.sortKey?.trim() && !/^\s*(?:\[|\d+[.)])/u.test(e.rawText);
  for(let i=0;i<entries.length;) {
    if(!usable(entries[i])) {i++; continue;}
    let j=i+1;
    while(j<entries.length && usable(entries[j]) &&
      entries[j].paragraphIndices[0]===entries[j-1].paragraphIndices[0]+1) j++;
    const group=entries.slice(i,j).sort((a,b)=>a.sortKey!.localeCompare(b.sortKey!,'hr'));
    group.forEach((e,n)=>{order[i+n]=e.id;});
    i=j;
  }
  return order;
}
