// @vitest-environment node
import { expect, test } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import * as context from '../src/citations/reference-context';

function observations(mod:typeof context) {
  const author='Institute';
  const year='2021';
  const citation={author:'IABC',year,raw:'(IABC, 2021)',p:1,kind:'parenthetical'};
  const ref={author,year,text:'Institute for Arts Biology Chemistry (2021). IABC report.'};
  const resolve=(text:string)=>mod.contextualCitations([{text:citation.raw}],[{...ref,text}],[citation])[0].author;
  return [resolve(ref.text),resolve(ref.text.replace('IABC','IABCD')),
    mod.isGazetteStatute('Zakon o moru. NN 11/23.'),mod.isGazetteStatute('Zakon o moru. NN 11/')];
}
test('rejects unsupported acronyms and truncated gazette numbers',async()=>{
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/reference-context.ts',mutate}],observations);
  const expected=['Institute','IABC',true,false];
  expect(observations(context)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'r.text.split(/[^\\p{L}]+/u).includes(c.author)','true'))).toEqual(['Institute','Institute',true,false]);
  expect(await run(s=>once(s,'Zakon o ','Propis o '))).toEqual(['Institute','IABC',false,false]);
});
