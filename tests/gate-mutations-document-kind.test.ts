// @vitest-environment node
import { expect, test } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import * as detector from '../src/analysis/document-kind';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { buildDocxFile } from './helpers/docx-builder';
import { academicNotesHtml } from '../src/ui/academic-notes';

const rows = (...texts:string[]) => texts.map(text=>({text}));
const generic = {statusKey:'generic', selection:{workType:'project'}};
const survey = rows('Upitnik','Koliko često čitate?', 'Što čitate?', 'Gdje čitate?');
const detect = (ps:ReturnType<typeof rows>)=>detector.detectDocumentKind(ps,generic);

test('ograničenje opće provjere zahtijeva dokaze i ne nadjačava profil', async()=>{
  const observe=(m:typeof detector)=>[generic, {...generic,definitionId:'faculty'}, {...generic,verified:true},
    {...generic,requiredSections:[{}]}, {...generic,selection:{workType:'graduate'}}]
    .map(p=>m.detectDocumentKind(survey,p).limited);
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/document-kind.ts',mutate}],observe);
  const expected=[true,false,false,false,false];
  expect(observe(detector)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  expect(await run(s=>once(s,'!profile.definitionId','true'))).toEqual([true,true,false,false,false]);
});

test('prazan naslov, tablica, sadržaj i prilog uz rad nisu samostalni upitnik',()=>{
  expect(detect(rows('Anketa','Tema','Bez odgovora')).limited).toBe(false);
  expect(detect([{...survey[0],cell:{}},...survey.slice(1)]).limited).toBe(false);
  expect(detect([{...survey[0],styleId:'TOC1'},...survey.slice(1)]).limited).toBe(false);
  expect(detect([...rows('Diplomski rad','Uvod','Prilog'),...survey])).toMatchObject({kind:'graduate',limited:false});
  expect(detect([...rows('Uvod'),...survey]).limited).toBe(false);
  expect(detect(rows('ZAVRŠNI RAD br. 123')).kind).toBe('final');
  expect(detect(rows('Doktorska disertacija')).kind).toBe('doctoral');
  expect(detect(rows('(seminarski rad)')).kind).toBe('seminar');
  expect(detect(rows('Drugi kolokvij')).limited).toBe(false);
  expect(detect(rows('Grupni projektni rad')).kind).toBe('project');
  expect(detect(rows('Seminarski rad','Anketa','Pitanja?')).kind).toBe('seminar');
  expect(detect(rows('Kritički esej','Tekst','Literatura')).limited).toBe(false);
});

test('skupine dokumenata prepoznaju se po naslovu i okolnom tekstu',()=>{
  const examples:[string,string[]][]=[
    ['presentation',['Govorni tekst','Slajd 1','Slajd 2','Slajd 3']],
    ['preparation',['Priprema za ispit','Pitanja','Odgovori']],
    ['instructions',['Kontrolni popis za predaju','Potpis mentora','Popuniti prije predaje']],
    ['form',['Obrazac za prijavu teme','Ime i prezime','Mentor']],
    ['proposal',['Nacrt istraživanja','Metoda','Hipoteza']],
    ['bibliography',['Popis izvora','A (2020)','B (2021)','C (2022)']],
    ['chapter',['Radna verzija: poglavlja 1 do 3','1. Uvod','2. Metoda']],
    ['extract',['Poglavlje (paras 1-3)','Metoda (paras 4-6)','Podaci (paras 7-9)']],
    ['transcript',Array.from({length:16},()=>['Jeste li došli?', 'Da, jesam.']).flat()],
    ['consultation',['Research topic: Language','Question for the guest speaker:', 'How?']],
  ];
  for (const [kind,ps] of examples) expect(detect(rows(...ps))).toMatchObject({kind,limited:true});
  expect(detect(rows('Popis izvora','A (2020)','B (2021)')).limited).toBe(false);
  expect(detect(rows('Poglavlje 3: Metoda','3.1. Uzorak','Tekst')).limited).toBe(false);
});

test('DOCX provjera je informativna bez bodova i prikazuje razlog, ne ovisi o nazivu datoteke',async()=>{
  const profile={...composeAnalysisProfile({unitId:'',workType:'project',family:'mixed',definition:null}), ...generic, verified:false,name:'generic'};
  const run=(ps:typeof survey)=>analyzeFixture(buildDocxFile({paragraphs:ps},'diplomski.docx'),{profileId:'generic',profile});
  const result=await run(survey);
  const check=(r:typeof result)=>r.checks.find((c:any)=>c.id==='structure.sections.basic');
  expect(check(result)).toMatchObject({scored:false,earned:0,max:0,status:'informational',issue:{severity:'info'}});
  expect(academicNotesHtml(result)).toContain('Anketa ili upitnik');
  expect(check(await run([...rows('Završni rad','Uvod'),...survey]))).toMatchObject({scored:true,status:'warn',issue:{severity:'warning'}});
});
