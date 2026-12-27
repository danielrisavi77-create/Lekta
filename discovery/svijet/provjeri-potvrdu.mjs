/**
 * Potvrdena pravila jedne zemlje usporeduje s izvorom: npm run svijet:potvrda -- <kod> [--samo zapis,zapis]
 *
 * Svaki dokument iz potvrda/<kod>.json dohvati se ponovno i u njemu se trazi doslovan citat svakog pravila. Citat
 * koji se ne nade obara provjeru. Skenirani dokument nema teksta, pa se njegov zapis (`sken: true`) samo broji: njega
 * provjerava onaj tko je vrijednost procitao sa slike stranice.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createFetcher } from '../../scripts/source-watch/fetcher.mjs';
import { jezikZemlje } from './jezik.mjs';
import { createReader } from '../../scripts/source-watch/reader.mjs';
import './lanac.mjs';
import { stranicaUmjestoDokumenta } from './pravila.mjs';

const MAPA = dirname(fileURLToPath(import.meta.url));
const VRSTE = new Set(['završni', 'diplomski', 'specijalistički', 'magistarski', 'doktorski', 'seminarski']);
const POLJA = new Set(['font', 'velicina', 'prored', 'margine']);
/** Razmaci, navodnici i prijelomi razlikuju se izmedu citaca, a ne mijenjaju sto pise. */
const ZNAK = { acute: '\u0301', grave: '\u0300', tilde: '\u0303', uml: '\u0308', circ: '\u0302', cedil: '\u0327' };
/** Neki sustavi znakove kodiraju dvaput, pa u tekstu stranice ostane "&ntilde;". */
export const svediCitat = (s) => String(s).replace(/&([a-z])(acute|grave|tilde|uml|circ|cedil);/gi, (_, slovo, z) => slovo + ZNAK[z.toLowerCase()]).normalize('NFKC').replace(/[\s\u00ad\u200b]+/g, '').replace(/[“”„"″']/g, '"').toLowerCase();

/** Greske oblika koje se vide bez mreze. */
export function greskeOblika(zapisi, jedinice) {
  const greske = []; const vid = new Set();
  for (const z of zapisi) {
    const g = (x) => greske.push(`${z.unos}: ${x}`);
    if (vid.has(z.unos)) g('oznaka zapisa se ponavlja'); vid.add(z.unos);
    if (!jedinice.has(z.id)) g(`jedinica ${z.id} nije u popisu`);
    if (!z.vrste?.length || z.vrste.some((v) => !VRSTE.has(v))) g('nepoznata vrsta rada');
    if (!z.dokumenti?.length) g('nema dokumenta');
    if (!Object.keys(z.pravila ?? {}).length) g('nema pravila');
    for (const [p, r] of Object.entries(z.pravila ?? {})) {
      if (!POLJA.has(p) || !r.citat) g(`${p}: nepoznato polje ili nema citata`);
      const v = r.vrijednost;
      const uredno = p === 'font' ? Array.isArray(v) && v.length > 0 : p === 'velicina' ? [v].flat().length > 0 && [v].flat().every((x) => x >= 8 && x <= 14) : p === 'prored' ? v >= 1 && v <= 2 : ['gore', 'dolje', 'lijevo', 'desno'].every((k) => v?.[k] >= 1 && v[k] <= 6);
      if (!uredno) g(`${p}: vrijednost izvan raspona`);
    }
  }
  return greske;
}

async function main() {
  const [kod, ...rest] = process.argv.slice(2);
  const staza = (mapa) => join(MAPA, mapa, `${kod}.json`);
  if (!/^[a-z]{2}$/.test(kod ?? '') || !existsSync(staza('potvrda'))) throw new Error('navedi zemlju za koju postoji potvrda/<kod>.json');
  const samo = rest[0] === '--samo' ? new Set(rest[1].split(',')) : null;
  const zapisi = JSON.parse(readFileSync(staza('potvrda'), 'utf8')).zapisi.filter((z) => !samo || samo.has(z.unos));
  const jedinice = new Set(JSON.parse(readFileSync(staza('ustanove'), 'utf8')).ustanove.flatMap((u) => u.sastavnice.map((s) => s.id)));
  const greske = greskeOblika(zapisi, jedinice);
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  // Dvojezicna stranica vraca inacicu po jeziku zahtjeva, pa se HTML cita i na jeziku zemlje i na engleskom.
  const [fetcher, engleski] = [jezikZemlje(kod), 'en'].map((jezik) => createFetcher({ jezik, delayMs: 300, timeoutMs: 25_000, globalLimit: 24, ...(proxy && { resolveHost: async () => [] }) }));
  const tekst = new Map(); const adrese = [...new Set(zapisi.filter((z) => !z.sken).flatMap((z) => z.dokumenti))]; let i = 0;
  const citati = new Map(adrese.map((u) => [u, zapisi.filter((z) => z.dokumenti.includes(u)).flatMap((z) => Object.values(z.pravila).map((r) => svediCitat(r.citat)))]));
  await Promise.all(Array.from({ length: 12 }, async () => {
    const reader = createReader();
    while (i < adrese.length) {
      const url = adrese[i++];
      for (let p = 0; p < 3 && !tekst.has(url); p += 1) {
        if (p) await new Promise((ok) => setTimeout(ok, 5000));
        const got = await fetcher.get(url);
        if (got.kind !== 'dohvaceno' || stranicaUmjestoDokumenta({ ...got, url })) continue;
        const { value: d } = await reader.read({ input: got, blokovi: true });
        const cijeli = (x) => svediCitat(x.blocks ? x.blocks.map((b) => b.text).join(' ') : x.text);
        if (!d) continue;
        tekst.set(url, cijeli(d));
        if (!/html/i.test(got.contentType ?? '') || !citati.get(url).some((c) => !tekst.get(url).includes(c))) continue;
        const drugi = await engleski.get(url);
        const e = drugi.kind === 'dohvaceno' && !stranicaUmjestoDokumenta({ ...drugi, url }) ? (await reader.read({ input: drugi, blokovi: true })).value : null;
        if (e) tekst.set(url, `${tekst.get(url)}\n${cijeli(e)}`);
      }
    }
    reader.close();
  }));
  let doslovno = 0, sken = 0; const nedostupno = [];
  for (const z of zapisi) for (const [p, r] of Object.entries(z.pravila)) {
    if (z.sken) { sken += 1; continue; }
    const t = z.dokumenti.map((u) => tekst.get(u)).filter(Boolean);
    if (t.some((x) => x.includes(svediCitat(r.citat)))) doslovno += 1;
    else if (t.length < z.dokumenti.length) nedostupno.push(`${z.unos} ${p}`);
    else greske.push(`${z.unos}: ${p}: citata nema u dokumentu: ${r.citat.slice(0, 80)}`);
  }
  console.log(JSON.stringify({ zapisa: zapisi.length, jedinica: new Set(zapisi.map((z) => z.id)).size, doslovno, saSlike: sken, nedostupno: nedostupno.length, gresaka: greske.length }));
  for (const x of nedostupno) console.log('  nedostupno', x);
  for (const x of greske) console.log('  GRESKA', x);
  if (greske.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(), (e) => { console.error(e.message); process.exit(1); });
