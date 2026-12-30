// @vitest-environment node
import {test, expect} from 'vitest';
import {DOMParser} from '@xmldom/xmldom';
import {once, withMutants} from './helpers/source-mutant';
import * as evidence from '../src/analysis/section-evidence';
import {detectScoredSections} from '../src/analysis/scored-sections';
import {confirmedPageScheme} from '../src/analysis/page-scheme';
import {nonTabularExample} from '../src/analysis/element-sources';
import {IMAGE_CAPTION,TABLE_CAPTION} from '../src/analysis/element-captions';

const efzg={profileId:'efzg-seminarski',tables:true,drawings:false,charts:false};
const lines=(...rows:string[])=>rows.map((text,i)=>({text,index:i+1}));
function observations(mod:typeof evidence) {
 const check=mod.sectionEvidence(lines('Uvod','2. Metoda','Opis metode. '.repeat(10),'Zaključak'),efzg);
 return [check('Obrada teme'),check('Popis slika'),check('Popis tablica'),
   mod.sectionEvidence(lines('Prilog 1. Upitnik'),efzg)('Prilozi'),
   mod.sectionEvidence(lines('Vidi prilog 3.'),efzg)('Prilozi')];
}
test('evidence needs a chapter and distinguishes missing from conditional lists', async()=>{
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/section-evidence.ts',mutate}],observations);
 const result=['present','manual',undefined,'present',undefined];
 expect(observations(evidence)).toEqual(result);
 expect(await run(s=>s)).toEqual(result);
 expect(await run(s=>once(s,'!image && !chart','image && !chart'))).toEqual(['present',undefined,undefined,'present',undefined]);
 expect(evidence.sectionEvidence(lines('Uvod','2. Metoda','Zaključak'),efzg)('Razrada teme')).toBeUndefined();
 expect(evidence.sectionEvidence([],{...efzg,profileId:'other'})('Prilozi')).toBeUndefined();
 expect(evidence.sectionEvidence([],{...efzg,drawings:true})('Popis slika')).toBeUndefined();
});
test('a table of contents entry is not itself an appendix',()=>{
 const required=[{key:'prilozi',label:'Prilozi',terms:['prilozi']}];
 const check=(ps:ReturnType<typeof lines>)=>detectScoredSections(ps,'hr',required,[],false,efzg).required[0];
 expect(check(lines('U prilogu 1 je upitnik.'))).toMatchObject({measurable:true,found:false});
 expect(check([{...lines('Prilog 1. Upitnik')[0],styleId:'TOC1'}] as ReturnType<typeof lines>).found).toBe(false);
 expect(check(lines('Prilog 1. Upitnik')).found).toBe(true);
});
test('separate lists must cover each represented category',()=>{
 const inv={...efzg,profileId:'libertas-diplomski',drawings:true};
 const check=(...p:string[])=>evidence.sectionEvidence(lines(...p),inv)('Popis tablica, slika i grafikona');
 expect(check('Popis slika')).toBeUndefined();
 expect(check('POPIS TABLICA','POPIS SLIKA')).toBe('present');
 expect(evidence.sectionEvidence(lines('Sažetak'),inv)('Sažetak/Summary')).toBeUndefined();
 expect(evidence.sectionEvidence(lines('Sažetak','Summary'),inv)('Sažetak/Summary')).toBe('present');
});
test('decimal restart in an appendix cannot validate the introduction',()=>{
 const front={paragraphIndex:9,hasAnyPageField:true,pageNumbering:{format:'lowerRoman'}};
 const main={paragraphIndex:40,hasAnyPageField:true,pageNumbering:{format:'decimal',start:1}};
 expect(confirmedPageScheme([front,main],10)).toBe(true);
 expect(confirmedPageScheme([front,main],12)).toBe(false);
 expect(confirmedPageScheme([front,{...main,hasAnyPageField:false}],10)).toBe(false);
 expect(confirmedPageScheme([front,{...main,pageNumbering:{format:'decimal',start:5}},{...main,paragraphIndex:70}],10)).toBe(false);
});
test('caption variants still reject prose',()=>{
 expect(IMAGE_CAPTION.test('Sl. 2.1 Pogled')).toBe(true);
 expect(TABLE_CAPTION.test('Tab. 2.3 Rezultati')).toBe(true);
 expect(TABLE_CAPTION.test('Tablica P-1 Oznake')).toBe(true);
 expect(TABLE_CAPTION.test('Tab. 2.3 prikazuje rezultate')).toBe(false);
 expect(IMAGE_CAPTION.test('Sl. 2. prikazuje rezultate')).toBe(false);
});
test('framed journal example and line-numbered code are not ordinary tables',()=>{
 const p=(s:string)=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
 const table=(rows:string[][],label='')=>new DOMParser().parseFromString('<w:body xmlns:w="urn:test">'+p(label)+'<w:tbl>'+rows.map(r=>'<w:tr>'+r.map(c=>'<w:tc>'+c.split('|').map(p).join('')+'</w:tc>').join('')+'</w:tr>').join('')+'</w:tbl></w:body>','text/xml').getElementsByTagName('w:tbl')[0] as unknown as Element;
 const code=[['Linija','Kod'],['1:','foo'],['2:','bar']];
 expect(nonTabularExample(table(code))).toBe(true);
 expect(nonTabularExample(table(code,'Tablica 1. Primjer'))).toBe(false);
 expect(nonTabularExample(table([['(1) Knjiženje|Konto 100|Konto 200']]))).toBe(true);
 expect(nonTabularExample(table([['Iznos']]))).toBe(false);
});

