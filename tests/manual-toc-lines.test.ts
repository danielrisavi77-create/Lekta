// @vitest-environment node
/** Redak rucnog sadrzaja nije rucno oblikovan naslov; numerirani naslov i dalje jest. */
import { describe, expect, it } from 'vitest';
import { manualHeadingCandidates } from '../src/analysis/manual-heading-candidates';

const nadjeni = (tekstovi: string[]) => manualHeadingCandidates(tekstovi.map((text) => ({ text })), 'hr').candidates.map((p) => p.text);

describe('rucni sadrzaj', () => {
  it('retci s tockicama ili tabulatorom i brojem stranice nisu naslovi', () => {
    expect(nadjeni(['1. Uvod ........................ 3', '2.1. Okvir\t12', '3. Prilozi\u2026\u2026\u2026 iv'])).toEqual([]);
  });
  it('NEGATIVNA KONTROLA: naslovi istog teksta, i oni koji zavrsavaju brojem, ostaju nalaz', () => {
    const naslovi = ['1. Uvod', '2. Izbori 2024', '3. Zakljucak...'];
    expect(nadjeni(naslovi)).toEqual(naslovi);
  });
});

import { manualTocCandidates } from '../src/analysis/field-integrity';

it('counts two manual entries after a blank without authorizing replacement', () => {
  const rows = ['SADRŽAJ', '', '1.Uvod\t1', '2.Rad\t2'].map((text,index) => ({text,index:index+1}));
  expect(manualTocCandidates(rows)).toEqual([]);
  expect(manualTocCandidates(rows, 'measurement')).toMatchObject([
    {startParagraphIndex:3, endParagraphIndex:4, replacementAllowed:false},
  ]);
  expect(manualTocCandidates(rows.slice(0,3), 'measurement')).toEqual([]);
  expect(manualTocCandidates([...rows.slice(0,2), {index:3,text:'Tekst'}, ...rows.slice(2)], 'measurement')).toEqual([]);
});

it('retains the actual headings following a repeated manual contents list',()=>{
  const titles=['1. Uvod','2. Metoda','3. Zaključak'];
  expect(nadjeni(['Sadržaj',...titles,'Literatura',...titles])).toEqual(titles);
  expect(nadjeni(['Sadržaj',...titles])).toEqual(titles);
});
it('numbered gazette citations are not headings',()=>{
  expect(nadjeni(['1. Zakon o radu, Narodne novine, br. 93/14.', '2. Ustav, NN 56/90.', '3. Zakon o radu'])).toEqual(['3. Zakon o radu']);
});

it('a contents label before repeated headings does not start the bibliography',()=>{
  const texts=['Sadržaj','1. Tema','Literatura','1. Tema','Tekst','Literatura','Autor, A. (2022). Naslov.'];
  const p=texts.map((text,i)=>({text,headingLevel:i===3?1:null}));
  expect(manualHeadingCandidates(p,'hr').refData.start).toBe(6);
  expect(manualHeadingCandidates(p.slice(0,5),'hr').refData.start).toBe(3);
});

it('sadržaj u jednom odlomku traži podudarne naslove i rastući slijed stranica', () => {
  const rows = ['Sadržaj 1. Uvod 1 2. Rad 2 Literatura 5','1. Uvod','2. Rad','Literatura']
    .map((text,index) => ({text,index,headingLevel:index ? 1 : 0}));
  expect(manualTocCandidates(rows)).toEqual([]);
  expect(manualTocCandidates(rows,'measurement')).toMatchObject([{replacementAllowed:false}]);
  rows[0].text = rows[0].text.replace('Rad 2','Rad 6');
  expect(manualTocCandidates(rows,'measurement')).toEqual([]);
  rows[0].text = rows[0].text.replace('Rad 6','Drugo 2');
  expect(manualTocCandidates(rows,'measurement')).toEqual([]);
});
