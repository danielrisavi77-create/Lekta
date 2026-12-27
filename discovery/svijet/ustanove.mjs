#!/usr/bin/env node
/**
 * Slaze popis ustanova jedne zemlje bez rucnog upisivanja: node discovery/svijet/ustanove.mjs si sl
 *
 * Ustanove daje ROR (ror.org, otvoreni registar, CC0, bez kljuca), a sastavnice poveznice na stranicama samog
 * sveucilista. Izlaz je `ustanove/<kod>.json`. Postojeci popis se ne prepisuje bez `--prepisi`, jer moze biti
 * rucno provjeren; s `--usporedi` se samo ispise razlika, a `--dopuni` doda samo domene kojih na popisu
 * nema i postojece ne dira.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { belongsTo, decoded, pageKey, siteOf } from '../../scripts/source-watch/core.mjs';
import { createFetcher, resolveUrl } from '../../scripts/source-watch/fetcher.mjs';
import { createReader } from '../../scripts/source-watch/reader.mjs';
import { createPreglednik } from './preglednik.mjs';
import { ustanove as ustanoveIzRegistra, mozeBitiVisoko, nadredenaNaIstomWebu, nazivUstanove } from '../../scripts/svijet-crawler/registar.mjs';
import { jedanPoNazivu, oznaka, urediJedinice } from './jedinice.mjs';
import { POPIS, SASTAVNICA, svedi } from './pojmovi.mjs';

const [kod, jezik = 'en', ...opcije] = process.argv.slice(2);
if (!/^[a-z]{2}$/.test(kod ?? '')) { console.error('navedi dvoslovni kod zemlje i jezik, npr. si sl'); process.exit(1); }
const izlaz = new URL(`./ustanove/${kod}.json`, import.meta.url);
const postoji = existsSync(izlaz);
if (postoji && !opcije.includes('--prepisi') && !opcije.includes('--usporedi') && !opcije.includes('--dopuni') && !opcije.includes('--nedostupne')) { console.error(`ustanove/${kod}.json vec postoji; --usporedi, --dopuni ili --prepisi`); process.exit(1); }

/** Velika zemlja (Indija ima oko 2400 ustanova) trazi vise istodobnih ustanova; svaka i dalje ceka svoj razmak. */
const RADNIKA = Number(process.env.RADNIKA ?? 24);
const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
const fetcher = createFetcher({ delayMs: 600, timeoutMs: 15_000, globalLimit: RADNIKA, budgetMs: 6 * 3_600_000, ...(proxy && { resolveHost: async () => [] }) });

/** Registar cesto vodi na englesku podstranicu; pravilnici su na izvornoj naslovnici. */
const naslovnicaUstanove = (web) => { if (!web) return null; const u = new URL(web); return `https://${u.host.replace(/^(?:en|eng|english)\./, 'www.')}/`; };
async function izRegistra() {
  const prikaz = (o) => o.names.find((n) => n.types.includes('ror_display')).value;
  const sve = await ustanoveIzRegistra(kod.toUpperCase()); const poId = new Map(sve.map((o) => [o.id, o]));
  return sve.filter((o) => mozeBitiVisoko(o) && !nadredenaNaIstomWebu(o, poId)).map((o) => ({
    // Naziv na japanskom ne daje oznaku od slova a-z, pa se ona ondje slaze iz engleskog naziva u registru.
    slova: [nazivUstanove(o, jezik.split(',')), prikaz(o)].find((n) => n && oznaka(n).length > 3) ?? new URL(o.links[0]?.value ?? 'https://x/').hostname,
    ror: o.id, naziv: nazivUstanove(o, jezik.split(',')),
    web: naslovnicaUstanove(o.links.find((l) => l.type === 'website')?.value),
  })).sort((a, b) => a.ror.localeCompare(b.ror));
}

