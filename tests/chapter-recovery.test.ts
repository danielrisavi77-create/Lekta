import {expect,test} from 'vitest';
import {hierarchyExclusions,recoverChapters} from '../src/analysis/chapter-recovery';
import {parseNumbering} from '../src/docx/parser';
import {auditHeadingRules} from '../src/audits/structure';
import {headingStructureRepairableItem} from '../src/ui/repair-items';

const h=(index:number,text:string,headingLevel?:number)=>({index,text,headingLevel,runs:[{bold:true,text}]});
test('dubinu dokazuju dva uzastopna podnaslova',()=>{
 const rows=[h(1,'4.2 Tema',1),h(2,'4.2.1 Prvi',3),h(3,'4.2.2 Drugi',3)];
 expect(recoverChapters(rows,[],[2],3).map(c=>[c.paragraphIndex,c.proposedLevel])).toEqual([[1,2]]);
 expect(recoverChapters(rows.slice(0,2),[],[2],3)).toEqual([]);
});
test('razine se popravljaju i kad nema novih kandidata, uz potvrdu',()=>{
 const rows=[h(1,'1. Uvod',2),h(2,'2. Rezultati',2),h(3,'3. Zaključak',2)];
 const [item]=headingStructureRepairableItem({preview:{paragraphs:rows},issues:[{title:'Naslovi preskaču razinu hijerarhije',paragraphs:[1]}]},{});
 expect(item.requiresConfirmation).toBe(true);
 expect(item.params.targets).toMatchObject(rows.map(r=>({level:1,anchorText:r.text,numbered:false})));
 expect(recoverChapters([...rows,h(4,'2. Opet',2)],[],[1],3)).toEqual([]);
});
test('početak zasebnog popisa mora odgovarati djeci',()=>{
 const root=(i:number,text:string,n:number)=>({...h(i,text),numbered:true,decimalRoot:true,decimalListId:String(i),decimalStart:n});
 const rows=[root(1,'Uvod',1),h(2,'Uvodni tekst koji jasno odvaja početak rada od drugog poglavlja.'),root(3,'Metode',2),h(4,'2.1. Prvo'),h(5,'2.2. Drugo')];
 expect(recoverChapters(rows,[4,5],[],3).map(c=>c.proposedLevel)).toEqual([1,1,2,2]);
 expect(recoverChapters(rows.filter(r=>r.index!==2),[4,5],[],3)).toEqual([]);
 rows[2]=root(3,'Metode',4);
 expect(recoverChapters(rows,[4,5],[],3)).toEqual([]);
});
test('Wordov startOverride odnosi se samo na svoju razinu',()=>{
 const map=parseNumbering('<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:num w:numId="9"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride><w:lvlOverride w:ilvl="1"><w:startOverride w:val="7"/></w:lvlOverride></w:num></w:numbering>');
 expect(map?.rootStart('9')).toBe(4);
 expect(map?.rootStart('1')).toBeUndefined();
});
test('stil se može vratiti bez uklanjanja znakova iz rukopisa',()=>{
 const rows=[h(1,'2. **Tema**'),h(2,'2.1. Prvo'),h(3,'2.2. Drugo')];
 expect(recoverChapters(rows,[2,3],[],2).map(c=>c.text)).toEqual(rows.map(r=>r.text));
 expect(recoverChapters(rows,[2,3],[],1)).toEqual([]);
});
test('natpisi i sadržaj ne određuju razine poglavlja',()=>{
 expect([...hierarchyExclusions([h(1,'SADRŽAJ',5),h(2,'Slika 1. Prikaz',4),h(3,'1. Naslov',3)])]).toEqual([1,2]);
});
test('prazan odlomak i popis oznaka ne zahtijevaju broj, običan naslov ga zahtijeva',()=>{
 const checks=auditHeadingRules(['','POPIS OZNAKA I KRATICA','Metode'].map((s,i)=>({...h(i+1,s,1),pProps:{}})),{numberRequired:true});
 expect(checks[1].status).toBe('warn');
 expect(checks[1].detail).toContain('1 naslov nema');
});
test('neusklađena dubina broja ispravlja se stilom samo uz potvrdu niza',()=>{
 const rows=[h(1,'2. Metode',1),h(2,'2.1 Uzorak',1),h(3,'2.2 Analiza',2)];
 expect(recoverChapters(rows,[],[],3,[2])).toMatchObject([{paragraphIndex:2,proposedLevel:2}]);
 expect(recoverChapters(rows,[],[],1,[2])).toEqual([]);
});
