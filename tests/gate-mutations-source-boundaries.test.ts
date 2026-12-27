// @vitest-environment node
import {expect, test} from 'vitest';
import * as law from '../src/citations/legal-citation';
import * as years from '../src/citations/author-year';
import * as access from '../src/citations/access-date';
import * as aliases from '../src/citations/author-aliases';
import {once,withMutants} from './helpers/source-mutant';

const dates=(m:typeof access)=>{
 const url='Ustanova, Baza. Dostupno na: https://example.hr/a';
 return [m.hasAccessDate(url+' [12.02.2025.]','ferit-diplomski'),m.hasAccessDate(url+' [12.02.2025.]','other'),
  m.hasAccessDate(url+' [31.02.2025.]','ferit-diplomski'),m.hasAccessDate(url+' Ppristupljeno 15.veljače 2025.'),
  m.hasAccessDate(url+' Pristupljeno 28 .kolovoza 2025.'),m.hasAccessDate(url+' Pristupljeno 32 .kolovoza 2025.')];
};
test('datum uz URL mora odgovarati obrascu i kalendaru',async()=>{
 const expected=[true,false,false,true,true,false];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/access-date.ts',mutate}],dates);
 expect(dates(access)).toEqual(expected);
 expect(await run(s=>s)).toEqual(expected);
 for(const key of ['if(visit &&','if(repeatedLetter &&','exec(written)']){
   expect(await run(s=>once(s,key,key==='exec(written)'?'exec(value)':key.replace('if(','if(false && ')))).not.toEqual(expected);
 }
});

test('samo zasebni podnaslov prekida provjeru redoslijeda',async()=>{
 const obs=(m:typeof years)=>['Opcijski (za dio o kretanju)','Uvodni tekst','Opcijski'].map(text=>m.referenceOrderBreaks([{p:1,author:'Zed'},{p:3,author:'Ana'}],[{text:'Zed'},{text},{text:'Ana'}]));
 const expected=[[],[3],[3]];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-year.ts',mutate}],obs);
 expect(obs(years)).toEqual(expected);
 expect(await run(s=>s)).toEqual(expected);
 expect(await run(s=>once(s,'!optional &&','true &&'))).not.toEqual(expected);
});
test('puni identifikator uredbe nije prezime autora',async()=>{
 const act='Uredba (EU) 2024/15 Europskog parlamenta i Vijeća. Službeni list EU, L, 2024/15.';
 const obs=(m:typeof aliases)=>[m.referenceIdentity(act),m.referenceIdentity(act.replace('2024/15','2024/14')),m.referenceIdentity('Ivić, Ana (2024). More.')];
 const expected=['Uredba 2024/15','',''];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/author-aliases.ts',mutate}],obs);
 expect(obs(aliases)).toEqual(expected);
 expect(await run(s=>s)).toEqual(expected);
 expect(await run(s=>once(s,'if(act && text.includes','if(act && !text.includes'))).not.toEqual(expected);
});

const notes=(m:typeof law)=>{
 const full='Ivić, A., Naslov djela, Zagreb, 2024., str. 13.';
 const name=(s:string)=>m.legalFirstAuthor(s) || '';
 const complete=(s:string)=>m.legalFullCitationCompleteness({text:s},'web');
 const problems=m.buildLegalCitationEngine([
  {id:1,text:'CJ. 2, 1, 3 (Impp. Primus et Secundus AA): tekst.'},
  {id:2,text:'Zakon o moru, Službeni list SFRJ, br. 3/74.'},
  {id:3,text:'VTSRH, Pž 123/03 od 14. rujna 2006.'},
  {id:4,text:'Prema čl. 8. ZOO, str. 12.'},
 ],[],[]).problems;
 return [name('Vidi opširnije u: '+full),name('Izvadak. Prijevod na temelju: '+full),
   name('Prijevod na temelju: nepoznat.'),complete('https://example.hr (pristupljeno 3. ožujka 2025.).'),
   complete('https://example.hr (pristupljeno 31. veljače 2025.).'),
   problems.filter((p:any)=>p.kind==='lawAcronym').map((p:any)=>p.note)];
};
test('naslovni izvor prijevoda, datum i kratice u pravnom kontekstu',async()=>{
 const expected=['Ivić','Ivić','',[],['datum pristupa'],[4]];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/legal-citation.ts',mutate}],notes);
 expect(notes(law)).toEqual(expected);
 expect(await run(s=>s)).toEqual(expected);
 for(const key of ['if(cited &&','if(nonStatuteUse(','!hasAccessDate(t)']){
   expect(await run(s=>once(s,key,key==='!hasAccessDate(t)'?'true':key.replace('if(','if(false && ')))).not.toEqual(expected);
 }
});

test('izričiti autor prijevoda ima prednost pred naslovom izvornika',async()=>{
 const obs=(m:typeof law)=>{
   const note=(author:string)=>'Gai. Inst. 1. 2: „Primjer; nastavak.“ Prijevod na temelju: '+author+', A., op. cit. u bilj. 1.';
   const mismatch=(author:string)=>m.buildLegalCitationEngine([
    {id:1,text:'Ivić, A., Naslov djela, Zagreb, 2024., str. 13.'},
    {id:2,text:note(author)},
    {id:3,text:'VTSRH, Pž-123/03 od 14. rujna 2006.'}
   ],[],[]).problems.filter((p:any)=>['opcitAuthor','lawAcronym'].includes(p.kind)).map((p:any)=>p.kind);
   return [m.legalOpCitData(note('Ivić'))?.author,mismatch('Ivić'),mismatch('Ilić')];
 };
 const expected=['Ivić',[],['opcitAuthor']];
 const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/citations/legal-citation.ts',mutate}],obs);
 expect(obs(law)).toEqual(expected);
 expect(await run(s=>s)).toEqual(expected);
 expect(await run(s=>once(s,'if(translator) return translator[1];',''))).not.toEqual(expected);
});
