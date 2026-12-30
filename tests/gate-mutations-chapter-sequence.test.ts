// @vitest-environment node
import {expect, test} from 'vitest';
import * as chapters from '../src/analysis/chapter-sequence';
import {headingStructureRepairableItem} from '../src/ui/repair-items';
import {once,withMutants} from './helpers/source-mutant';
import {ensureHeadingNumbering} from '../src/repair/xml-patch';
import {headingStyleFixer} from '../src/repair/fixers';
import {buildDocxFile} from './helpers/docx-builder';
import {applyFixers} from '../src/repair/apply-fixers';
import {readZip} from '../src/repair/zip-codec';

const rows=(...texts:string[])=>texts.map((text,i)=>({text,index:i+1}));
const titles=['1. Uvod','2. Metoda','2.1. Uzorak','2.2. Rezultati','3. Zaključak'];
const body='Ovo je dovoljno dugačak odlomak da se može razlikovati od retka sadržaja ili stavke popisa.';
const ps=rows(...titles.flatMap(t=>[t,body]));
const cs=titles.map((text,i)=>({text,paragraphIndex:i*2+1,proposedLevel:1,selectedByDefault:true,
  confidence:'high' as const,score:9,evidence:[],numbered:true,numberPrefix:text.split(' ')[0],existingHeading:false}));
const ids=cs.map(c=>c.paragraphIndex);
test('novi Wordov niz mora reproducirati sve brojeve',async()=>{
  const obs=(m:typeof chapters)=>[titles,['1. Uvod','2. Metoda','2.2. Uzorak'],['1. Uvod','1.1. Tema','1.1. Tema B']]
    .map(t=>m.decimalSequence(t)?.maxLevel);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/chapter-sequence.ts',mutate}],obs);
  expect(obs(chapters)).toEqual([2,undefined,undefined]);
  expect(await run(s=>s)).toEqual(obs(chapters));
  expect(await run(s=>once(s,"path.join('.')!==m[1]","false"))).toEqual([2,2,2]);
  expect(chapters.decimalSequence(['1. Uvod','1.1.1. Preskok','2. Tema'])).toBeUndefined();
  expect(chapters.decimalSequence(['1. Uvod','1.1 Bez točke','2. Tema'])).toBeUndefined();
});
test('izostanak roditelja i dvosmislena sidra ne daju lažnu razinu',()=>{
  expect(chapters.chapterTargets(ps,cs,ids,3).selected.map(c=>c.proposedLevel)).toEqual([1,1,2,2,1]);
  expect(chapters.chapterTargets(ps,cs,[5,7],3).selected).toEqual([]);
  expect(chapters.chapterTargets([...ps,{index:11,text:'2. Metoda'}],cs,ids,3).numbering).toBeUndefined();
  expect(chapters.chapterTargets(ps,cs,ids,1).numbering).toBeUndefined();
  const native=ps.map(p=>[1,3,9].includes(p.index)?{...p,text:p.text.slice(3),decimalRoot:true}:p);
  expect(chapters.chapterTargets(native,cs,[5,7],3).selected).toEqual([]);
});
test('pitanja, plan poglavlja i bibliografski zapisi nisu naslovi rada',()=>{
  expect([...chapters.nonChapterRows(rows('1. Spol','2. Dob'),'questionnaire')]).toEqual([1,2]);
  expect([...chapters.nonChapterRows(rows('1. Spol','2. Dob'))]).toEqual([]);
  expect([...chapters.nonChapterRows(rows('Dispozicija rada',...titles,body,'4. Dodatak'))]).toEqual([2,3,4,5,6]);
  expect([...chapters.nonChapterRows(rows('Inicijalno korištena literatura','1. Autor (2020). Knjiga.'))]).toEqual([2]);
  expect([...chapters.nonChapterRows(rows('16 GB RAM,','1. Opis memorije'))]).toEqual([1]);
});
test('bez aktivne sheme ručni broj ostaje na mjestu, definicija prethodi instancama',()=>{
  const doc='<w:document><w:body><w:p><w:r><w:t>1. Uvod</w:t></w:r></w:p></w:body></w:document>';
  const parts={documentXml:doc,stylesXml:'<w:styles></w:styles>'};
  const targets=[{paragraphIndex:1,level:1,numbered:true,removeManualNumbering:true}];
  expect(headingStyleFixer(parts,targets).applied).toBe(false);
  expect(headingStyleFixer({...parts,numberingXml:'<broken/>'},targets,{numbering:{maxLevel:2}}).applied).toBe(false);
  const out=ensureHeadingNumbering('<w:numbering><w:num w:numId="2"/><w:numIdMacAtCleanup w:val="3"/></w:numbering>',{maxLevel:2});
  expect(out.xml.indexOf('<w:abstractNum ')).toBeLessThan(out.xml.indexOf('<w:num '));
  expect(out.xml.indexOf('<w:num w:numId="3"')).toBeLessThan(out.xml.indexOf('<w:numIdMacAtCleanup'));
});
test('od prijedloga do DOCX-a brojevi se prenose jednom, a ne i nakon promjene sidra',async()=>{
  const analysis={details:{headingStructure:{candidates:cs}},preview:{paragraphs:ps},issues:[{title:'Neki naslovi možda nisu označeni Word stilom',paragraphs:ids}]};
  const [item]=headingStructureRepairableItem(analysis,{statusKey:'generic'});
  expect(item.requiresConfirmation).toBe(true);
  expect(item.params.options).toMatchObject({numbering:{maxLevel:2}});
  const file=buildDocxFile({paragraphs:ps},'uzorak.docx');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const result=await applyFixers(bytes,[item]);
  expect(result.changelog).toHaveLength(1);
  const zip=await readZip(result.docxBytes);
  const doc=new TextDecoder().decode(zip.find(z=>z.name==='word/document.xml')!.data);
  expect(doc.match(/<w:numPr>/g)).toHaveLength(5);
  expect(doc).not.toContain('2.1. Uzorak');
  expect(doc).toContain('Uzorak');
  const again=await applyFixers(result.docxBytes,[item]);
  expect(again.docxBytes).toEqual(result.docxBytes);
});

