// @vitest-environment node
import { expect, test } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { once, withMutants } from './helpers/source-mutant';
import * as pairing from '../src/analysis/element-sources';
import * as citations from '../src/citations/author-year';

const p = (t:string) => '<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>';
const pic = (t='') => '<w:p><w:r><w:drawing/><w:t>'+t+'</w:t></w:r></w:p>';
const table = (rows:number, width=100) => '<w:tbl><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="'+width+'"/></w:tblGrid>'+
  ('<w:tr><w:tc>'+p('A')+'</w:tc><w:tc>'+p('B')+'</w:tc></w:tr>').repeat(rows)+'</w:tbl>';
function analyse(xml:string, m=pairing) {
  const d = new DOMParser().parseFromString('<w:body xmlns:w="urn:test">'+xml+'</w:body>','text/xml');
  const nodes = (name:string) => Array.from(d.getElementsByTagName(name)) as unknown as Element[];
  const idx = new Map(nodes('w:p').map((el,i)=>[el,i+1]));
  return m.elementSources(m.logicalTables(nodes('w:tbl')),nodes('w:drawing'),idx,new Set(idx.values()));
}
const caption = p('Tablica 1. Iznosi'), source = p('Izvor: autor');
const gap = '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>';
const split = caption+table(3)+gap+table(1)+source;
test('jedan redak poslije prijeloma nastavlja istu tablicu samo uz jednake stupce, natpis i izvor',async()=>{
  expect(analyse(split).links).toEqual([{kind:'table',paragraph:2,caption:1,source:11,continued:true}]);
  for(const other of [caption+table(3)+table(1)+source,caption+table(3)+gap+table(1,99)+source,caption+table(3)+gap+table(2)+source,
    caption+table(3)+p('Tablica 2. Druga')+table(1)+source,table(3)+gap+table(1)+source,
    caption+table(3)+gap+table(1)]) expect(analyse(other).links).toHaveLength(2);
  const run = (mutate:(s:string)=>string) => withMutants([{relative:'src/analysis/element-sources.ts',mutate}],m=>analyse(split,m).links.length);
  expect(await run(s=>s)).toBe(1);
  expect(await run(s=>once(s,"adjacent(table,'previousSibling',true)","previous(table)"))).toBe(2);
});
test('izvori u tekstu i dvostruke oznake ne pokrivaju drugu sliku',async()=>{
  const xml=pic()+p('Slika 1. More')+source+source+pic()+p('Slika 2. Grad')+p('Tekst')+source;
  expect(analyse(xml)).toMatchObject({count:1,missing:[5]});
  expect(analyse(pic('Izvor: slika autora')).count).toBe(1);
  const note=pic()+p('Slika 1. More')+p('Napomena: ukupno')+source;
  expect(analyse(note).links[0]).toMatchObject({source:4,caption:2});
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/element-sources.ts',mutate}],m=>analyse(note,m).count);
  expect(await run(s=>s)).toBe(1);
  expect(await run(s=>once(s,'? next(line) : line','? line : line'))).toBe(0);
});
test('podnaslov, napomena urednika, nastavak časopisa i izričita oznaka bez godine',async()=>{
  const ps=['Literatura','[Provjeren popis (APA 7).]','Knjige i znanstveni članci','Babić, A. (2022). Članak.',
    'Test Journal, 12(2), 85–102.', 'Horvat, Z. Priručnik za rad, bez godine.', 'https://example.org/1','https://example.org/2'].map(text=>({text}));
  function check(m:typeof citations) {
    const refs=m.extractReferences(ps,'hr').entries;
    return [refs.length,refs[0].ps,refs.map(m.isIncompleteReference)];
  }
  expect(check(citations)).toEqual([3,[4,5],[false,false,true]]);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-year.ts',mutate}],m=>check(m)[0]);
  expect(await run(s=>s)).toBe(3);
  expect(await run(s=>once(s,'if(current?.year && !numbered','if(false && !numbered'))).toBe(4);
});
