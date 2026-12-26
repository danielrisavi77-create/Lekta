#!/usr/bin/env node
/**
 * Slaze popis ustanova jedne zemlje bez rucnog upisivanja: node discovery/svijet/ustanove.mjs si sl
 *
 * Ustanove daje ROR (ror.org, otvoreni registar, CC0, bez kljuca), a sastavnice poveznice na stranicama samog
 * sveucilista. Izlaz je `ustanove/<kod>.json`. Postojeci popis se ne prepisuje bez `--prepisi`, jer moze biti
 * rucno provjeren; s `--usporedi` se samo ispise razlika.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { belongsTo, pageKey, siteOf } from '../../scripts/source-watch/core.mjs';
import { createFetcher, resolveUrl } from '../../scripts/source-watch/fetcher.mjs';
import { createReader } from '../../scripts/source-watch/reader.mjs';
import { POPIS, SASTAVNICA, svedi } from './pojmovi.mjs';

const [kod, jezik = 'en', ...opcije] = process.argv.slice(2);
if (!/^[a-z]{2}$/.test(kod ?? '')) { console.error('navedi dvoslovni kod zemlje i jezik, npr. si sl'); process.exit(1); }
const izlaz = new URL(`./ustanove/${kod}.json`, import.meta.url);
const postoji = existsSync(izlaz);
if (postoji && !opcije.includes('--prepisi') && !opcije.includes('--usporedi')) { console.error(`ustanove/${kod}.json vec postoji; --usporedi ili --prepisi`); process.exit(1); }

const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
const fetcher = createFetcher({ delayMs: 600, timeoutMs: 15_000, globalLimit: 24, budgetMs: 3 * 3_600_000, ...(proxy && { resolveHost: async () => [] }) });
const oznaka = (t) => svedi(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

async function izRegistra() {
  const sve = [];
  for (let str = 1; ; str += 1) {
    const got = await fetcher.get(`https://api.ror.org/v2/organizations?filter=country.country_code:${kod.toUpperCase()},types:education,status:active&page=${str}`);
    if (got.kind !== 'dohvaceno') throw new Error(`registar ustanova: ${got.reason ?? got.kind}`);
    const { number_of_results: broj, items } = JSON.parse(Buffer.from(got.bytes).toString('utf8'));
    sve.push(...items);
    if (!items.length || sve.length >= broj) break;
  }
  return sve.map((o) => ({
    ror: o.id, naziv: (o.names.find((n) => n.lang === jezik) ?? o.names.find((n) => n.types.includes('ror_display'))).value,
    web: o.links.find((l) => l.type === 'website')?.value ?? null,
  }));
}

const STRANICA = 60;
const VRIJEME_MS = 170_000;
const goli = (h) => h.replace(/^www\./, '');
const DRUSTVENE = /facebook|twitter|instagram|linkedin|youtube|google|(?:^|\.)x\.com|tiktok|wikipedia|microsoft|apple\.com|viber|t\.me/;
/** "Clanice", "Fakulteti", "Faculties": popis sam. Stranica jednog fakulteta: tek na njoj je cesto njegova adresa. */
const vaznost = (tekst, putanja) => {
  const t = svedi(tekst); const p = svedi(decodeURIComponent(putanja)).split('/').filter(Boolean).at(-1) ?? '';
  if (/^(?:\w+ )?(?:fakulteti|clanice|sastavnice|akademije|faculties|schools|colleges|facultades|facultes|fakultaten|wydzialy|fakulty|facolta|dipartimenti|departments)\b/.test(t) || /^(?:fakulteti|clanice|clanove|sastavnice|faculties|org-jedinica|schools)$/.test(p)) return 10;
  if (tekst.length < 110 && SASTAVNICA.test(t) && !/dekan|godisnj|vijest|izlozb|upis|natjecaj|konkurs|javna rasprava/.test(t)) return 8;
  return POPIS.test(`${t} ${p}`) ? 2 : 0;
};