const STRANICA = 60;
const VRIJEME_MS = 170_000;
const goli = (h) => h.replace(/^www\./, '');
const DRUSTVENE = /facebook|twitter|instagram|linkedin|youtube|google|(?:^|\.)x\.com|tiktok|wikipedia|microsoft|apple\.com|viber|t\.me/;
/** "Clanice", "Fakulteti", "Faculties": popis sam. Stranica jednog fakulteta: tek na njoj je cesto njegova adresa. */
const vaznost = (tekst, putanja) => {
  const t = svedi(tekst); const p = svedi(decoded(putanja)).split('/').filter(Boolean).at(-1) ?? '';
  if (/^(?:\w+ )?(?:fakulteti|clanice|sastavnice|akademije|faculties|schools|colleges|facultades|facultes|fakultaten|wydzialy|fakulty|fakulteler|enstituler|faculdades|unidades academicas|facolta|dipartimenti|departments)\b/.test(t) || /^(?:fakulteti|clanice|clanove|sastavnice|faculties|org-jedinica|schools)$/.test(p)) return 10;
  if (tekst.length < 110 && SASTAVNICA.test(t) && !/dekan|godisnj|vijest|izlozb|upis|natjecaj|konkurs|javna rasprava/.test(t)) return 8;
  return POPIS.test(`${t} ${p}`) ? 2 : 0;
};

/** "Fakulteti i programi" je naslov izbornika; ime tada daje naslov same stranice. */
const ZBIRNO = /^(?:fakulteti|faculties|programi|programs|programmes)\b/;
/** Poveznica na fakultet u drugoj zemlji (partner, projekt) nije sastavnica. */
const strana = (h) => { const tld = h.split('.').at(-1); return ['edu', 'gov', 'mil'].includes(tld) || tld.length === 2 && tld !== kod && !['eu', 'me', 'co', 'io'].includes(tld); };

