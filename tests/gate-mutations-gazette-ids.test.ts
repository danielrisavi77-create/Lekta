// @vitest-environment node
import {expect, test} from 'vitest';
import * as context from '../src/citations/reference-context';
import * as years from '../src/citations/author-year';
import {once,withMutants} from './helpers/source-mutant';

const law='Uredba o prometu, Narodne novine 14/21.';
const treaty='Konvencija o prometu. Narodne novine – Međunarodni ugovori, br. 14/21, 22/22.';
const ids=(m:typeof context)=>[law,treaty,'Članak o prometu, NN 14/21.','Uredba o prometu, NN 14/','Uredba o prometu, NN 14/21, 9.','Uredba o prometu, NN 0/21.'].map(m.isGazetteStatute);
const ref={author:'Direktiva (EU)',year:'2024',text:'Direktiva (EU) 2024/105 Europskog parlamenta'};
const directives=(m:typeof context)=>['Direktivu (EU) 2024/105.', 'Direktiva (EU) 2024/1051.', 'Direktiva (EU) 2024/105/2.', 'Direktiva (EU) 2024/10.'].map(text=>m.contextualCitations([{text}],[ref],[]).length);
const sections=(m:typeof years)=>['Pravni izvori Europske unije','Običan redak'].map(text=>m.referenceOrderBreaks([{p:1,author:'Zed'},{p:3,author:'Ana'}],[{text:'Zed'},{text},{text:'Ana'}]));
test('prepoznaj objave propisa samo uz potpun broj, poveži isključivo jednak EU identifikator',async()=>{
 const obs=(m:typeof context)=>[ids(m),directives(m)];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/reference-context.ts',mutate}],obs);
 const expected=[[true,true,false,false,false,false],[1,0,0,0]];
 expect(obs(context)).toEqual(expected);
 expect(context.contextualCitations([{text:'Direktiva (EU) 2024/105.'}],[ref,ref],[])).toEqual([]);
 expect(await run(s=>s)).toEqual(expected);
 expect(await run(s=>once(s,'Uredba o ','Uputa o '))).not.toEqual(expected);
 expect(await run(s=>once(s,"r.text.startsWith(directive+' ')",'true'))).not.toEqual(expected);
});
test('abeceda se ponovno pokreće kod podnaslova pravnih izvora EU',async()=>{
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-year.ts',mutate}],sections);
 expect(sections(years)).toEqual([[],[3]]);
 expect(await run(s=>s)).toEqual([[],[3]]);
 expect(await run(s=>once(s,"'pravniizvorieuropskeunije'","'xyz'"))).toEqual([[3],[3]]);
});
