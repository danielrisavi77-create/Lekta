// @vitest-environment node
import { DOMParser } from '@xmldom/xmldom';
import { expect,test } from 'vitest';
import * as pairing from '../src/analysis/element-sources';
import { once,withMutants } from './helpers/source-mutant';

const link='https://example.org/slika';
const item='Slika 1. Krajolik, dostupno na: '+link+', 10.1.2025.';
function observe(m:typeof pairing) {
  const count=(listing:string[],under:string)=>{
    const xml='<w:body xmlns:w="urn:test"><w:p><w:r><w:drawing/></w:r></w:p><w:p><w:r><w:t>Slika 1. Krajolik</w:t></w:r></w:p><w:p><w:r><w:t>'+under+'</w:t></w:r></w:p></w:body>';
    const d=new DOMParser().parseFromString(xml,'text/xml') as unknown as Document;
    const index=new Map(Array.from(d.getElementsByTagName('w:p')).map((n,i)=>[n,i+1]));
    const urls=m.listedUrls(['Popis slika',...listing].map(text=>({text})));
    return m.elementSources([],Array.from(d.getElementsByTagName('w:drawing')),index,new Set(index.values()),urls).count;
  };
  return [count([item],'('+link+')'),count([item],''),count([item,item],'('+link+')'),
    count([item],'('+link+'2)'),count([item.replace('Slika 1','Slika 2')],'('+link+')')];
}
test('poveznica ispod natpisa mora se podudarati s izvorom iste slike u popisu',async()=>{
  expect(observe(pairing)).toEqual([1,0,0,0,0]);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/element-sources.ts',mutate}],observe);
  expect(await run(s=>s)).toEqual(observe(pairing));
  expect(await run(s=>once(s,"sources.has(id) ? '' :","false ? '' :"))).not.toEqual(observe(pairing));
});
