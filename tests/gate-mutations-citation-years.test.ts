// @vitest-environment node
import {expect, test} from 'vitest';
import * as context from '../src/citations/citation-punctuation';
import {once,withMutants} from './helpers/source-mutant';

test('razlikuje niz godina od pogrešnog razdjelnika',async()=>{
 const obs=(m:typeof context)=>['(Horvat, 2014; 2017)','(2024; 2025; 2026)','(Horvat; 2024)','(Horvat, 2024; 22)','(2024; 2025) i (Horvat, 2022; 57)','(Horvat, 2024: 22)'].map(m.oddCitationSeparator);
 const expected=[false,false,true,true,true,false];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/citation-punctuation.ts',mutate}],obs);
 expect(obs(context)).toEqual(expected);
 expect(await run(s=>s)).toEqual(expected);
 expect(await run(s=>once(s,String.raw`(?!(?:18|19|20)\d{2}\))`,''))).not.toEqual(expected);
});
