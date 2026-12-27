// @vitest-environment node
import { expect, test } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import * as elements from '../src/analysis/element-captions';
import { keywordLine } from '../src/scoring/evaluate/keywords';

const rows = (...texts:string[]) => texts.map((text,i) => ({text,index:i+1}));
const drawing = (name:string, width=5900000) => ({
  getElementsByTagName: (tag:string) => [{getAttribute:(key:string) =>
    tag==='wp:extent' ? String(key==='cx'?width:7900000) : name}],
}) as unknown as Element;

function checks(m:typeof elements) {
  const list = rows('Slika 1. Jezero','9.1. Popis slika','Slika 1. Jezero, dostupno na https://example.org/a',
    'Slika 1. Jezero https://example.org/a','Slika 2. Drugo https://example.org/b','');
  const body = m.captionParagraphs(list);
  return [
    m.listedFigureSources(list,body),m.countSources(list,body),
    m.possibleEndScan(drawing('Slika'),6,list),m.possibleEndScan(drawing('Slika',800000),6,list),
    m.possibleEndScan(drawing('Slika'),6,[...list,{text:'Slika 2. Prilog',index:7}]),
    m.markedCoverLogo(drawing('Logo'),2,rows('Sveučilište u gradu','')),
    m.markedCoverLogo(drawing('Logo'),3,rows('Sveučilište u gradu','Uvod','')),
    m.markedCoverLogo(drawing('Logo'),2,rows('Sveučilište u gradu','','Slika 1. Logo')),
  ];
}
test('odvaja popis, sken i logotip od označenih slika', async () => {
  const baseline = [1,0,true,false,false,true,false,false];
  expect(checks(elements)).toEqual(baseline);
  const run = (mutate:(s:string)=>string) => withMutants([{relative:'src/analysis/element-captions.ts',mutate}],checks);
  expect(await run(s=>s)).toEqual(baseline);
  expect(await run(s=>once(s,'w >= 14 * 360000','w >= 1'))).toEqual([1,0,true,true,false,true,false,false]);
  expect(await run(s=>once(s,'p.index <= at','false'))).toEqual([1,0,true,false,false,true,true,false]);
});
test('oznake i prijelom retka ključnih riječi', () => {
  const hr = (...lines:string[]) => keywordLine(rows(...lines),['ključne riječi']);
  expect(hr('Ključne riječi – javno zdravstvo, voda; more')).toEqual({index:1,count:3});
  expect(hr('Ključne riječi:','more, voda')).toEqual({index:2,count:2});
  expect(hr('Ključne riječi:','Abstract')).toBeNull();
  expect(hr('Uvod','Sažetak','Ključne riječi:', '', 'x, y')).toEqual({index:5,count:2});
  expect(hr('Ključne riječi pomažu u pretrazi.')).toBeNull();
  expect(hr('1. Uvod','Ključne riječi: x,y')).toBeNull();
});
