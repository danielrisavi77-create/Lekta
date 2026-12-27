// @vitest-environment node
import {expect, test} from 'vitest';
import * as links from '../src/analysis/malformed-link';
import {once,withMutants} from './helpers/source-mutant';

const examples=[
  'URI, primjerice http://localhost:9000/posts/<oznaka>. Primjer.',
  '<View xmlns:android="http://schemas.android.com/apk/res/android"\n xmlns:app="http://schemas.android.com/apk/res-auto">',
  "L.tileLayer('https://{s}.tiles.example.org/{z}/{x}/{y}.png').addTo(map)",
];
const broken=[
  'Izvor http://localhost:9000/posts/<oznaka>.',
  'Primjerice https://example.hr/a/<oznaka>.',
  'Primjerice http://127.0.0.1/a/<oznaka>.html',
  'https://{s}.tiles.example.org/{z}/{x}/{y}.png',
  "L.tileLayer('https://example.org/a/<b>.png')",
  'xmlns:app="https://schemas.android.com/apk/<bad>"',
  'Dostupno na https://www.test stranica.hr',
  'Izvor https://example.hr/rad<1>.pdf',
];
const observe=(m:typeof links)=>[...examples,...broken,...examples.map(t=>t+' '+broken[7])].map(m.hasMalformedLink);

test('predlošci i deklaracije u kodu nisu samostalne poveznice',async()=>{
  const expected=[false,false,false,...broken.map(()=>true),true,true,true];
  const run=(mutate:(s:string)=>string)=>withMutants([{relative:'src/analysis/malformed-link.ts',mutate}],observe);
  expect(observe(links)).toEqual(expected);
  expect(await run(s=>s)).toEqual(expected);
  for(const name of ['androidNamespace','tileTemplate','localExample']){
    expect(await run(s=>once(s,".replace("+name+",' ')",''))).not.toEqual(expected);
  }
});
