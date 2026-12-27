import {expect, test} from 'vitest';
import {mentorOnInnerCover,coverSearchText,findFrontSectionIndex} from '../src/analysis/front-evidence';
import {manualTocCandidates} from '../src/analysis/field-integrity';
import {detectScoredSections} from '../src/analysis/scored-sections';

const rows=(lines:string[])=>lines.map((text,i)=>({text,index:i+1}));
const fpzg='fpzg-politologija-diplomski';
const cover=['Sveučilište u Zagrebu','Fakultet političkih znanosti','Diplomski studij politologije','Primjer naslova rada','Diplomski rad'];
const inner=[...cover,'Mentorica: prof. dr. sc. Ana Primjer','Student: Ivan Primjer'];

test('mentor na unutarnjoj naslovnici samo uz dvije podudarne naslovnice FPZG-a',()=>{
 const both=[...cover,'Zagreb, 2026.',...inner];
 expect(mentorOnInnerCover(rows(both),fpzg)).toBe(true);
 expect(mentorOnInnerCover(rows(both),'drugi-diplomski')).toBe(false);
 expect(mentorOnInnerCover(rows(inner),fpzg)).toBe(false);
 for(const boundary of ['Sadržaj','Uvod','Zahvala','Izjava o autorstvu'])
   expect(mentorOnInnerCover(rows([...cover,boundary,...inner]),fpzg)).toBe(false);
 for(const value of ['Mentor: [ime i prezime]','Mentor: _______','Zahvaljujem mentorici Ana Primjer','Mentor: prof. dr. sc.'])
   expect(mentorOnInnerCover(rows([...cover,...cover,value,'Student: Ivan Primjer']),fpzg)).toBe(false);
 expect(mentorOnInnerCover(rows([...cover,...inner.map(t=>t==='Primjer naslova rada'?'Drugi naslov rada':t)]),fpzg)).toBe(false);
});
test('genitiv mora biti u cijelom nazivu ustanove ili uz ispunjeno polje naslova',()=>{
 expect(coverSearchText(rows(['PRAVNI FAKULTET SVEUČILIŠTA U ZAGREBU']))).toContain('sveucilisteuzagrebu');
 expect(coverSearchText(rows(['Zgrada Pravnog fakulteta Sveučilišta u Zagrebu']))).not.toContain('sveucilisteuzagrebu');
 expect(coverSearchText(rows(['Naziv diplomskog rada:','Primjer opisa teme']))).toContain('diplomskirad');
 for(const next of ['','_________','Mentor: prof. Primjer','[naslov]'])
  expect(coverSearchText(rows(['Naziv diplomskog rada:',next]))).not.toContain('diplomskirad');
});
test('sažetak u popisu ne zamjenjuje tekst na kraju rada',()=>{
 const ps=rows(['Sažetak\t33','1. Uvod','Primjer','Sažetak']);
 expect(findFrontSectionIndex(ps,['sažetak'])).toBe(3);
 expect(findFrontSectionIndex(ps.slice(0,3),['sažetak'])).toBe(-1);
 expect(findFrontSectionIndex(rows(['Sažetak: tekst','Uvod']),['sažetak'])).toBe(0);
});
test('ručni sadržaj u jednom odlomku potvrđuju odgovarajući naslovi i brojevi stranica',()=>{
 const check=(text:string)=>{
   const ps=rows([text,'1.Uvod','2. Metode','3. Rezultati']).map(p=>({...p,headingLevel:p.index===1?null:1}));
   const manual=manualTocCandidates(ps,'measurement');
   return detectScoredSections(ps,'hr',[{key:'toc',label:'Sadržaj',terms:['sadržaj']}],[],manual.length>0).required[0].found;
 };
 expect(check('Sadržaj 1.Uvod 1 2. Metode 3 3. Rezultati 5')).toBe(true);
 expect(check('Sadržaj 1.Uvod 1 2. Drugo 3 3. Rezultati 5')).toBe(false);
});
