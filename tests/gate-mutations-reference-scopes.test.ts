// @vitest-environment node
import {expect, test} from 'vitest';
import * as context from '../src/citations/reference-context';
import * as years from '../src/citations/author-year';
import {once,withMutants} from './helpers/source-mutant';

const linked=(m:typeof context)=>{
  function count(author:string,year:string,source:string,body:string) {
    return m.contextualCitations([{text:body}],[{author,year,text:source}],[]).length;
  }
  const law='Zakon o moru, Narodne novine, 20/2024.';
  const plan='Dugoročni plan razvoja Obalnih luka Republike Hrvatske 2024. – 2030., Narodne novine, 15/24.';
  const constitution='Ustav Republike Primjer, ustavni zakon br. 4/1993 Sb.';
  const pair='Horvat, Ana i Marić Ban, Iva (2019) More.';
  const foreign='Verdi, L. (2022). O moru.';
  return [
    count('Zakon o moru','2024',law,'Zakona o moru (NN 20/2024)'),
    count('Zakon o moru','2024',law,'Zakona o moru (NN 21/2024)'),
    count('Zakon o moru','2024',law,'Zakona o lukama (NN 20/2024)'),
    count('Dugoročni plan razvoja Obalnih luka Republike Hrvatske','2024',plan,'Dugoročnog plana razvoja Obalnih luka 2024. do 2030. godine (NN 15/24)'),
    count('Dugoročni plan razvoja Obalnih luka Republike Hrvatske','2024',plan,'Dugoročnog plana razvoja Obalnih luka 2024. do 2031. godine (NN 15/24)'),
    count('Ustav Republike Primjer','1993',constitution,constitution),
    count('Ustav Republike Primjer','1993',constitution,constitution.replace('4/','5/')),
    count('Horvat','2019',pair,'Horvat i Marić Ban (2019)'),
    count('Horvat','2019',pair,'Horvat i Marić Car (2019)'),
    count('Verdi','2022',foreign,'Primjer Luke Verdija (2022)'),
    count('Verdi','2022',foreign,'Primjer Ivana Verdija (2022)'),
  ];
};

test('poveži puni identifikator ili potvrđena prezimena, odbij djelomično podudaranje',async()=>{
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/reference-context.ts',mutate}],linked);
  const expected=[1,0,0,1,0,1,0,1,0,1,0];
  expect(linked(context)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  for(const key of ['r.author===name && r.text===name+', 'r.text===title+', 'r.text.startsWith(m[0])','hits.length===1) add(hits[0],pair','root.length>=4']){
    expect(await run(s=>once(s,key,key==='root.length>=4'?'false':'false && '+key))).not.toEqual(expected);
  }
});

const entries=(m:typeof years)=>{
 const parse=(...texts:string[])=>m.extractReferences(['Literatura',...texts].map(text=>({text})),'hr').entries;
 const note='[Bibliografski podaci provjereni. Provjeri prije predaje.]';
 const item='Perić, A. (2023) Knjiga o moru.';
 const act='Zakon o moru. Narodne novine 40/24.';
 const web='.NET documentation: https://example.org/a, zadnji pristup: 02.09.2024';
 const row=(mark:string)=>m.extractReferences(['Popis literature','Abecedni popis prema prezimenu prvog autora',mark].map((text,col)=>({text,cell:{tableId:0,row:1,col}})),'hr').entries.length;
 return [
   parse(note,item).length, parse(note).length, parse('[1] '+item,item).length,
   parse(act,'1','2')[0].text, parse(act,'1','Tekst')[0].text,
   row('✓'),row('nije potvrđeno'),
   m.isIncompleteReference(parse(web)[0]), m.isIncompleteReference(parse(web.split(', zadnji')[0])[0]),
 ];
};
test('očuvaj zapise iza napomene, odvoji završne brojke i kontrolne retke',async()=>{
  const expected=[1,1,2,'Zakon o moru. Narodne novine 40/24.','Zakon o moru. Narodne novine 40/24. 1 Tekst',0,1,false,true];
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-year.ts',mutate}],entries);
  expect(entries(years)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  for(const key of ['if(platform)', 'if(cell?.col===0','if(current && /Narodne novine','if(!entries.length && (/^']) {
    expect(await run(s=>once(s,key,key.replace('if(','if(false && ')))).not.toEqual(expected);
  }
});