test('two repeated unstyled chapter labels need prose between body boundaries',()=>{
 const contents=lines('Metode\t3','Rezultati\t5');
 const body=lines('Uvod','Metode','Tekst poglavlja. '.repeat(6),'Rezultati','Zaključak');
 expect(evidence.sectionEvidence(body,efzg,contents)('Obrada teme')).toBe('present');
 expect(evidence.sectionEvidence(body,efzg,contents.slice(0,1))('Obrada teme')).toBeUndefined();
 expect(evidence.sectionEvidence(body.slice(1),efzg,contents)('Obrada teme')).toBeUndefined();
});
test('chart saved as picture needs a corresponding illustration-list entry',()=>{
 const inv={...efzg,profileId:'libertas-zavrsni',tables:false,drawings:true,drawingCount:1};
 const ps=[{text:'Grafikon 1. Prodaja'},{text:'',imgRefs:[{}]},{text:'Popis ilustracija'}];
 const check=(entry:string)=>evidence.sectionEvidence(ps,inv,[],[...ps,{text:entry}])('Popis tablica, slika i grafikona');
 expect(check('Grafikon 1. Prodaja\t22')).toBe('present');
 expect(check('Grafikon 1. Prodaja voća\t22')).toBeUndefined();
 expect(check('Grafikon 2. Prodaja')).toBeUndefined();
});
test('a lowercase preposition cannot identify an appendix',()=>{
 expect(evidence.sectionEvidence(lines('Prilog u tekstu'),efzg)('Prilozi')).toBe('manual');
 expect(evidence.sectionEvidence(lines('Vidi prilog B.'),efzg)('Prilozi')).toBeUndefined();
 expect(evidence.sectionEvidence(lines('Prilog B. Obrazac'),efzg)('Prilozi')).toBe('present');
});

import * as variants from '../src/analysis/basic-section-variants';
import * as headings from '../src/analysis/heading-structure';
const prose = 'U ovom se poglavlju razmatraju ograničenja podataka i smjernice za buduća istraživanja.';
const entry = 'Novak, I. (2022). Metode istraživanja.';
test('priznaj puni naslov i stvarne zapise, isključi sadržaj, usputni navod i prazne naslove', async()=>{
  const detect = (...texts:string[]) => detectScoredSections(lines(...texts),'hr',[]).basic.found;
  expect(detect('8. POPIS CITIRANE LITERATURE').refs).toBe(true);
  expect(detect('Literatura i izvori',entry,'Kovač, M. (2018). Analiza.').refs).toBe(true);
  expect(detect('Popis izvora',entry,'Prilog 1').refs).toBe(false);
  expect(detect('Literatura i film',entry,entry).refs).toBe(false);
  expect(detect('8. Zaključak i preporuke',prose).conclusion).toBe(true);
  expect(detect('Zaključak: H1 odbačena',prose).conclusion).toBe(false);
  expect(detect('Zaključne napomene ........ 18',prose).conclusion).toBe(false);
  expect(detect('Zaključna razmatranja','Literatura').conclusion).toBe(false);
  const observe=(m:typeof variants)=>m.sourceList(lines('Popis izvora',entry),0);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/basic-section-variants.ts',mutate}],observe);
  expect(observe(variants)).toBe(false);
  expect(await run(s=>s)).toBe(false);
  expect(await run(s=>once(s,'++count === 2','++count === 1'))).toBe(true);
});
test('zaključne napomene moraju imati tekst i granicu prije literature', async()=>{
  const title='Zaključne napomene';
  const inspect=(m:typeof headings)=>['Literatura','Druga tema'].map(end=>{
    const ps=lines(title,prose,end);
    return m.detectHeadingStructure([{...ps[0],runs:[{text:title,bold:true}]},...ps.slice(1)]).candidates[0]?.selectedByDefault;
  });
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/heading-structure.ts',mutate}],inspect);
  expect(inspect(headings)).toEqual([true,false]);
  expect(await run(s=>s)).toEqual([true,false]);
  expect(await run(s=>once(s,'end < 1 || tail.slice','end === 0 || tail.slice'))).toEqual([true,true]);
});
