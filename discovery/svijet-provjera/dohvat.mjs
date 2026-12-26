/**
 * Pristojan dohvat jedne adrese za mjerilo i provjeru tocnosti (robots.txt, najvise 1 zahtjev u sekundi po webu,
 * bez prijave; 401/403 se ne zaobilaze): node discovery/svijet-provjera/dohvat.mjs <url> [--veze] [--uzorak rijec]
 * Ispisuje JSON (sha kao u crawleru), pocetak teksta i po zelji poveznice. Nista ne sprema u repozitorij.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFetcher } from '../../scripts/source-watch/fetcher.mjs';
import { readDocument } from '../../scripts/source-watch/read.mjs';

// Kratak ispis: signali oblikovanja presude vise od teksta, a od poveznica samo one koje zvuce kao upute (stedi tokene).
const SIGNALI = { font: /font|times new|pisav|betűtípus|фонт/i, prored: /prored|razmak|razmik|sorköz|проред/i, margine: /margin|margó|rob(?:ovi|ov)|маргин/i, citiranje: /citir|navajanj|hivatkoz|цитир/i, naslovnica: /naslovn|címlap|насловн/i };
export const signali = (tekst) => Object.entries(SIGNALI).filter(([, r]) => r.test(tekst)).map(([k]) => k);

async function glavno([url, ...opcije]) {
  if (!url) throw new Error('node discovery/svijet-provjera/dohvat.mjs <url> [--veze] [--uzorak rijec]');

  // Razmak izmedju zasebnih pokretanja: biljeg po domacinu.
  const radna = join(tmpdir(), 'svijet-provjera');
  mkdirSync(radna, { recursive: true });
  const biljeg = join(radna, new URL(url).hostname);
  try { await new Promise((ok) => setTimeout(ok, Math.max(0, statSync(biljeg).mtimeMs + 1100 - Date.now()))); } catch { /* prvi zahtjev */ }

  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  const fetcher = createFetcher({ delayMs: 1100, timeoutMs: 30_000, ...(proxy && { resolveHost: async () => [] }) });
  const got = await fetcher.get(url);
  writeFileSync(biljeg, '');
  if (got.kind !== 'dohvaceno') { console.log(JSON.stringify({ url, kind: got.kind, reason: got.reason })); process.exit(0); }

  const bajtovi = Buffer.from(got.bytes);
  let tekst = ''; let naslov = ''; let veze = []; let sazmi = bajtovi;
  if (bajtovi.subarray(0, 4).toString() === '%PDF') {
    const put = join(radna, `${process.pid}.pdf`);
    writeFileSync(put, bajtovi);
    try { tekst = execFileSync('pdftotext', ['-q', '-l', '40', '-enc', 'UTF-8', put, '-'], { maxBuffer: 2 ** 26 }).toString(); } catch { tekst = ''; }
    rmSync(put);
  } else {
    const doc = await readDocument(got).catch((e) => { console.error(`citanje: ${e.message}`); return null; });
    tekst = doc?.text ?? ''; naslov = doc?.title ?? ''; veze = doc?.links ?? [];
    if (/html/.test(got.contentType)) sazmi = Buffer.from(tekst.split(/\s+/).filter(Boolean).join(' '));
  }
  const sha = createHash('sha256').update(sazmi).digest('hex').slice(0, 24);
  console.log(JSON.stringify({ url: got.url, kind: got.kind, tip: got.contentType, bajtova: bajtovi.length, sha, naslov, znakova: tekst.length }));
  const i = opcije.indexOf('--uzorak');
  const ravno = tekst.replace(/\s+/g, ' ');
  console.log(`signali: ${signali(ravno).join(', ') || 'nema'}`);
  console.log(ravno.slice(0, 300));
  const VRIJEDNE = /uput|uputstv|pravil|pravilnik|zavr|diplom|master|magist|doktor|disert|teza|thes|student|dokument|navodil|zaklju|obraz|szakdolg|útmutat|szabályz|követelm|hallgat|упут|правил|мастер|заврш|диплом|доктор/i;
  if (i >= 0) for (const m of [...ravno.matchAll(new RegExp(opcije[i + 1], 'gi'))].slice(0, 6)) console.log('..', ravno.slice(Math.max(0, m.index - 100), m.index + 200));
  if (opcije.includes('--veze')) for (const { href, text } of veze.filter((v) => VRIJEDNE.test(`${v.text} ${v.href}`)).slice(0, 40)) console.log(`${text.trim().slice(0, 60)} -> ${href}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await glavno(process.argv.slice(2));
