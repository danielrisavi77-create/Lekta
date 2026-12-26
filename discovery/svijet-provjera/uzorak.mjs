/**
 * Ponovljiv slucajan izbor: redoslijed odredjuje sazetak, pa ga svatko moze ponoviti.
 *   node discovery/svijet-provjera/uzorak.mjs okvir-hr                 slaze okvir/hr.json iz kataloga Lekte
 *   node discovery/svijet-provjera/uzorak.mjs fakulteti <cc> [n=15]    bira fakultete iz okvir/<cc>.json
 *   node discovery/svijet-provjera/uzorak.mjs nalazi <upute.jsonl> [n=40]   bira do n nalaza po zemlji
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SJEME = 'svijet-provjera-1';

export function uzorak(stavke, kljuc, n) {
  const red = (x) => createHash('sha256').update(`${SJEME}:${kljuc(x)}`).digest('hex');
  return [...stavke].sort((a, b) => red(a).localeCompare(red(b))).slice(0, n);
}

export const jsonl = (put) => readFileSync(put, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));

function okvirHr() {
  const katalog = json('../../data/catalog/zagreb-catalog.json');
  const stranice = json('../../data/source-watch/faculty-pages.json').faculties;
  const fakulteti = katalog.flatMap((s) => s.units.map((u) => ({ id: u.id, naziv: u.name, sveuciliste: s.name, web: stranice[u.id]?.homepage ?? null })));
  writeFileSync(new URL('./okvir/hr.json', import.meta.url), `${JSON.stringify({ izvori: ['data/catalog/zagreb-catalog.json', 'data/source-watch/faculty-pages.json'], fakulteti }, null, 1)}\n`);
  console.log(`okvir/hr.json: ${fakulteti.length} fakulteta`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [naredba, arg, broj] = process.argv.slice(2);
  if (naredba === 'okvir-hr') okvirHr();
  else if (naredba === 'fakulteti') {
    const { fakulteti } = json(`./okvir/${arg}.json`);
    for (const f of uzorak(fakulteti, (x) => x.id, Number(broj ?? 15))) console.log(JSON.stringify(f));
  } else if (naredba === 'nalazi') {
    const sve = jsonl(arg);
    for (const d of [...new Set(sve.map((x) => x.drzava))].sort()) {
      for (const x of uzorak(sve.filter((y) => y.drzava === d), (y) => y.url, Number(broj ?? 40))) console.log(JSON.stringify(x));
    }
  } else throw new Error('naredba: okvir-hr | fakulteti <cc> | nalazi <upute.jsonl>');
}
