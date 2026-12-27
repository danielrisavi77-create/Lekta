/**
 * Nejasni nalazi (`mozda`) za pregled: umjesto cijelog dokumenta izdvaja pocetak i odlomke o izgledu rada.
 *
 *   node scripts/svijet-crawler/nejasno.mjs izdvoji <mapa izlaza> <pregled.jsonl> [--rok <sekundi>]
 *   node scripts/svijet-crawler/nejasno.mjs upisi <pregled.jsonl> <odgovori.txt> <prijedlozi.jsonl>
 *
 * `pregled.jsonl` nosi tudji tekst i ne smije u repo. Odgovori su redci `<broj> da|ne|nejasno`; u prijedloge idu samo
 * adresa i odgovor, bez teksta. Prijedlog nije pravilo: potvrdjuje ga covjek. Iza HTTPS_PROXY postavi NODE_USE_ENV_PROXY=1.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imaIme } from '../../discovery/svijet/osobe.mjs';
import { oblikovanje } from '../../discovery/svijet/pretrazi.mjs';
import { createFetcher } from '../source-watch/fetcher.mjs';
import { looksPersonal } from '../source-watch/extract.mjs';
import { createReader } from '../source-watch/reader.mjs';

const ODLOMAK = 280;
const ODLOMAKA = 4;

/** Odlomci do ODLOMAK znakova, rezani na kraju recenice ili retka; odlomak s imenom osobe ispada cijeli. */
export function odlomci(tekst, host = '') {
  const van = [];
  for (const dio of tekst.split(/(?<=[.;:!?])\s+|\n+/).map((d) => d.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    for (let i = 0; i < dio.length; i += ODLOMAK) {
      const komad = dio.slice(i, i + ODLOMAK);
      if (looksPersonal(komad) || imaIme(komad, host)) { van.push(null); continue; }
      if (van.at(-1) && van.at(-1).length + komad.length < ODLOMAK) van.push(`${van.pop()} ${komad}`); else van.push(komad);
    }
  }
  return van.filter(Boolean);
}

/** Pocetak dokumenta i najvise ODLOMAKA odlomaka koji spominju najvise oznaka izgleda, redom kojim stoje. */
export function izdvoji(tekst, host) {
  const [pocetak, ...ostali] = odlomci(tekst, host);
  const najbolji = ostali.map((t, i) => ({ t, i, n: oblikovanje(t).length })).filter((x) => x.n)
    .sort((a, b) => b.n - a.n || a.i - b.i).slice(0, ODLOMAKA).sort((a, b) => a.i - b.i);
  return [pocetak, ...najbolji.map((x) => x.t)].filter(Boolean);
}

/** Isti sadrzaj na vise adresa pregledava se jednom. */
export function nejasni(upute, ocr = []) {
  const svi = [...upute, ...ocr].filter((z) => z.presuda === 'mozda');
  const po = new Map();
  for (const z of svi) { const k = (z.sha ?? z.sha256 ?? z.url).slice(0, 24); if (!po.has(k)) po.set(k, z); }
  return [...po.values()];
}

/** `12 da` -> prijedlog; nepoznat broj ili odgovor je greska, a pitanje bez odgovora ostaje `nejasno`. */
export function prijedlozi(pregled, odgovori) {
  const po = new Map();
  for (const redak of odgovori.split('\n').map((r) => r.trim()).filter(Boolean)) {
    const m = /^(\d+)\s+(da|ne|nejasno)$/.exec(redak);
    if (!m || !pregled.some((p) => p.broj === Number(m[1]))) throw new Error(`neispravan odgovor: ${redak}`);
    po.set(Number(m[1]), m[2]);
  }
  return pregled.map(({ broj, ustanova, url }) => ({ ustanova, url, prijedlog: po.get(broj) ?? 'nejasno', potvrdjeno: false }));
}

const jsonl = (put) => (existsSync(put) ? readFileSync(put, 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r)) : []);
const zapisi = (put, redci) => writeFileSync(put, redci.map((r) => `${JSON.stringify(r)}\n`).join(''));

async function dohvatiSve(mapa, izlaz, rokMs) {
  const red = nejasni(jsonl(join(mapa, 'upute.jsonl')), jsonl(join(mapa, 'ocr.jsonl')).map((z) => ({ ...z, sken: true })));
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  const fetcher = createFetcher({ budgetMs: rokMs, ...(proxy && { resolveHost: async () => [] }) });
  const reader = createReader();
  const van = [];
  const zbroj = { nejasnih: red.length, procitano: 0, nedostupno: 0, sken: 0 };
  let i = 0;
  const radnik = async () => {
    while (i < red.length) {
      const z = red[i++];
      if (z.sken) { zbroj.sken += 1; continue; }
      const got = await fetcher.get(z.url).catch(() => ({ kind: 'greska' }));
      const doc = got.kind === 'dohvaceno' ? (await reader.read({ input: got }).catch(() => ({}))).value : null;
      const dijelovi = doc ? izdvoji(doc.text, new URL(z.url).hostname) : [];
      if (!dijelovi.length) { zbroj.nedostupno += 1; continue; }
      zbroj.procitano += 1;
      van.push({ ustanova: z.ustanova, url: z.url, naziv: z.naziv ?? '', oblik: oblikovanje(doc.text), odlomci: dijelovi });
    }
  };
  try { await Promise.all(Array.from({ length: 12 }, radnik)); } finally { await reader.close?.(); }
  van.sort((a, b) => (a.url < b.url ? -1 : 1));
  zapisi(izlaz, van.map((v, n) => ({ broj: n + 1, ...v })));
  console.log(JSON.stringify(zbroj));
}

async function main(args) {
  const rok = args.indexOf('--rok');
  const sekundi = rok < 0 ? 900 : Number(args.splice(rok, 2)[1]);
  const [naredba, a, b, c] = args;
  if (naredba === 'izdvoji' && b && sekundi > 0) await dohvatiSve(a, b, sekundi * 1000);
  else if (naredba === 'upisi' && c) zapisi(c, prijedlozi(jsonl(a), readFileSync(b, 'utf8')));
  else throw new Error('node scripts/svijet-crawler/nejasno.mjs izdvoji <mapa izlaza> <pregled.jsonl> | upisi <pregled.jsonl> <odgovori.txt> <prijedlozi.jsonl>');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
