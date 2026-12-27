// @vitest-environment node
import {expect, test} from 'vitest';
import * as xml from '../src/repair/xml-patch';
import * as audit from '../src/audits/structure';
import {once, withMutants} from './helpers/source-mutant';

const styles = '<w:styles><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>';
const heading = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>2. Metode</w:t></w:r></w:p>';
const intro = '<w:p><w:r><w:t>1. UVOD</w:t></w:r></w:p>';
const body = (p:string)=>'<w:document><w:body>'+intro+p+'</w:body></w:document>';
const sizes = (m:typeof xml)=>{
  const change = (s:string)=>m.syncHeadingSizes(s,styles,new Map([[1,24]])).xml;
  const fixed = change(body(heading));
  const protectedRows = [
    heading.replace('Heading1','Normal'), heading.replace('2. ',''),
    heading.replace('<w:rPr>','<w:rPr><w:rStyle w:val="Code"/>'),
    heading.replace('<w:r>','<w:r><w:fldChar w:fldCharType="begin"/>'),
  ];
  return [fixed,change(fixed),protectedRows.every(p=>change(body(p))===body(p))];
};

test('izravna veličina samo za numerirani naslov bez polja i posebnog stila znaka',async()=>{
  const fixed=body(heading.replace('28','24'));
  const expected=[fixed,fixed,true];
  expect(sizes(xml)).toEqual(expected);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/repair/xml-patch.ts',mutate}],sizes);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'vertAlign|vanish|rStyle|sym','vertAlign|vanish|sym'))).not.toEqual(expected);
});

const contents=(m:typeof audit)=>m.tocEntryParagraphs(
  ['','SADRŽAJ','Uvod  1','Sadržaj istraživanja  2','Literatura'].map(text=>({text,styleName:'TOC 1'}))
).map((p:{text:string})=>p.text);
test('naslov i prazni redak nisu stavke sadržaja, stavka bez broja ostaje',async()=>{
  const expected=['Uvod  1','Sadržaj istraživanja  2','Literatura'];
  expect(contents(audit)).toEqual(expected);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/audits/structure.ts',mutate}],contents);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'i===0 && /^(?:sadržaj','false && /^(?:sadržaj'))).not.toEqual(expected);
});
