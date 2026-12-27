// @vitest-environment node
import {expect,test} from 'vitest';
import {installXmlDomParser} from '../docx/xml-dom-install';
import {parseXml} from '../docx/parser';
import {logicalTables} from '../analysis/element-sources';
import {tableLayoutFixer} from './table-layout';
import type {DocxXmlParts} from './fixers';
installXmlDomParser();
const p=(s:string)=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
const doc=(s:string)=>'<w:document xmlns:w="urn:test"><w:body>'+s+'<w:sectPr/></w:body></w:document>';
const title=p('Tablica 1. Rezultati');
const grid=(start:number,width=2000)=>'<w:tbl><w:tblGrid><w:gridCol w:w="'+width+'"/><w:gridCol w:w="2000"/></w:tblGrid>'+
 [start,start+1].map(n=>'<w:tr><w:tc>'+p('Stavka br. '+n)+'</w:tc><w:tc>'+p('Rezultat')+'</w:tc></w:tr>').join('')+'</w:tbl>';
test('isti stupci i oznake u neprekinutom nizu bez drugog naslova',()=>{
 const count=(second:string,between=p(''))=>logicalTables(Array.from(parseXml(doc(title+grid(1)+between+second)).getElementsByTagName('w:tbl'))).length;
 expect(count(grid(3,2002))).toBe(1);
 expect(count(grid(4))).toBe(2);
 expect(count(grid(3,2050))).toBe(2);
 expect(count(grid(3),title)).toBe(2);
 expect(count(grid(3),'<w:p><w:pPr><w:sectPr/></w:pPr></w:p>')).toBe(2);
 expect(count(grid(3).replace('Stavka','Redak'))).toBe(2);
});
test('poveži samo postojeći naslov, bez promjene polja, teksta i tablice',()=>{
 const parts={documentXml:doc(title+grid(1))} as DocxXmlParts;
 const fix=tableLayoutFixer(parts,[0]);
 expect(fix.applied).toBe(true);
 expect(fix.parts.documentXml.replace('<w:pPr><w:keepNext/><w:keepLines/></w:pPr>','')).toBe(parts.documentXml);
 expect(tableLayoutFixer(fix.parts,[0]).applied).toBe(false);
 expect(tableLayoutFixer(parts,[1]).applied).toBe(false);
 for(const s of [p('Tablica 1. prikazuje rezultate'),title+p(''),title.replace('<w:r>','<w:pPr><w:keepNext w:val="0"/></w:pPr><w:r>')]){
   expect(tableLayoutFixer({documentXml:doc(s+grid(1))} as DocxXmlParts,[0]).applied).toBe(false);
 }
});