async function sastavnice(u, reader, tudje) {
  const domaci = [siteOf(new URL(u.web).hostname)];
  const kandidati = new Map(); // domacin -> { web, naziv ili null }
  const red = [{ url: u.web, v: 99 }]; const videno = new Set([pageKey(u.web)]);
  const naslovnica = new Set(); const podstranice = [];
  let zapreka = null; let stranica = 0; let sigurno = false; const kraj = Date.now() + VRIJEME_MS;
  while (red.length && stranica < STRANICA && Date.now() < kraj) {
    red.sort((a, b) => b.v - a.v);
    const { url, v, ime } = red.shift();
    let got = await fetcher.get(url);
    if (got.kind !== 'dohvaceno' && v === 99) {
      const w = new URL(url); const drugi = w.hostname.startsWith('www.') ? goli(w.hostname) : `www.${w.hostname}`;
      for (const x of [url.replace(/^http:/, 'https:'), url.replace(w.hostname, drugi).replace(/^http:/, 'https:'), `https://${drugi}/`, `http://${w.hostname}/`, `http://${drugi}/`]) if (got.kind !== 'dohvaceno') { got = await fetcher.get(x); if (got.kind === 'dohvaceno') u.web = x; }
    }
    if (got.kind !== 'dohvaceno') { if (v === 99) zapreka = got.reason ?? got.kind; continue; }
    stranica += 1;
    const domacin = goli(new URL(got.url).hostname);
    if (v === 99) { domaci.push(siteOf(domacin)); sigurno = got.url.startsWith('https:'); }
    let doc = (await reader.read({ input: got })).value;
    if (v === 99 && (doc?.links?.length ?? 0) < 8) doc = (await preglednik.read(got.url)) ?? doc;
    let vlastita = false;
    for (const { href, text } of doc?.links ?? []) {
      let cilj = resolveUrl(href, got.url); if (!cilj || !/^https?:/.test(cilj)) continue;
      const x = new URL(cilj); const h = goli(x.hostname);
      if (h !== domacin) {
        // Na stranici jednog fakulteta njegova je adresa cesto ispisana kao gola poveznica, bez naziva.
        const naziv = SASTAVNICA.test(svedi(text)) && !ZBIRNO.test(svedi(text)) && text.length < 120 ? text.trim() : belongsTo(h, domaci) && !naslovnica.has(h) && ime ? ime : null;
        if (v === 99) naslovnica.add(h);
        if (!belongsTo(h, domaci) && (strana(h) || belongsTo(h, [...tudje]))) continue;
        // Tudja domena vrijedi samo kad poveznica nosi ime sastavnice; poddomena sveucilista provjerava se naslovom.
        if (DRUSTVENE.test(h) || (!naziv && !belongsTo(h, domaci))) continue;
        if (naziv) vlastita = true;
        if (!kandidati.get(h)?.naziv) kandidati.set(h, { web: `${sigurno && belongsTo(h, domaci) ? 'https:' : x.protocol}//${x.host}/`, naziv });
        continue;
      }
      if (sigurno) cilj = cilj.replace(/^http:/, 'https:');
      const w = vaznost(text, x.pathname);
      if (w && !videno.has(pageKey(cilj)) && !/\.(?:pdf|docx?|jpe?g|png|xlsx?)$/i.test(x.pathname)) { videno.add(pageKey(cilj)); red.push({ url: cilj, v: w, ime: SASTAVNICA.test(svedi(text)) && text.length < 110 ? text.trim() : null }); }
    }
    // Fakultet bez vlastite domene zivi u mapi sveucilista ("/etf"); pretrazivac tada ostaje u toj mapi.
    const put = new URL(got.url).pathname.split('/').filter((x, n) => x && !(n === 1 && /^[a-z]{2}$/.test(x)));
    if (ime && !vlastita && put.length === 1 && !/\.\w+$/.test(put[0]) && /^(?:\w+ ){0,4}(?:fakultet|fakulta|fakultesi|wydzial|faculdade)(?:$| )/.test(svedi(ime)) && svedi(ime).split(' ').length < 8 && !podstranice.some((x) => x.web === got.url || x.naziv === ime)) podstranice.push({ naziv: ime, web: got.url });
  }
  const potvrdene = podstranice.map(({ naziv, web }) => ({ id: `${u.id}-${oznaka(new URL(web).pathname)}`, naziv, web, podstranica: true }));
  await Promise.all([...kandidati].map(async ([h, k]) => {
    let { naziv } = k; let web = k.web;
    // Domena izvan zemlje i izvan sveucilista (ljestvica, portal) mora se i sama predstaviti kao fakultet.
    if (!belongsTo(h, domaci) && !h.endsWith(`.${kod}`)) naziv = null;
    if (!naziv && Date.now() < kraj + 60_000) {
      let got = await fetcher.get(web);
      if (got.kind !== 'dohvaceno') { const drugi = web.replace('//', '//www.'); if (!web.includes('//www.')) got = await fetcher.get(drugi); }
      const naslov = got.kind === 'dohvaceno' ? (await reader.read({ input: got })).value?.title ?? '' : '';
      if (SASTAVNICA.test(svedi(naslov))) { naziv = naslov.slice(0, 120); web = `${new URL(got.url).origin}/`; }
    }
    if (naziv) potvrdene.push({ id: `${u.id}-${h.split('.')[0]}`, naziv, web });
  }));
  return { sastavnice: potvrdene.sort((a, b) => a.id.localeCompare(b.id)), zapreka };
}

const samoNedostupne = opcije.includes('--nedostupne');
const poznate = samoNedostupne ? new Map(JSON.parse(readFileSync(izlaz, 'utf8')).ustanove.map((u) => [u.ror, u])) : new Map();
const popis = (await izRegistra()).filter((u) => u.web);
const domena = (u) => siteOf(new URL(u.web).hostname.replace(/^www\./, ''));
const preglednik = createPreglednik({ istodobno: Number(process.env.PREGLEDNIKA ?? 2) });
const citaci = Array.from({ length: 6 }, () => createReader());
// Velika zemlja traje satima: uz `TIJEK=<datoteka.jsonl>` prekinut prolaz nastavlja od zadnje gotove ustanove.
const TIJEK = process.env.TIJEK;
const napravljeno = new Map(TIJEK && existsSync(TIJEK)
  ? readFileSync(TIJEK, 'utf8').split('\n').filter((l) => l.endsWith('}')).map((l) => JSON.parse(l)).map((x) => [x.ror, x]) : []);
