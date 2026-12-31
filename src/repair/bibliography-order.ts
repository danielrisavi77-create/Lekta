import { PONOVLJEN_AUTOR } from '../citations/author-year.ts';

/** Sort only consecutive whole entries. Missing anchors, skipped entries and
 * headings separate groups. Never move a reference across those boundaries. */
type Entry = {id:string;paragraphIndices:number[];rawText:string;sortKey?:string};
/** "———. 2012" i "---. Naslov": zapis bez vlastitog autora, cita se samo uz zapis iznad. */
const CRTICA=/^\s*(?:(?:[—―–-]\s?){3,}|_{3,}|[—―]{1,2}\s*[.,])/u;
const bezAutora=(e:Entry)=>{
  const tekst=e.rawText.replace(/^\s*(?:\[\d+\.?\]\.?|\d+[.)])\s*/u,'');
  return CRTICA.test(tekst) || PONOVLJEN_AUTOR.test(tekst);
};
/**
 * `entries` je CIJELI popis, a `odabrani` zapisi koji se smiju pomicati (izostavljen znaci svi). Zapisi s
 * crticama cine blok s autorom iznad i sele se zajedno; blok s prekidom, neodabranim ili nejasnim clanom stoji.
 */
export function localBibliographyOrder(entries:readonly Entry[], odabrani?:ReadonlySet<string>) {
  const usable=(e:Entry)=>(!odabrani || odabrani.has(String(e.id))) &&
    e.paragraphIndices?.length===1 && Number.isInteger(e.paragraphIndices[0]) &&
    !/^\s*(?:\[|\d+[.)])/u.test(e.rawText);
  const slijedi=(a:Entry,b:Entry)=>b.paragraphIndices[0]===a.paragraphIndices[0]+1;
  const blokovi:Entry[][]=[];
  for(const e of entries) {
    if(blokovi.length && bezAutora(e)) blokovi[blokovi.length-1].push(e);
    else blokovi.push([e]);
  }
  const pomican=(b:Entry[])=>b.every(usable) && !!b[0].sortKey?.trim() && !bezAutora(b[0]) &&
    b.every((e,n)=>n===0 || slijedi(b[n-1],e));
  const poredak:Entry[][]=[];
  for(let i=0;i<blokovi.length;) {
    let j=i+1;
    if(pomican(blokovi[i])) while(j<blokovi.length && pomican(blokovi[j]) && slijedi(blokovi[j-1].at(-1)!,blokovi[j][0])) j++;
    poredak.push(...blokovi.slice(i,j).sort((a,b)=>a[0].sortKey!.localeCompare(b[0].sortKey!,'hr')));
    i=j;
  }
  return poredak.flat().map(e=>e.id).filter(id=>!odabrani || odabrani.has(String(id)));
}
