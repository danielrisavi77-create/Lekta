import { expect, test } from 'vitest';
import { academicContext } from '../src/analysis/academic-context';
import { academicNotesHtml } from '../src/ui/academic-notes';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { buildDocxFile } from './helpers/docx-builder';

const tvz = { definitionId: 'tvz-zavrsni', documentDate: '2026-09-22' };
const lines = (...texts: string[]) => texts.map(text => ({text}));
test('TVZ uses TOC evidence only, never total document pages', () => {
  const p = lines('Zagreb, lipanj, 2026.', '1.\tUvod\t6', '9. Zaključak\t40');
  expect(academicContext(p, tvz, 40)).toMatchObject({
    predates: true, minimum: 25, span: {start: 6, conclusion: 40, minimumPages: 35},
  });
  expect(academicContext(p, {...tvz, definitionId: 'tvz-diplomski'}, 40).minimum).toBe(45);
  expect(academicContext(p, tvz, 39).span).toBeNull();
  expect(academicContext(p.slice(0, 2), tvz, 50).span).toBeNull();
  expect(academicContext([...p, p[1]], tvz, 50).span).toBeNull();
  expect(academicContext(p, {}, 40).span).toBeNull();
});
test('date of a regulation is not inferred from template year or a citation', () => {
  const p = lines('Zagreb, studeni, 2025.');
  const sources = [{title: 'Pravilnik o radu (20.02.2026.)'}];
  expect(academicContext(p, {sources}, null).predates).toBe(true);
  expect(academicContext(p, {sources:[{title:'Predložak 20.02.2026.'}]}, null).source).toBeUndefined();
  expect(academicContext(lines('Literatura 2020.'), tvz, null).work).toBeUndefined();
  expect(academicContext(lines('Zagreb, 2026.'), tvz, null).predates).toBe(false);
});
test('notes escape text, with one capability note and no citation finding', () => {
  const html = academicNotesHtml({details:{academicContext:{notes:['<img>']}},
    checks:[{id:'citation.style-automation',status:'unmeasurable'}]});
  expect(html).toContain('&lt;img&gt;');
  expect(html.match(/ručno/g)).toHaveLength(1);
});
test.each([1,1.2,1.4,1.5])('ZEMRIS range for %s and binding margin', async spacing => {
  const file = buildDocxFile({paragraphs:Array.from({length:10},()=>({
    text:'Primjer odlomka za mjerenje proreda i margina. '.repeat(5), spacingLine: 240 * spacing,
  })), marginsCm:{top:3,left:3.5,bottom:3,right:3}},'primjer.docx');
  const profile = resolveProfile('fer-zavrsni');
  const r = await analyzeFixture(file, { profileId:'fer-zavrsni', profile });
  const advice = r.issues.filter((i: any) => i.title.includes('ZEMRIS'));
  expect(advice).toHaveLength(spacing > 1.4 ? 1 : 0);
  expect(r.issues.some((i: any) => i.title.includes('automatiziran'))).toBe(false);
  expect(r.checks.find((c: any) => c.title === 'Prored osnovnog teksta').max).toBe(0);
});

import { layoutEdition } from '../training-pipeline/layout-edition';
test('technical studies and historical guidelines are scoped to programme and date', () => {
  expect(layoutEdition('oss-zavrsni', 'Preddiplomski stručni studij Informacijska tehnologija')?.margins.bottom).toBe(3);
  expect(layoutEdition('oss-zavrsni', 'Preddiplomski stručni studij Trgovina')).toBeNull();
  expect(layoutEdition('ferit-zavrsni', 'Osijek, 2017.')?.sourceId).toBe('ferit-upute-zavrsni-2010');
  expect(layoutEdition('ferit-zavrsni', 'Osijek, 2024.')).toBeNull();
  expect(layoutEdition('ferit-zavrsni', 'Osijek, lipanj 2024.')).toBeNull();
  expect(layoutEdition('ferit-diplomski', 'Osijek, 2017.')).toBeNull();
});

import { ocjenaRezultata, ocjenaZaIzvoz } from '../src/ui/official-score';
test('an older thesis cannot receive an official score from a newer regulation', () => {
  const details = {profileDefinitionId:'fipu-zavrsni', academicContext:{predates:true}};
  expect(ocjenaRezultata({score:85,details})).toBeNull();
  expect(ocjenaZaIzvoz({score:85}, {score:85,details}).score).toBeNull();
  expect(ocjenaRezultata({score:85,details:{...details,academicContext:{predates:false}}})).toBe(85);
});

test('historical templates require unambiguous date boundaries', () => {
  expect(layoutEdition('foi-zavrsni','Varaždin, 2020.')?.size).toEqual([11]);
  expect(layoutEdition('fipu-zavrsni','Pula, rujan 2019.')).toBeNull();
  expect(layoutEdition('fipu-zavrsni','Pula, 2020.')?.size).toEqual([12]);
  expect(layoutEdition('fipu-zavrsni','Pula, 2022.')).toBeNull();
});
