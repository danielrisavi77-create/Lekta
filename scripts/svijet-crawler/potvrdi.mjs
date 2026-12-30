/**
 * Potvrda uputa bez covjeka: agent uz svaku uputu da doslovan navod pravila, a skripta ga ponovno trazi u izvoru.
 *
 *   node scripts/svijet-crawler/potvrdi.mjs <nalazi.json> <potvrda.json>
 *
 * `nalazi.json` je niz `{ url, navod, ... }`. Uputa je potvrdena samo kad se dokument danas moze dohvatiti i navod u njemu
 * doslovno stoji. Prazan ili prekratak navod nije dokaz. Potvrda znaci "ovo je sluzbena uputa", a ne bodovano pravilo:
 * ono i dalje trazi snimku i citat (docs/decisions/2026-12-27-potvrda-bez-covjeka.md).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../../discovery/svijet/lanac.mjs';
import { stranicaUmjestoDokumenta } from '../../discovery/svijet/pravila.mjs';
import { svediCitat } from '../../discovery/svijet/provjeri-potvrdu.mjs';
import { sha256 } from '../source-watch/extract.mjs';
import { createFetcher } from '../source-watch/fetcher.mjs';
import { createReader } from '../source-watch/reader.mjs';

const NAJKRACI = 15;
const slova = (s) => svediCitat(s).replace(/[^\p{L}\p{N}]/gu, '');

/** `potvrdeno`, `bez navoda` ili `navoda nema`. Interpunkcija se smije razlikovati, slova i brojke ne. */
export function presudiNavod(navod, tekst) {
  const n = slova(navod ?? '');
  if (n.length < NAJKRACI) return 'bez navoda';
  return slova(tekst).includes(n) ? 'potvrdeno' : 'navoda nema';
}

async function main() {
  const [ulaz, izlaz] = process.argv.slice(2);
  if (!ulaz || !izlaz) throw new Error('navedi <nalazi.json> <potvrda.json>');
  const nalazi = JSON.parse(readFileSync(ulaz, 'utf8'));
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  const fetcher = createFetcher({ delayMs: 300, timeoutMs: 30_000, globalLimit: 24, ...(proxy && { resolveHost: async () => [] }) });
  const van = new Array(nalazi.length); let i = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    const reader = createReader({ timeoutMs: 60_000 });
    while (i < nalazi.length) {
      const k = i++; const z = nalazi[k]; let ishod = { stanje: 'nedostupno' };
      for (let p = 0; p < 3 && ishod.stanje === 'nedostupno'; p += 1) {
        if (p) await new Promise((ok) => setTimeout(ok, 6000));
        const got = await fetcher.get(z.url);
        if (got.kind !== 'dohvaceno' || stranicaUmjestoDokumenta({ ...got, url: z.url })) continue;
        const { value: d } = await reader.read({ input: got, blokovi: true });
        if (d) ishod = { stanje: presudiNavod(z.navod, d.blocks ? d.blocks.map((b) => b.text).join(' ') : d.text), sha256: sha256(got.bytes) };
      }
      van[k] = { ...z, ...ishod };
    }
    reader.close();
  }));
  writeFileSync(izlaz, `${JSON.stringify(van, null, 1)}\n`);
  const zbroj = {}; for (const v of van) zbroj[v.stanje] = (zbroj[v.stanje] ?? 0) + 1;
  console.log(JSON.stringify(zbroj));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(() => process.exit(), (e) => { console.error(e.message); process.exit(1); });
