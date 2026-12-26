#!/usr/bin/env node
/** Koliko neovisno poznatih pravilnika pretrazivac nalazi: node discovery/svijet/izmjeri.mjs ba */
import { readFileSync } from 'node:fs';

const kod = process.argv[2];
const citaj = (mapa) => JSON.parse(readFileSync(new URL(`./${mapa}/${kod}.json`, import.meta.url), 'utf8'));
const datoteka = (url) => decodeURIComponent(new URL(url).pathname.split('/').at(-1)).normalize('NFC').toLowerCase();
const nalazi = new Map(citaj('nalazi').nalazi.map((n) => [n.id, n]));
let isti = 0; let ista = 0;
const { dokumenti } = citaj('mjerilo');
for (const { id, url } of dokumenti) {
  const n = nalazi.get(id);
  const tocno = Boolean(n?.dokumenti.some((d) => datoteka(d.url) === datoteka(url)));
  const ima = n?.stanje === 'pravila';
  isti += tocno; ista += tocno || ima;
  if (!tocno) console.log(`${ima ? 'drugi dokument' : 'PROPUŠTENO'}  ${id}  ${datoteka(url)}  (${n ? `${n.stanje}${n.zapreka ? `, ${n.zapreka}` : ''}` : 'nije pregledano'})`);
}
console.log(`isti dokument ${isti}/${dokumenti.length}; pravila za sastavnicu ${ista}/${dokumenti.length}`);