test('postojeći Wordovi brojevi roditelja ostaju kad su potvrđene dvije skupine potpoglavlja',()=>{
  const texts=['Uvod','Metoda','2.1. Uzorak','Rezultati','3.1. Pregled','Zaključak'];
  const mixed=rows(...texts).map(p=>({...p,decimalRoot:!/^\d/.test(p.text)}));
  const candidates=[3,5].map(i=>({...cs[0],paragraphIndex:i,text:texts[i-1]}));
  const plan=chapters.chapterTargets(mixed,candidates,[3,5],3);
  expect(plan.selected.map(c=>c.proposedLevel)).toEqual([1,1,2,1,2,1]);
  expect(plan.numbering).toBeUndefined();
  mixed[4].text='5.1. Pregled';
  expect(chapters.chapterTargets(mixed,candidates,[3,5],3).selected).toEqual([]);
});

test('novi automatski uvod prekida vezu s prethodnim rukopisom',()=>{
  const ps=[{text:'2. Tekst',index:1,headingLevel:1},{text:'Uvod',index:2,decimalRoot:true},{text:'2.1. Metoda',index:3}];
  expect(chapters.chapterTargets(ps,[{...cs[1],text:'2.1. Metoda'}],[3],3).selected).toEqual([]);
});
test('pitanja s oznakama kraja retka i kategorije iz intervjua ne postaju naslovi',()=>{
  expect([...chapters.nonChapterRows(rows('1. Zašto? |','2. KATEGORIJA: ISKUSTVO |','2.1. Primjeri'))]).toEqual([1,2]);
});
test('podnaslov među izvorima traži nadređenu razinu i zasebne poveznice',()=>{
  const ps=[{text:'6. Literatura',index:1,headingLevel:1},{text:'6.1. Videa',index:2,runs:[{bold:true}]},
    {text:'https://example.org/a',index:3},{text:'https://example.org/b',index:4}];
  expect(chapters.chapterTargets(ps,[],[2],3).selected.map(c=>c.proposedLevel)).toEqual([2]);
  expect(chapters.chapterTargets(ps.slice(0,3),[],[2],3).selected).toEqual([]);
});