let i = 0; const gotovo = [];
await Promise.all(Array.from({ length: RADNIKA }, async (_, r) => {
  while (i < popis.length) {
    const mjesto = i++; const u = { ...popis[mjesto], id: `${kod}-${oznaka(popis[mjesto].slova)}` };
    const staro = poznate.get(u.ror);
    if (samoNedostupne && staro && !staro.zapreka) { gotovo[mjesto] = staro; continue; }
    if (napravljeno.has(u.ror)) { gotovo[mjesto] = napravljeno.get(u.ror); continue; }
    const { sastavnice: s, zapreka } = await sastavnice(u, citaci[r % 6], new Set(popis.filter((x) => x.ror !== u.ror).map(domena))).catch((e) => ({ sastavnice: [], zapreka: String(e.message).slice(0, 100) }));
    // I samo sveuciliste ima pravila (zajednicki pravilnik), pa je uvijek jedna od jedinica.
    gotovo[mjesto] = { id: u.id, naziv: u.naziv, ror: u.ror, jezici: [...new Set([...jezik.split(','), 'en'])], ...(zapreka && { zapreka }), sastavnice: [{ id: `${u.id}-sve`, naziv: u.naziv, web: u.web }, ...s] };
    if (TIJEK) appendFileSync(TIJEK, `${JSON.stringify(gotovo[mjesto])}\n`);
  }
}));
citaci.forEach((c) => c.close());
await preglednik.close();
const domene = (u) => u.flatMap((x) => x.sastavnice.map((s) => new URL(s.web).hostname.replace(/^www\./, '')));
console.log(`${gotovo.length} ustanova, ${domene(gotovo).length} jedinica, nedostupno ${gotovo.filter((g) => g.zapreka).length}`);
if (opcije.includes('--usporedi') && postoji) {
  const nove = new Set(domene(gotovo)); const stare = [...new Set(domene(JSON.parse(readFileSync(izlaz, 'utf8')).ustanove))];
  console.log(`od ${stare.length} poznatih domena nadeno ${stare.filter((d) => nove.has(d)).length}; nema: ${stare.filter((d) => !nove.has(d)).join(' ')}`);
  console.log(`novih domena ${[...nove].filter((d) => !stare.includes(d)).length}: ${[...nove].filter((d) => !stare.includes(d)).slice(0, 40).join(' ')}`);
} else if (opcije.includes('--dopuni') && postoji) {
  const popisano = JSON.parse(readFileSync(izlaz, 'utf8')); const poznate = new Set(domene(popisano.ustanove));
  const domenaUstanove = (x) => siteOf(new URL(x.sastavnice[0].web).hostname.replace(/^www\./, ''));
  let dodano = 0;
  for (const g of gotovo) {
    const nove = g.sastavnice.filter((s) => !poznate.has(new URL(s.web).hostname.replace(/^www\./, '')));
    if (!nove.length) continue;
    for (const s of nove) poznate.add(new URL(s.web).hostname.replace(/^www\./, ''));
    const ista = popisano.ustanove.find((x) => x.sastavnice.some((s) => belongsTo(new URL(s.web).hostname, [domenaUstanove(g)])));
    if (ista) ista.sastavnice.push(...nove); else popisano.ustanove.push({ ...g, jezici: popisano.jezici ?? g.jezici, sastavnice: nove });
    dodano += nove.length;
  }
  popisano.ustanove = urediJedinice(popisano.ustanove);
  writeFileSync(izlaz, `${JSON.stringify(popisano, null, 1)}\n`);
  console.log(`dodano ${dodano} jedinica`);
} else writeFileSync(izlaz, `${JSON.stringify({ zemlja: kod.toUpperCase(), izvor: 'ROR (CC0) i stranice ustanova', ustanove: urediJedinice(jedanPoNazivu(gotovo)) }, null, 1)}\n`);
process.exit(0);
