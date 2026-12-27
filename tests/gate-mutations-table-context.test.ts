// @vitest-environment node
import {DOMParser} from '@xmldom/xmldom';
import {expect, test} from 'vitest';
import * as context from '../src/analysis/table-context';
import {once,withMutants} from './helpers/source-mutant';

const p=(s:string)=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
const cell=(s:string)=>'<w:tc>'+p(s)+'</w:tc>';
const rows=(labels:string[])=>labels.map(s=>'<w:tr>'+cell(s)+cell('Primjer')+'</w:tr>').join('');
const seq='<w:p><w:pPr><w:pStyle w:val="Caption"/></w:pPr><w:r><w:t>Tablica </w:t></w:r><w:fldSimple w:instr="SEQ Tablica \\* ARABIC"/><w:r><w:t>. Iznosi</w:t></w:r></w:p>';
const img='<w:tc><w:p><w:r><w:drawing><a:blip/></w:drawing></w:r></w:p></w:tc>';
function table(before:string, body=rows(['A','B','C']),after=''){
 const xml='<w:body xmlns:w="urn:test" xmlns:a="urn:a">'+before+'<w:tbl>'+body+'</w:tbl>'+after+'</w:body>';
 return new DOMParser().parseFromString(xml,'text/xml').getElementsByTagName('w:tbl')[0] as unknown as Element;
}
test('SEQ bez osvježenog broja samo uz podudarni natpis',async()=>{
 const obs=(m:typeof context)=>[seq,seq.replace('SEQ Tablica','SEQ Slika'),seq.replace('Caption','Normal'),seq+p('Drugi odlomak'),seq.replace('Iznosi','')].map(t=>m.tableContext(table(t)));
 expect(obs(context)).toEqual(['seq',undefined,undefined,undefined,undefined]);
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/table-context.ts',mutate}],obs);
 expect(await run(s=>s)).toEqual(obs(context));
 expect(await run(s=>once(s,'if(!seq) return false;', 'if(!seq) return true;'))).not.toEqual(obs(context));
});
test('obrasci i popisi samo uz potvrdu u prvom stupcu',()=>{
 expect(context.tableContext(table(p('Basic documentation card'),rows(['Title','Author','Mentor'])))).toBe('form');
 expect(context.tableContext(table(p('Basic documentation card')))).toBeUndefined();
 expect(context.tableContext(table(p('Popis kratica'),rows(['Oznaka','EUR','HRK'])))).toBe('glossary');
 expect(context.tableContext(table(p('Popis kratica'),rows(['Oznaka','EUR','HRK']),p('Tablica 1. Valute')))).toBeUndefined();
});
test('okvir slika mora imati sliku u svakoj ćeliji i ne smije imati podatke',()=>{
 expect(context.tableContext(table('','<w:tr>'+img+img+'</w:tr>'))).toBe('pictures');
 expect(context.tableContext(table('','<w:tr>'+img+cell('42')+'</w:tr>'))).toBeUndefined();
 expect(context.tableContext(table(p('Tablica 1. Katalog'),'<w:tr>'+img+'</w:tr>'))).toBeUndefined();
});

test('opisni prilog završava na sljedećem prilogu ili kraju dokumenta',async()=>{
 const title=p('Prilog 1. Pregled podataka');
 const obs=(m:typeof context)=>['',p('Prilog 2. Druga skupina'),p('Tumačenje'),'<w:tbl/>'].map(after=>!!m.appendixTitle(table(title,rows(['1']),after)));
 expect(obs(context)).toEqual([true,true,false,false]);
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/table-context.ts',mutate}],obs);
 expect(await run(s=>s)).toEqual(obs(context));
 expect(await run(s=>once(s,'if(s) return;','if(s) break;'))).not.toEqual(obs(context));
 expect(context.appendixTitle(table(p('Prilog 1.')))).toBeUndefined();
});

test('anketna ljestvica treba uputu i niz tvrdnji',()=>{
 const prompt=p('Za svaku tvrdnju označite stupanj slaganja na ljestvici od 1 do 5.');
 const scale='<w:tr>'+cell('Br.')+cell('Tvrdnja')+'</w:tr>'+rows(['4','5','6']);
 expect(context.tableContext(table(prompt,scale))).toBe('survey');
 expect(context.tableContext(table('',scale))).toBeUndefined();
 expect(context.tableContext(table(prompt,scale.replace('>5<','>7<')))).toBeUndefined();
});

