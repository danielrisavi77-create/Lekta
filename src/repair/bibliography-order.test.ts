import {expect,test} from 'vitest';
import {localBibliographyOrder} from './bibliography-order';
import {analyzeBibliographyStructure} from '../analysis/bibliography-structure';
import {bibliographyRepairFixer} from './bibliography-repair-fixer';
const e=(i:number,key:string,rawText=key)=>({id:String(i),paragraphIndices:[i],rawText,sortKey:key});
test('redoslijed po hrvatskoj abecedi uz očuvanje zasebnih skupina',()=>{
  const entries=[e(1,'šime'),e(2,'sara'),e(4,'barić'),e(5,'ana')];
  expect(localBibliographyOrder(entries)).toEqual(['2','1','5','4']);
  expect(entries.map(x=>x.id)).toEqual(['1','2','4','5']);
});
test('ne prebacuje izvore preko nejasnog zapisa i ručne numeracije',()=>{
  for(const barrier of [e(2,''),e(2,'a','[Dopuniti]'),e(2,'a','2. Ana'),{...e(2,'a'),paragraphIndices:[2,3]}])
    expect(localBibliographyOrder([e(1,'z'),barrier,e(3,'a')])).toEqual(['1','2','3']);
});

/** Cijeli put: analiza, redoslijed, fixer; vraca odlomke popisa nakon popravka. */
function popravljeno(redovi:string[],izostavljen?:string,bezDuplikata=false) {
  const svi=['Literatura',...redovi];
  const {entries,duplicateGroups}=analyzeBibliographyStructure(svi.map((text,i)=>({text,index:i+1})));
  const visak=new Set(bezDuplikata?duplicateGroups.flatMap(g=>g.slice(1)):[]);
  const odabrani=entries.filter(x=>x.paragraphIndices.length===1 && x.rawText!==izostavljen);
  const documentXml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+
    svi.map(t=>`<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')+'</w:body></w:document>';
  const out=bibliographyRepairFixer({documentXml} as Parameters<typeof bibliographyRepairFixer>[0],{version:1,
    order:localBibliographyOrder(entries,new Set(odabrani.map(x=>x.id))),
    entries:odabrani.map(({id,paragraphIndices,anchorFingerprint})=>({id,paragraphIndices,anchorFingerprint,...(visak.has(id)?{remove:true}:{})}))});
  return [...out.parts.documentXml!.matchAll(/<w:t>([^<]*)<\/w:t>/g)].map(m=>m[1]).slice(1);
}
const [ABEL,KOS,ZEC]=['Abel, Ivo. 2011. Third Book. Zagreb: Alfa.','Kos, Ana. 2010. First Book. Zagreb: Alfa.','Zec, Ivo. 2009. Fourth Book. Zagreb: Alfa.'];
const [D1,D2]=['———. 2012. Second Book. Zagreb: Alfa.','———. 2013. Fifth Book. Zagreb: Alfa.'];
test('autor i njegovi zapisi s crticama sele se kao jedan blok',()=>{
  expect(popravljeno([ZEC,KOS,D1,D2,ABEL])).toEqual([ABEL,KOS,D1,D2,ZEC]);
  expect(popravljeno([ZEC,D1,'Zec, Ana. 2008. Sixth Book. Zagreb: Alfa.',D2,ABEL])).toEqual([ABEL,ZEC,D1,'Zec, Ana. 2008. Sixth Book. Zagreb: Alfa.',D2]);
  const mla='---. Second Book. Alfa, 2012.';
  expect(popravljeno([ZEC,KOS,mla,ABEL])).toEqual([ABEL,KOS,mla,ZEC]);
});
test.each<[string,string[],string?]>([
  ['prazan redak',[ZEC,KOS,'',D1,ABEL]],
  ['autor u dva odlomka',['Kos, Ana. 1996. “First Article.” Journal 44 (1):49–','71.',D1,ABEL]],
  ['numeriran autor',['[1] '+KOS,D1,ABEL]],
  ['podnaslov izmedju',[ZEC,KOS,'Pravni akti',D1,ABEL]],
  ['neodabrana crtica',[ZEC,KOS,D1,ABEL],D1],
  ['neodabran autor',[ZEC,KOS,D1,ABEL],KOS],
])('crtica ostaje uz svog autora: %s',(_ime,redovi,izostavljen)=>{
  expect(popravljeno(redovi,izostavljen)).toEqual(redovi);
});
test.each<[string,string[],string[],string?]>([
  ['autor u dva odlomka',[ABEL,ABEL,'Kos, Ana. 1996. “First Article.” Journal 44 (1):49–','71.',D1,ZEC],[ABEL,'Kos, Ana. 1996. “First Article.” Journal 44 (1):49–','71.',D1,ZEC]],
  ['podnaslov',[ABEL,ABEL,KOS,'Pravni akti',ZEC,D1],[ABEL,KOS,'Pravni akti',ZEC,D1]],
  ['neodabran autor',[ABEL,ABEL,KOS,D1,ZEC],[ABEL,KOS,D1,ZEC],KOS],
  ['bez prekida',[ZEC,KOS,D1,D1,ABEL,ABEL],[ABEL,KOS,D1,ZEC]],
])('uklonjen duplikat ne mijenja autora crtici, drugi prolaz ne mijenja nista: %s',(_ime,redovi,ocekivano,izostavljen)=>{
  const prvi=popravljeno(redovi,izostavljen,true);
  expect(prvi).toEqual(ocekivano);
  expect(popravljeno(prvi,izostavljen,true)).toEqual(prvi);
});
