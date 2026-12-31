// @vitest-environment node
import { expect, test } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { once, withMutants } from './helpers/source-mutant';
import * as elements from '../src/analysis/element-captions';
import * as records from '../src/citations/author-year';
import * as headings from '../src/analysis/manual-heading-candidates';

const rows = (...lines:string[]) => lines.map((text,i)=>({text,index:i+1}));
function citationChecks(m:typeof records) {
  const ps = rows('Popis citirane literature','Knjige','Zec, P. (2022). Knjiga.',
    'Stručni i znanstveni članci','De Vries, A. (2016). Članak.','Anić, I. (2020). Članak.');
  const refs = m.extractReferences(ps.map((p,i)=>({...p,headingLevel:i===3?2:0})),'hr').entries;
  const citations = m.extractCitations(rows('Tekst. De Vries (2016) piše.', '(van der Meer, 2021)', 'De Novo (2020).'));
  return [refs.length,m.referenceOrderBreaks(refs,ps),citations.map(c=>c.author)];
}
function headingChecks(m:typeof headings) {
  const ps=rows('1. Zašto istraživati?', 'Prilog 1. Anketni upitnik','1. Dob','2. Spol','Prilog 2. Analiza','1. Rezultati');
  return m.manualHeadingCandidates(ps,'hr').candidates.map(p=>p.index);
}
function elementChecks(m:typeof elements) {
  const ps=rows('Tablica P2.1. Rezultati\t42','Tablica P2.1. Rezultati','Izvori: A i B','Tabela 2 prikazuje rezultate.');
  const table=(code:string)=>new DOMParser().parseFromString('<w:sdtContent xmlns:w="urn:test"><w:instrText>'+code+'</w:instrText><w:tbl><w:tr><w:tc>[1]</w:tc><w:tc>Izvor</w:tc></w:tr></w:tbl></w:sdtContent>','text/xml').getElementsByTagName('w:tbl')[0] as unknown as Element;
  const caps=m.captionParagraphs(ps);
  return [caps.filter(p=>m.TABLE_CAPTION.test(p.text)).length,m.countSources(ps,caps),
    m.bibliographyTable(table(' BIBLIOGRAPHY ')),m.bibliographyTable(table('TOC'))];
}
test('čestice prezimena, odvojene skupine izvora i abecedni red',async()=>{
  const authors=['De Vries','van der Meer','De Novo'];
  expect(citationChecks(records)).toEqual([3,[6],authors]);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-year.ts',mutate}],citationChecks);
  expect(await run(s=>s)).toEqual([3,[6],authors]);
  expect(await run(s=>once(s,'if (!group && previous','if (previous'))).toEqual([3,[5,6],authors]);
  expect(await run(s=>once(s,'return particle ?','return false ?'))).toEqual([3,[6],['Vries','Meer','Novo']]);
});
test('upitnik prestaje na novom prilogu',async()=>{
  expect(headingChecks(headings)).toEqual([1,6]);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/manual-heading-candidates.ts'},{relative:'src/analysis/chapter-sequence.ts',mutate}],headingChecks);
  expect(await run(s=>s)).toEqual([1,6]);
  expect(await run(s=>once(s,'const skip = questionnaireRows(rows);','const skip = new Set<number>();'))).toEqual([1,3,4,6]);
});
test('natpis priloga, množina izvora i tablica bibliografije',async()=>{
  expect(elementChecks(elements)).toEqual([1,1,true,false]);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/element-captions.ts',mutate}],elementChecks);
  expect(await run(s=>s)).toEqual([1,1,true,false]);
  expect(await run(s=>once(s,'(?:izvori?|sources?)','(?:izvor|source)'))).toEqual([1,0,true,false]);
  expect(await run(s=>once(s,'BIBLIOGRAPHY\\b/i','TOC\\b/i'))).toEqual([1,1,false,true]);
});
