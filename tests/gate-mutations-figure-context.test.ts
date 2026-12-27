// @vitest-environment node
import { DOMParser } from '@xmldom/xmldom';
import { expect,test } from 'vitest';
import * as context from '../src/analysis/figure-context';
import { once,withMutants } from './helpers/source-mutant';

const doc=(content:string)=>new DOMParser().parseFromString('<w:body xmlns:w="urn:test" xmlns:v="urn:v" xmlns:o="urn:o">'+content+'</w:body>','text/xml') as unknown as Document;
const pict=(shapes:string)=>doc('<w:pict>'+shapes+'</w:pict>').getElementsByTagName('w:pict')[0];

test('samo izričita VML razdjelnica bez sadržaja',async()=>{
  const hr='<v:rect o:hr="t"/>';
  const cases=[hr,'<v:rect/>','<v:rect o:hr="f"/>','<v:rect o:hr="t"><v:imagedata/></v:rect>',hr+'<v:shape/>'];
  const obs=(m:typeof context)=>cases.map(s=>m.horizontalRule(pict(s)));
  expect(obs(context)).toEqual([true,false,false,false,false]);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/figure-context.ts',mutate}],obs);
  expect(await run(s=>s)).toEqual(obs(context));
  expect(await run(s=>once(s,'shapes.length!==1','shapes.length===0'))).not.toEqual(obs(context));
});

test('SEQ uz sliku i dodatne vrste natpisa zahtijevaju odgovarajući stil i oznaku',()=>{
  const probe=(caption:string,style='Caption')=>{
    const d=doc('<w:p><w:r><w:drawing/></w:r></w:p><w:p><w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>'+caption+'</w:p>');
    const image=d.getElementsByTagName('w:drawing')[0];
    return context.extraFigureTitles([image,image]);
  };
  const seq='<w:r><w:t>Slika </w:t></w:r><w:fldSimple w:instr="SEQ Slika \\* ARABIC"/><w:r><w:t>. Primjer</w:t></w:r>';
  expect(probe(seq)).toEqual({total:1,deferred:1});
  expect(probe(seq.replaceAll('Slika','Tablica')).total).toBe(0);
  expect(probe(seq.replace('SEQ Slika','SEQ Grafikon')).total).toBe(0);
  const title='<w:r><w:t>Dijagram 3. Primjer</w:t></w:r>';
  expect(probe(title).total).toBe(1);
  expect(probe(title,'Normal').total).toBe(0);
  expect(probe(title.replace('Primjer','prikazuje')).total).toBe(0);
  expect(probe(title.replace('Dijagram','Isječak koda')).total).toBe(1);
});

test('zajednički popis mora imati obje vrste natpisa i brojeve stranica',()=>{
  const rows=['Popis tablica i grafikona','Tablica 1. Broj 12','Grafikon 2. Prikaz 13'].map(text=>({text}));
  expect(context.combinedIllustrationList(rows)).toBe(true);
  expect(context.combinedIllustrationList(rows.slice(0,2))).toBe(false);
  expect(context.combinedIllustrationList(rows.slice(1))).toBe(false);
  expect(context.combinedIllustrationList([...rows.slice(0,2),{text:'Slika 2. Prikaz 13'}])).toBe(false);
  expect(context.combinedIllustrationList([...rows.slice(0,2),{text:'Grafikon 2. Prikaz'}])).toBe(false);
});

test('sken odluke mora imati naslov priloga, upravne oznake i format stranice',()=>{
  const xml='<w:drawing xmlns:a="urn:a" xmlns:wp="urn:wp"><wp:extent cx="5219700" cy="7954010"/><a:blip/></w:drawing>';
  const title='Prilog 1. Odluka Etičkog povjerenstva Sveučilišta';
  const ref='KLASA: 123-04/22-01, URBROJ: 123-456-01-02';
  const run=(a:string,b:string,body=xml)=>context.scannedDecision(doc(body).getElementsByTagName('w:drawing')[0],2,[a,'',b].map(text=>({text})));
  expect(run(title,ref)).toBe(true);
  expect(run('Slika 1. Odluka',ref)).toBe(false);
  expect(run(title,'Izvor: autor')).toBe(false);
  expect(run(title,ref,xml.replace('5219700','50000'))).toBe(false);
});
