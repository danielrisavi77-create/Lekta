/**
 * Nejasni nalazi (`mozda`) za pregled: umjesto cijelog dokumenta izdvaja pocetak i odlomke o izgledu rada.
 *
 *   node scripts/svijet-crawler/nejasno.mjs izdvoji <mapa izlaza> <pregled.jsonl> [--rok <sekundi>]
 *   node scripts/svijet-crawler/nejasno.mjs upisi <pregled.jsonl> <odgovori.txt> <prijedlozi.jsonl>
 *
 * `pregled.jsonl` nosi tudji tekst i ne smije u repo. Odgovori su redci `<broj> da|ne|nejasno`; u prijedloge idu samo
 * adresa i odgovor, bez teksta. Prijedlog nije pravilo: pravilo trazi doslovan citat u izvoru. Iza HTTPS_PROXY postavi NODE_USE_ENV_PROXY=1.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imaIme } from '../../discovery/svijet/osobe.mjs';
import { svedi } from '../../discovery/svijet/pojmovi.mjs';
import { oblikovanje } from '../../discovery/svijet/pretrazi.mjs';
import { createFetcher } from '../source-watch/fetcher.mjs';
import { looksPersonal } from '../source-watch/extract.mjs';
import { createReader } from '../source-watch/reader.mjs';

const ODLOMAK = 280;
const ODLOMAKA = 24;
const NAJVISE = 8000;

/** Provjera posjetitelja koju je crawler procitao kao tekst; nema se sto presuditi. */
const PROVJERA = /request is being verified|just a moment|checking your browser|verify you are human/i;
export const jeProvjera = (tekst) => tekst.length < 3000 && PROVJERA.test(tekst);

const KONTAKT = /@|\b(?:tel|oib|jmbag|emšo|jmbg)\b/i;
const TITULA = /(?<!\p{L})(?:[Pp]rof|[Dd]oc|[Dd]r|[Mm]r|[Mm]ag)\.\s*(?:\p{Ll}+\.\s*)*\p{Lu}\p{L}+\s+\p{Lu}/u;
const NIZ_VELIKIH = /\p{Lu}\p{L}+(?:[\s,]+\p{Lu}\p{L}+)+/gu;
/** Osoba je ime i prezime velikim slovom: slovensko "ali" (ili) i glagol "ima" nisu imena, pa ne ruse odlomak. */
export const imenujeOsobu = (t, host = '') => KONTAKT.test(t) || TITULA.test(t)
  || (t.match(NIZ_VELIKIH) ?? []).some((n) => looksPersonal(n) || imaIme(n, host));

/** Sto `oblikovanje` ne broji jer sam ne dokazuje pravilo, a pregledavatelju ga pokazuje: opseg, jedinice, citiranje, prilozi. */
const TRAG = /terjedel|\boldal|hivatkoz|leutes|karakter|obseg|velikost|pisav|navajanj|navodenj|citat|naslovnic|naslovn[aeiou]* stran|koric|formata? a4|\d+ ?(?:cm|mm|pt|stran|str\b|kartic|znak)/;
const trag = (t) => oblikovanje(t).length + (TRAG.test(svedi(t)) ? 1 : 0);

/** Odlomci do ODLOMAK znakova, rezani na kraju recenice ili retka; odlomak s imenom osobe ispada cijeli. */
export function odlomci(tekst, host = '') {
  const van = [];
  for (const dio of tekst.split(/(?<=[.;:!?])\s+|\n+/).map((d) => d.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    for (let i = 0; i < dio.length; i += ODLOMAK) {
      const komad = dio.slice(i, i + ODLOMAK);
      if (imenujeOsobu(komad, host)) { van.push(null); continue; }
      if (van.at(-1) && van.at(-1).length + komad.length < ODLOMAK) van.push(`${van.pop()} ${komad}`); else van.push(komad);
    }
  }
  return van.filter(Boolean);
}

/** Pocetak i odlomci s najvise tragova izgleda, svaki sa susjedima, redom kojim stoje i najvise NAJVISE znakova. */
export function izdvoji(tekst, host) {
  const svi = odlomci(tekst, host);
  const najbolji = svi.map((t, i) => ({ i, n: trag(t) })).filter((x) => x.n).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, ODLOMAKA);
  const uzeti = new Set([0]);
  let znakova = svi[0]?.length ?? 0;
  for (const i of najbolji.flatMap((x) => [x.i, x.i + 1, x.i - 1])) {
    if (!svi[i] || uzeti.has(i) || znakova + svi[i].length > NAJVISE) continue;
    uzeti.add(i); znakova += svi[i].length;
  }
  return [...uzeti].sort((a, b) => a - b).map((i) => svi[i]).filter(Boolean);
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
  const zbroj = { nejasnih: red.length, procitano: 0, nedostupno: 0, provjera: 0, sken: 0 };
  let i = 0;
  const radnik = async () => {
    while (i < red.length) {
      const z = red[i++];
      if (z.sken) { zbroj.sken += 1; continue; }
      const got = await fetcher.get(z.url).catch(() => ({ kind: 'greska' }));
      const doc = got.kind === 'dohvaceno' ? (await reader.read({ input: got }).catch(() => ({}))).value : null;
      if (doc && jeProvjera(doc.text)) { zbroj.provjera += 1; continue; }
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