test('kartice na početku prijave i upitnika nemaju rezultate',()=>{
 const form=['Tema','Ciljana skupina','Broj pitanja','Anonimnost','Autor','Kontakt'];
 const start=p('Anketa'),end=p('Uvodni tekst za ispitanike');
 expect(context.tableContext(table(start,rows(form),end))).toBe('form');
 expect(context.tableContext(table(start,rows([...form,'Broj odgovora']),end))).toBeUndefined();
 expect(context.tableContext(table(start,rows(form)))).toBeUndefined();
 const title=p('Sažetak za predloženog mentora');
 const proposal=['Radni naslov','Autor','Predloženi mentor','Rok prijave'];
 expect(context.tableContext(table(title,rows(proposal)))).toBe('form');
 expect(context.tableContext(table(title,rows([...proposal,'Rezultati'])))).toBeUndefined();
 expect(context.tableContext(table(start,rows(proposal)))).toBeUndefined();
});

test('raspored traži pripremu prezentacije, opis, slajdove i trajanje', async()=>{
 const body=['Govornik|Slajdovi|Trajanje|Fokus','A|1, 2|1:00|Uvod','B|3, 4|2:30|Podaci']
   .map(row=>'<w:tr>'+row.split('|').map(cell).join('')+'</w:tr>').join('');
 const observe=(m:typeof context)=>[
   m.workingGrid(table(p('Raspodjela'),body),'presentation'),
   m.workingGrid(table(p('Raspodjela'),body),'graduate'),
   m.workingGrid(table(p('Raspodjela'),body.replace('2:30','90%')),'presentation'),
   m.workingGrid(table(p('Raspodjela'),body,p('Tablica 1. Raspored')),'presentation'),
   m.workingGrid(table(p('Rezultati'),body),'presentation')
 ];
 expect(observe(context)).toEqual(['raspored izlaganja',undefined,undefined,undefined,undefined]);
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/table-context.ts',mutate}],observe);
 expect(await run(s=>s)).toEqual(observe(context));
 expect(await run(s=>once(s,'if(TABLE_CAPTION.test(title) || (after && TABLE_CAPTION.test(clean(after)))) return;', ''))).not.toEqual(observe(context));
});

test('radne mreže moraju imati provjerljive oznake, ne podatke istraživanja',()=>{
 const probe=(kind:string,title:string,list:string[])=>{
   const body=list.map(row=>'<w:tr>'+row.split('|').map(cell).join('')+'</w:tr>').join('');
   return context.workingGrid(table(p(title),body),kind);
 };
 const quiz=['Koncept|Varijabla|Pitanja|Mjera','A|a|Q1|Ljestvica','B|b|Q2–Q5|Izbor'];
 expect(probe('questionnaire','Mapiranje varijabli',quiz)).toBeTruthy();
 expect(probe('questionnaire','Mapiranje varijabli',[...quiz,'C|c|22%|Izbor'])).toBeUndefined();
 const guide=['Pitanje|Na što paziti','Kako?|Opis','Zašto?|Obrazloženje'];
 expect(probe('preparation','Pitanja',guide)).toBeTruthy();
 expect(probe('preparation','Pitanja',['Pitanje|Udio odgovora',...guide.slice(1)])).toBeUndefined();
 const bib=['#|Izvor|Pogl. 1|Pogl. 2','1|A|✓|—','2|B|—|✓'];
 expect(probe('bibliography','Kazalo izvora',bib)).toBeTruthy();
 expect(probe('bibliography','Kazalo izvora',[...bib,'3|C|3|5'])).toBeUndefined();
 const checks=['Zahtjev|Specifikacija|Status','Rub|3 cm|✓','Font|12 pt|☐'];
 expect(probe('instructions','Za provjeru ispunjavanja',checks)).toBeTruthy();
 expect(probe('instructions','Za provjeru ispunjavanja',[...checks,'Rezultat|A|20'])).toBeUndefined();
});

test('šifrarnik i brojač ne smiju sadržavati retke rezultata',()=>{
 const make=(rows:string[])=>rows.map(r=>'<w:tr>'+r.split('|').map(cell).join('')+'</w:tr>').join('');
 const code=['Varijabla|Pitanje|Skala|Kodiranje|Uloga','a|Q1 dob|Omjer|Godine|Opis','b|Q2 mjesto|Kategorija|Ime|Opis'];
 const book=p('Codebook')+p('Raspored varijabli');
 expect(context.workingGrid(table(book,make(code)),'questionnaire')).toBe('šifrarnik upitnika');
 expect(context.workingGrid(table(book,make([...code,'c|Prosjek|Iznos|20|Uzorak'])),'questionnaire')).toBeUndefined();
 const stats=['Metrika|Vrijednost','Ukupno stranica|10','Broj riječi|2000','Broj poglavlja|3','Broj tablica|1'];
 const title=p('Statistika rada');
 expect(context.workingGrid(table(title,make(stats)),'instructions')).toBe('brojač elemenata rada');
 expect(context.workingGrid(table(title,make([...stats,'Rezultat|3'])),'instructions')).toBeUndefined();
});
