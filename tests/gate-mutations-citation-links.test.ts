// @vitest-environment node
import { expect, test } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import * as authorYear from '../src/citations/author-year';
import * as legal from '../src/citations/legal-citation';
import * as context from '../src/citations/reference-context';

function parsed(m:typeof authorYear) {
  const p=[{text:'(Radić, Marić i Ivić, 2023, str. 1922–1923; Kralj, 2019)'}];
  return m.extractCitations(p).map(c=>c.author+' '+c.year);
}
test('tri autora, raspon stranica i drugi izvor u istoj zagradi', async()=>{
  const expected=['Radić 2023','Kralj 2019'];
  expect(parsed(authorYear)).toEqual(expected);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-year.ts',mutate}],parsed);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'return list.split(\',\')[0].trim();','return list;'))).not.toEqual(expected);
  expect(await run(s=>once(s,'pageNumberInRange(part.slice(0,y.index))','false'))).toHaveLength(3);
});

function via(m:typeof context) {
  const text='(Barić u Matić, 2019: 31)';
  const r={author:'Matić',year:'2019',text:'Matić, P. (2019). Knjiga.'};
  const get=(refs:typeof r[])=>m.contextualCitations([{text}],refs,authorYear.extractCitations([{text}]))[0].author;
  return [get([r]),get([r,r]),get([{...r,year:'2018'}])];
}
test('posredni navod zahtijeva jednoznačnu godinu i zapis',async()=>{
  const expected=['Matić','Barić u Matić','Barić u Matić'];
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/reference-context.ts',mutate}],via);
  expect(via(context)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'matches.length===1) return matches[0].author','matches.length>0) return matches[0].author'))).not.toEqual(expected);
});

function chain(m:typeof legal) {
  const notes=['Matić, I., Ugovori, Narodne novine, Zagreb, 2018., str. 14.',
    'Vidi opširnije u: Matić, I., op. cit. u bilj. 1, str. 15.', 'Ibid., str. 16.'];
  const e=m.buildLegalCitationEngine(notes.map((text,i)=>({text,id:i+1})),[],[]);
  return [e.notes[0].type,e.notes[2].anchorId,...e.problems.map(p=>p.kind)];
}
test('nakladnik knjige nije zakon, a Ibid. nasljeđuje izvor',async()=>{
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/legal-citation.ts',mutate}],chain);
  const expected=['book',1];
  expect(chain(legal)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'if(publishedByGazette(t))','if(false)'))).not.toEqual(expected);
  expect(legal.classifyLegalSource('Zakon o moru, Narodne novine, br. 12/24.')).toBe('law');
  expect(legal.legalOpCitData('Usp. du Plessis, I., op. cit. u bilj. 2.')?.author).toBe('Du');
});

test('broj bilješke predlaže se samo uz neovisnu potvrdu stranice',()=>{
  const notes=['Matić, I., Knjiga, Zagreb, 2018., str. 4.', 'Kralj, B., Zapis, Split, 2016., str. 8.',
    'Matić, I., op. cit. u bilj. 2, str. 6.', 'Matić, I., op. cit. u bilj. 1, str. 6.'];
  const mismatch=(texts:string[])=>legal.buildLegalCitationEngine(texts.map((text,i)=>({text,id:i+1})),[],[]).problems.find(p=>p.kind==='opcitAuthor');
  expect(mismatch(notes)).toMatchObject({note:3,suggestion:{target:1,corroboratedBy:4}});
  expect(mismatch(notes.slice(0,3))).not.toHaveProperty('suggestion');
  expect(mismatch([...notes.slice(0,3),notes[3].replace('6.', '7.')])).not.toHaveProperty('suggestion');
});

test('potvrđeni padež ima isti izvor i istu godinu',()=>{
  const text='Novakovim (2021) prikazom.';
  const original=authorYear.extractCitations([{text}]);
  expect(original[0].author).toBe('Novakovim');
  const get=(year:string)=>context.contextualCitations([{text}],[{author:'Novak',year,text:'Novak, I. ('+year+'). Knjiga.'}],original)[0];
  expect(get('2021').author).toBe('Novak');
  expect(get('2022').author).toBe('Novakovim');
});

test('izdavač na kraju zapisa nije podnaslov literature',()=>{
  const raw='Marić, I. i Barić, K. (2000). Zbirka. Zagreb: Izvori.';
  const refs=authorYear.extractReferences([{text:'Literatura'}, {text:'Tekstni izvori'}, {text:raw}],{});
  expect(refs.entries.map(e=>e.text)).toContain(raw);
});
