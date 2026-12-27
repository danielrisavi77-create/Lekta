import { test, expect } from 'vitest';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { bakObservations } from '../src/profiles/bak-seminar';
import { emptyMainSections } from '../src/analysis/empty-main-section';
import { coverageNote } from '../src/ui/check-coverage';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { buildDocxFile } from './helpers/docx-builder';

const input = { unitId:'bak', workType:'seminar', citationStyle:'apa', family:'social' };
test('Baltazar seminar guidance stays advisory and respects mentor overrides', () => {
  expect(composeAnalysisProfile(input)).toMatchObject({bakSeminarGuide:true,checkSpacing:false,checkMargins:false});
  for (const other of [{unitId:'fer'}, {workType:'graduate'}, {workType:'final'}, {override:{font:'Arial',spacing:1,sizePt:10,marginCm:3}}])
    expect(composeAnalysisProfile({...input,...other}).bakSeminarGuide).toBeUndefined();
  expect(bakObservations(11,2,[])).not.toContain('izvan preporuke');
  expect(bakObservations(12,1.5,[])).toContain('nisu očitani');
  expect(bakObservations(10,1,[{margins:{left:3}}])).toContain('odstupa');
  expect(bakObservations(10,1,[])).toContain('izvan preporuke');
});
test('a same-level successor is evidence, a table, drawing, subheading or body is not', () => {
  const start = {index:1,text:'6. Zaključak',headingLevel:1};
  const next = {index:3,text:'Literatura',headingLevel:1};
  const blank={index:2,text:''};
  expect(emptyMainSections([start,blank,next],()=>false)).toEqual([{index:1,label:'Zaključak'}]);
  for(const body of [{text:'Tekst'}, {cell:{}}, {imgRefs:[{}]}, {text:'Detalji',headingLevel:2}])
    expect(emptyMainSections([start,{...blank,...body},next],()=>false)).toEqual([]);
  expect(emptyMainSections([start,blank,next],i=>i===2)).toEqual([]);
});
test('empty conclusion is reported at its own paragraph in a DOCX', async()=>{
  const h=(text:string)=>({text,styleId:'Heading1'});
  const doc=buildDocxFile({paragraphs:[h('Zaključak'),h('Literatura'),{text:'Tekst.'}]},'test.docx');
  const r=await analyzeFixture(doc,{profileId:'ferit-zavrsni'});
  expect(r.issues).toContainEqual(expect.objectContaining({title:'Poglavlje bez prepoznatog sadržaja',severity:'warning',paragraphs:[1]}));
});
test('unmeasured checks do not count as passed',()=>{
  expect(coverageNote([{status:'unmeasurable',max:0},{status:'pass',max:4}])).toContain('neizmjerene (1)');
  expect(coverageNote([])).toBe('');
});