async function sastavnice(u, reader) {
  const domaci = [siteOf(new URL(u.web).hostname)];
  const kandidati = new Map(); // domacin -> { web, naziv ili null }
  const red = [{ url: u.web, v: 99 }]; const videno = new Set([pageKey(u.web)]);
  let zapreka = null; let stranica = 0; let sigurno = false; const kraj = Date.now() + VRIJEME_MS;
  while (red.length && stranica < STRANICA && Date.now() < kraj) {
    red.sort((a, b) => b.v - a.v);
    const { url, v } = red.shift();
    let got = await fetcher.get(url);
    if (got.kind !== 'dohvaceno' && v === 99) {
      const w = new URL(url); const drugi = w.hostname.startsWith('www.') ? goli(w.hostname) : `www.${w.hostname}`;
      for (const x of [url.replace(/^http:/, 'https:'), url.replace(w.hostname, drugi).replace(/^http:/, 'https:')]) if (got.kind !== 'dohvaceno') got = await fetcher.get(x);
    }
    if (got.kind !== 'dohvaceno') { if (v === 99) zapreka = got.reason ?? got.kind; continue; }
    stranica += 1;
    const domacin = goli(new URL(got.url).hostname);
    if (v === 99) { domaci.push(siteOf(domacin)); sigurno = got.url.startsWith('https:'); }
    const doc = (await reader.read({ input: got })).value;
    for (const { href, text } of doc?.links ?? []) {
      let cilj = resolveUrl(href, got.url); if (!cilj || !/^https?:/.test(cilj)) continue;
      const x = new URL(cilj); const h = goli(x.hostname);
      if (h !== domacin) {
        const naziv = SASTAVNICA.test(svedi(text)) && text.length < 120 ? text.trim() : null;
        // Tudja domena vrijedi samo kad poveznica nosi ime sastavnice; poddomena sveucilista provjerava se naslovom.
        if (DRUSTVENE.test(h) || (!naziv && !belongsTo(h, domaci))) continue;
        if (!kandidati.get(h)?.naziv) kandidati.set(h, { web: `${sigurno && belongsTo(h, domaci) ? 'https:' : x.protocol}//${x.host}/`, naziv });
        continue;
      }
      if (sigurno) cilj = cilj.replace(/^http:/, 'https:');
      const w = vaznost(text, x.pathname);
      if (w && !videno.has(pageKey(cilj)) && !/\.(?:pdf|docx?|jpe?g|png|xlsx?)$/i.test(x.pathname)) { videno.add(pageKey(cilj)); red.push({ url: cilj, v: w }); }
    }
  }
  const potvrdene = [];
  await Promise.all([...kandidati].map(async ([h, k]) => {
    let { naziv } = k; let web = k.web;
    if (!naziv && Date.now() < kraj) {
      let got = await fetcher.get(web);
      if (got.kind !== 'dohvaceno') { const drugi = web.replace('//', '//www.'); if (!web.includes('//www.')) got = await fetcher.get(drugi); }
      const naslov = got.kind === 'dohvaceno' ? (await reader.read({ input: got })).value?.title ?? '' : '';
      if (SASTAVNICA.test(svedi(naslov))) { naziv = naslov.slice(0, 120); web = `${new URL(got.url).origin}/`; }
    }
    if (naziv) potvrdene.push({ id: `${u.id}-${h.split('.')[0]}`, naziv, web });
  }));
  return { sastavnice: potvrdene.sort((a, b) => a.id.localeCompare(b.id)), zapreka };
}

const popis = (await izRegistra()).filter((u) => u.web);
const citaci = Array.from({ length: 6 }, () => createReader());
let i = 0; const gotovo = [];
await Promise.all(Array.from({ length: 24 }, async (_, r) => {
  while (i < popis.length) {
    const mjesto = i++; const u = { ...popis[mjesto], id: `${kod}-${oznaka(popis[mjesto].naziv)}` };
    const { sastavnice: s, zapreka } = await sastavnice(u, citaci[r % 6]).catch((e) => ({ sastavnice: [], zapreka: String(e.message).slice(0, 100) }));
    // I samo sveuciliste ima pravila (zajednicki pravilnik), pa je uvijek jedna od jedinica.
    gotovo[mjesto] = { id: u.id, naziv: u.naziv, ror: u.ror, jezici: [...new Set([jezik, 'en'])], ...(zapreka && { zapreka }), sastavnice: [{ id: `${u.id}-sve`, naziv: u.naziv, web: u.web }, ...s] };
  }
}));
citaci.forEach((c) => c.close());
const domene = (u) => u.flatMap((x) => x.sastavnice.map((s) => new URL(s.web).hostname.replace(/^www\./, '')));
console.log(`${gotovo.length} ustanova, ${domene(gotovo).length} jedinica, nedostupno ${gotovo.filter((g) => g.zapreka).length}`);
if (opcije.includes('--usporedi') && postoji) {
  const nove = new Set(domene(gotovo)); const stare = [...new Set(domene(JSON.parse(readFileSync(izlaz, 'utf8')).ustanove))];
  console.log(`od ${stare.length} poznatih domena nadeno ${stare.filter((d) => nove.has(d)).length}; nema: ${stare.filter((d) => !nove.has(d)).join(' ')}`);
  console.log(`novih domena ${[...nove].filter((d) => !stare.includes(d)).length}: ${[...nove].filter((d) => !stare.includes(d)).slice(0, 40).join(' ')}`);
} else writeFileSync(izlaz, `${JSON.stringify({ zemlja: kod.toUpperCase(), izvor: 'ROR (CC0) i stranice ustanova', ustanove: gotovo }, null, 1)}\n`);
process.exit(0);
