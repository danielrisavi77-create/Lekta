/**
 * Zamjenjuje preuzete sluzbene dokumente njihovim tekstom (odluka vlasnika 27. 12. 2026.).
 *
 *   npx vite-node scripts/svijet/tekst.mts        (poslije snimke.mts i prijepis.mts, prije profili.mts; bez mreze)
 *
 * U repozitoriju ostaju tekst po stranicama ili odlomcima, poveznica na original i sha256 originala. Citat
 * se provjerava u tekstu, a tjedna provjera izvora po otisku vidi je li se original na webu promijenio.
 * Sken bez potvrdjenog prijepisa nema tekst; ispise se i ostaje datoteka dok ga prijepis.mts ne procita.
 */
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jeTekst, putPrijepisa, sha256, slozenTekst, snimka, type Izvor } from './izvori.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const registarPut = join(ROOT, 'data/sources/source-registry.json');
const registar = JSON.parse(readFileSync(registarPut, 'utf8')) as Izvor[];
let zamijenjeno = 0;
let prije = 0;
let poslije = 0;
for (const izvor of registar) {
  if (!izvor.snapshotPath?.startsWith('data/sources/svijet-') || jeTekst(izvor.snapshotPath)) continue;
  const stari = join(ROOT, izvor.snapshotPath);
  const { dijelovi, vrsta, hash } = await snimka(ROOT, izvor);
  if (hash !== izvor.snapshotHash) throw new Error(`snimka ${izvor.id} ne odgovara sha256 iz registra`);
  if (!vrsta || !dijelovi.join('').trim()) { console.log(`  - ${izvor.id}: nema teksta, ceka prijepis`); continue; }
  const tekst = slozenTekst(dijelovi);
  const novi = izvor.snapshotPath.replace(/\.[a-z]+$/i, '.txt');
  prije += statSync(stari).size;
  poslije += Buffer.byteLength(tekst);
  writeFileSync(join(ROOT, novi), tekst);
  rmSync(stari);
  const prijepis = join(ROOT, putPrijepisa(izvor.snapshotPath));
  if (vrsta === 'pdf' && existsSync(prijepis)) rmSync(prijepis);
  Object.assign(izvor, { snapshotPath: novi, snapshotHash: sha256(tekst), original: { type: vrsta, hash } });
  if (izvor.ocrTranscript) izvor.ocrTranscript.textHash = izvor.snapshotHash;
  zamijenjeno += 1;
}
if (zamijenjeno) writeFileSync(registarPut, `${JSON.stringify(registar, null, 2)}\n`);
console.log(`tekst umjesto datoteke: ${zamijenjeno} dokumenata, ${(prije / 1e6).toFixed(1)} MB -> ${(poslije / 1e6).toFixed(1)} MB`);
