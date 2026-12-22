#!/usr/bin/env node
// scripts/check-billing-mode.mjs
//
// PAKET I POSLUZITELJ MORAJU BITI U ISTOM NACINU NAPLATE (odluka vlasnika 2026-12-22: kad naplata krene,
// besplatnog popravka nema ni za koga).
//
// Prodaju pali `checkoutEndpoint` u paketu, a besplatan popravak gasi Edge tajna REPAIR_FREE_MODE. Dvije su
// sklopke na dva mjesta, pa se jedna moze zaboraviti. Ova provjera cita OBJE sa stvarnog stanja: paket iz
// `dist/`, a posluzitelj iz javnog `health` (polje `billing`). Pokrece se PRIJE objave klijenta, pa krivi par ne
// izadje van. Posluzitelj ima i vlastitu branu: create-checkout uz REPAIR_FREE_MODE=true odbija prodaju.
//
//   node scripts/check-billing-mode.mjs --dist dist --functions https://<ref>.supabase.co/functions/v1
//
// Izlaz: 0 u redu, 1 nesklad, 2 posluzitelj se ne moze procitati ili je uporaba kriva.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { shippedCapabilities } from './deploy-gate-shipped-config.mjs';

/** Tekst koji vrijedi samo dok je popravak besplatan; uz naplatu bi bio netocno obecanje. */
const BETA_TEXT = /besplatn\p{L}*\s+bet\p{L}*|tijekom\s+bete/iu;

/** Stranice (putanja -> HTML) koje jos govore o besplatnoj beti. */
export function betaPages(pages) {
  return Object.entries(pages).filter(([, html]) => BETA_TEXT.test(html)).map(([name]) => name).sort();
}

/**
 * @param shipped rezultat shippedCapabilities nad paketom
 * @param billing `health.billing`, ili null kad ga posluzitelj ne nosi (funkcija starija od ovog polja)
 * @param beta popis iz betaPages
 */
export function billingModeProblems({ shipped, billing, beta = [] }) {
  const problems = [];
  if (!shipped.commerce) {
    if (billing?.repair === 'paid') {
      problems.push('posluzitelj trazi placeno pravo za popravak (REPAIR_FREE_MODE nije true), a paket nista ne prodaje: popravak ne bi mogao dobiti nitko');
    }
    return problems;
  }
  if (!billing) problems.push('paket prodaje, a health ne javlja nacin naplate: objavi health iz istog commita');
  else if (billing.repair !== 'paid') problems.push('paket prodaje, a popravak je jos besplatan za sve: ukloni Edge tajnu REPAIR_FREE_MODE');
  else if (billing.checkout !== 'open') problems.push('paket prodaje, a posluzitelj nema sve Stripe tajne (STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET)');
  if (!shipped.repair) problems.push('paket prodaje, a repairEndpoint je prazan: placeni popravak se nema gdje izvrsiti');
  // Podnozje je zajednicko, pa isti tekst nosi nekoliko stotina stranica: prvo stranice u korijenu, uz broj ostalih.
  const listed = [...beta].sort((a, b) => a.split('/').length - b.split('/').length).slice(0, 15);
  if (beta.length) problems.push(`paket prodaje, a ${beta.length} stranica jos obecava besplatnu betu: ${listed.join(', ')}${beta.length > listed.length ? ' i jos ' + (beta.length - listed.length) : ''}`);
  return problems;
}

function filesUnder(dir, ext) {
  return fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(ext));
}

/** Paket iz `dist/`: sposobnosti iz svih JS datoteka i popis stranica s tekstom bete. */
export function readDist(dist) {
  const read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');
  const js = filesUnder(dist, '.js');
  if (js.length === 0) throw new Error(`${dist} nema nijednu JS datoteku; pokreni nakon builda`);
  const pages = Object.fromEntries(filesUnder(dist, '.html').map((f) => [f.replaceAll('\\', '/'), read(f)]));
  return { shipped: shippedCapabilities(js.map(read)), beta: betaPages(pages) };
}

/** `health.billing`; null kad polja nema. Nedostupan ili neispravan odgovor BACA: nepoznato nije zeleno. */
export async function readBilling(functions, fetchImpl = fetch) {
  const res = await fetchImpl(`${functions.replace(/\/+$/, '')}/health`, { signal: AbortSignal.timeout(15_000) });
  const body = await res.json();
  if (body?.service !== 'lekta') throw new Error(`health: neocekivan odgovor (HTTP ${res.status})`);
  return body.billing ?? null;
}

const ATTEMPTS = 5;
const PAUSE_MS = 5_000;

/**
 * Odmah nakon deploya jos moze odgovoriti stara funkcija ili mreza zakazati, pa se i odgovor bez `billing` i pad
 * citaju ponovno. Zadnji pokusaj presudjuje: ostane li polje prazno vraca null, ostane li pad, baca.
 */
export async function readBillingWithRetry(functions, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const billing = await readBilling(functions, fetchImpl);
      if (billing || attempt >= ATTEMPTS) return billing;
    } catch (e) {
      if (attempt >= ATTEMPTS) throw e;
    }
    await sleep(PAUSE_MS);
  }
}

export async function main(argv, { fetchImpl = fetch, sleep, log = console.log, error = console.error } = {}) {
  const arg = (name) => { const i = argv.indexOf(name); return i < 0 ? '' : String(argv[i + 1] ?? ''); };
  const dist = arg('--dist');
  const functions = arg('--functions');
  if (!dist || !functions) {
    error('uporaba: node scripts/check-billing-mode.mjs --dist dist --functions <url funkcija>');
    return 2;
  }
  try {
    const { shipped, beta } = readDist(dist);
    const billing = await readBillingWithRetry(functions, { fetchImpl, sleep });
    const problems = billingModeProblems({ shipped, billing, beta });
    if (problems.length) {
      for (const p of problems) error(`[billing-mode] NESKLAD: ${p}`);
      return 1;
    }
    log(`[billing-mode] OK: paket ${shipped.commerce ? 'prodaje' : 'ne prodaje'}, posluzitelj ${billing ? billing.repair : 'NE JAVLJA nacin (stariji health)'}`);
    return 0;
  } catch (e) {
    error(`[billing-mode] NE ZNAM: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
