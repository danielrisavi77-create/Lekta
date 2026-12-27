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
test('sidra izvještaja o izvozu ne uzrokuju skok u poglavljima',()=>{
 const rows=[h(1,'P1:::Primjer'),h(2,'P2:::Tema'),h(3,'P3:::Tekst'),h(4,'[35 lines total]'),
   h(5,'P1 (anchor: Primjer…)',5),h(6,'P2 (anchor: Tema…)',5),h(7,'P3 (anchor: Tekst…)',5),h(8,'Poglavlje',5)];
 expect([...hierarchyExclusions(rows)]).toEqual([5,6,7]);
 for(const index of [1,4,5]) expect(hierarchyExclusions(rows.filter(p=>p.index!==index)).size).toBe(0);
 expect(hierarchyExclusions(rows.map(p=>({...p,numbered:true}))).size).toBe(0);
});
test('nastavci izvatka zahtijevaju izvorne raspone i podudarne oznake',()=>{
 const rows=[h(1,'UVOD (paras 1-3)'),h(2,'TEMA (paras 4-6)'),h(3,'ANALIZA (paras 7-9)'),
   h(4,'UVOD (rest)',5),h(5,'TEMA (rest)',5),h(6,'ANALIZA (rest)',5)];
 expect([...hierarchyExclusions(rows)]).toEqual([4,5,6]);
 expect(hierarchyExclusions(rows.slice(1)).size).toBe(0);
 expect(hierarchyExclusions([...rows,h(7,'Poglavlje',1)]).size).toBe(0);
 expect(hierarchyExclusions([...rows.slice(0,5),h(6,'PRILOG (rest)',5)]).size).toBe(0);
});
test('ponovljeni naslov iza literature mora doslovno odgovarati glavnom poglavlju',()=>{
 const rows=[h(1,'1.Uvod',2),h(2,'2.Metode',2),h(3,'3. Rezultati',2),h(4,'Literatura',2),h(5,'2.Metode**',2)];
 expect(recoverChapters(rows,[],[1],3).map(c=>c.proposedLevel)).toEqual([1,1,1,1,1]);
 rows[4].text='2. Drugi naslov';
 expect(recoverChapters(rows,[],[1],3)).toEqual([]);
});
test('zaključak s oznakom n.0 slijedi prethodno numerirano poglavlje',()=>{
 const rows=[h(1,'1. Uvod',1),h(2,'2. Metoda',1),h(3,'3. Rezultati',1),h(4,'4.0. ZAKLJUČAK'),h(5,'Tekst zaključka. '.repeat(7))];
 expect(recoverChapters(rows,[4],[],3).map(c=>c.proposedLevel)).toEqual([1]);
 expect(recoverChapters(rows.slice(0,4),[4],[],3)).toEqual([]);
 rows[3].text='6.0. ZAKLJUČAK';
 expect(recoverChapters(rows,[4],[],3)).toEqual([]);
});
test('poglavlje između poznatih razina potvrđuju dva podnaslova',()=>{
 const rows=[h(1,'2. Metoda',1),h(2,'3.** REZULTATI'),h(3,'3.1. Prvo'),h(4,'3.2.Drugo'),h(5,'4. Zaključak',1)];
 expect(recoverChapters(rows,[3],[],2).map(c=>c.proposedLevel)).toEqual([1,2,2]);
 expect(recoverChapters(rows.slice(1),[3],[],2)).toEqual([]);
 expect(recoverChapters(rows,[3],[],1)).toEqual([]);
});
test('oštećena točka u n.0.. samo između potvrđenih glavnih poglavlja',()=>{
 const rows=[h(1,'1. Uvod',1),h(2,'2.0.. Metode'),h(3,'Primjer. '.repeat(12)),h(4,'3. Rezultati',1),h(5,'4. Zaključak',1)];
 expect(recoverChapters(rows,[2],[],3).map(c=>c.proposedLevel)).toEqual([1]);
 rows[1].text='3.0.. Metode';
 expect(recoverChapters(rows,[2],[],3)).toEqual([]);
});
