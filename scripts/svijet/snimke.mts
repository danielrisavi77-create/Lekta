/**
 * Nepromjenjive snimke sluzbenih dokumenata jedne zemlje u registru izvora.
 *
 *   npx vite-node scripts/svijet/snimke.mts ba
 *
 * Za svaki zapis potvrde redom preuzima dokumente dok svi citati nisu pronadjeni, i registrira samo
 * dokumente koji neki citat doista nose. Vec registriran URL se ne preuzima ponovno, pa je drugi
 * prolaz bez izmjene. Mreza se koristi SAMO ovdje; `profili.mts` radi iz registriranih snimki.
 */
import { jezikZemlje } from '../../discovery/svijet/jezik.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { USER_AGENT } from '../source-watch/fetcher.mjs';
import { toLatin } from '../../src/utils/cyrillic';
import { cjeline, nadiCitat, pokrivaVrstu, sha256, snimka, ucitajPotvrdu, vrstaDokumenta, type Izvor, type Zapis } from './izvori.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const zemlja = (process.argv[2] ?? '').toLowerCase();
if (!/^[a-z]{2}$/.test(zemlja)) throw new Error('koristenje: vite-node scripts/svijet/snimke.mts <zemlja, npr. ba>');

const { potvrda } = ucitajPotvrdu(ROOT, zemlja);
const registarPut = join(ROOT, 'data/sources/source-registry.json');
const registar = JSON.parse(readFileSync(registarPut, 'utf8')) as Izvor[];
const danas = new Date().toISOString().slice(0, 10);

const slug = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const datoteka = (url: string): string => {
  const zadnji = toLatin(decodeURIComponent(new URL(url).pathname)).split('/').filter((d) => /[a-z]{4}/i.test(d)).at(-1) ?? 'dokument';
  return zadnji.replace(/\.(pdf|docx?|dotx?)$/i, '').replace(/[-_+\s]+/g, ' ').trim();
};

/** Imena datoteka nemaju dijakritiku, a naslov vidi student. Samo korijeni bez dvosmislenosti. */
const DIJAKRITIKA: Readonly<Record<string, string>> = {
  sadrzajuizgledu: 'sadržaju, izgledu', sadrzaj: 'sadržaj', sadraj: 'sadržaj', zavrsn: 'završn', zavrn: 'završn', tehnick: 'tehničk',
  strucn: 'stručn', preciscen: 'prečišćen', specijalistick: 'specijalističk', prirucnik: 'priručnik', vodic: 'vodič', tehnicn: 'tehničn', zakljucn: 'zaključn', konacno: 'konačno', nacinu: 'načinu', skole: 'škole', skoli: 'školi', cetverogodisnj: 'četverogodišnj', uredjivanje: 'uređivanje',
};
const sDijakritikom = (tekst: string): string => tekst.normalize('NFC')
  .replace(/\bzavrs$| za damira$/i, '').trim()
  .replace(new RegExp(`\\b(${Object.keys(DIJAKRITIKA).join('|')})`, 'gi'), (m) => {
    const novo = DIJAKRITIKA[m.toLowerCase()];
    return m[0] === m[0].toLowerCase() ? novo : novo[0].toUpperCase() + novo.slice(1);
  });

/** Citljiv naslov iz imena datoteke; ime bez rijeci (GUID, sam broj) ne imenuje dokument. */
const nazivi = JSON.parse(readFileSync(join(ROOT, 'discovery/svijet/sluzbeni/nazivi.json'), 'utf8')) as Record<string, string>;
/** Mapa ili gumb na stranici, ne ime dokumenta. */
const BEZ_IMENA = /^(uploads?|files?|download( file)?|images?|category|categories|dokumenti?|documents?|media|rules|ne)$/i;
const pismo = (ime: string): string => (zemlja === 'mk' ? ime : toLatin(ime)).replace(/(\p{Ll}) - (\p{Ll})/gu, '$1-$2');

function naslov(z: Zapis, ime: string): string {
  const rijeci = ime.replace(/\.docx?$/i, '').replace(/\./g, ' ').replace(/([a-zčćđšž])([A-ZČĆĐŠŽ])/g, '$1 $2')
    .split(/\s+/).filter((r) => r && !/^\d{5,}$/.test(r));
  const guid = rijeci.filter((r) => /^[0-9a-f]{4,}$/i.test(r) && /\d/.test(r)).length >= 2;
  let tekst = guid || !rijeci.length || BEZ_IMENA.test(rijeci.join(' ')) ? 'službene upute' : rijeci.join(' ');
  if (tekst === tekst.toUpperCase()) tekst = tekst.toLowerCase();
  const ustanova = pismo(nazivi[z.ustanova] ?? z.ustanova);
  const jedinica = pismo(nazivi[z.jedinica] ?? z.jedinica);
  const tko = z.id.endsWith('-sve') || jedinica === ustanova ? ustanova : jedinica.includes(ustanova) ? jedinica : `${jedinica}, ${ustanova}`;
  return sDijakritikom(`${tko}: ${tekst[0].toUpperCase()}${tekst.slice(1)}`);
}

/** Sustavni certifikati i meducertifikati koje dio ustanova ne salje (discovery/svijet/lanac.mjs). */
const SUSTAV = [process.env.CURL_CA_BUNDLE, process.env.SSL_CERT_FILE, '/etc/ssl/certs/ca-certificates.crt'].find((p) => p && existsSync(p));
const KARIKE = join(ROOT, 'discovery/svijet/meducertifikati.pem');
const LANAC = join(mkdtempSync(join(tmpdir(), 'lanac-')), 'ca.pem');
if (SUSTAV) writeFileSync(LANAC, `${readFileSync(SUSTAV, 'utf8')}\n${existsSync(KARIKE) ? readFileSync(KARIKE, 'utf8') : ''}`);

/** curl jer postuje proxy i sustavne certifikate okoline; Nodeov fetch ne. */
function preuzmi(url: string, jezik: string): Uint8Array | null {
  try {
    return new Uint8Array(execFileSync('curl', ['-sSfL', '--compressed', '-A', USER_AGENT, '-H', `Accept-Language: ${jezik}`, ...(SUSTAV ? ['--cacert', LANAC] : []), '--max-time', '90', '--retry', '4', '--retry-all-errors', '--retry-delay', '5', url], { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
}

const SKEN = 'Skenirani PDF: citat je procitan sa slike. Boduje se tek kad se s njim slozi neovisan OCR (scripts/svijet/prijepis.mts, ocrTranscript).';

function noviIzvor(z: Zapis, url: string, bytes: Uint8Array, vrsta: string, note?: string): Izvor {
  const ime = datoteka(url);
  const osnova = `${zemlja}-${slug(ime)}`;
  const zauzet = registar.some((s) => s.id === osnova);
  const id = zauzet ? `${osnova}-${sha256(url).slice(0, 6)}` : osnova;
  const snapshotPath = `data/sources/svijet-${zemlja}/${id}.${vrsta}`;
  return {
    id,
    kind: /pravilnik/i.test(ime) ? 'pravilnik' : 'guidelines',
    title: naslov(z, ime),
    url,
    publisher: z.ustanova,
    fetchedAt: danas,
    snapshotPath,
    snapshotHash: sha256(bytes),
    validityClass: 'stable',
    lastChecked: danas,
    ...(note ? { note } : {}),
  };
}

let dodano = 0;
function registriraj(izvor: Izvor, bytes: Uint8Array): void {
  mkdirSync(join(ROOT, `data/sources/svijet-${zemlja}`), { recursive: true });
  writeFileSync(join(ROOT, izvor.snapshotPath), bytes);
  registar.push(izvor);
  dodano += 1;
}
const bezDokaza: string[] = [];
for (const z of potvrda.zapisi) {
  // Svaka vrsta rada trazi svoj dokaz, pa se dokument preuzima dok ijednom paru (pravilo, vrsta) fali.
  const trazi = new Map(Object.entries(z.pravila).flatMap(([k, p]) => z.vrste.map((v) => [`${k} (${v})`, { v, citat: p.citatPoVrsti?.[v] ?? p.citat }] as const)));
  const nadi = (url: string, dijelovi: string[]): boolean => {
    let pogodak = false;
    for (const [k, { v, citat }] of trazi) {
      if (pokrivaVrstu(v, url, dijelovi, zemlja) && nadiCitat(dijelovi, citat)) { trazi.delete(k); pogodak = true; }
    }
    return pogodak;
  };
  for (const url of z.dokumenti) {
    const poznat = registar.find((s) => s.url === url);
    if (poznat && existsSync(join(ROOT, poznat.snapshotPath))) nadi(url, (await snimka(ROOT, poznat)).dijelovi);
  }
  for (const url of z.dokumenti) {
    if (!trazi.size) break;
    if (registar.some((s) => s.url === url)) continue;
    let bytes = preuzmi(url, jezikZemlje(zemlja));
    const vrsta = bytes && vrstaDokumenta(bytes);
    if (!bytes || !vrsta) { bezDokaza.push(`${z.unos ?? z.id}: nije preuzeto ${url}`); continue; }
    let dijelovi: string[] = [];
    try { dijelovi = await cjeline(bytes, vrsta); } catch (e) { bezDokaza.push(`${z.unos ?? z.id}: ne moze se procitati ${url} (${(e as Error).message.slice(0, 80)})`); continue; }
    let ima = nadi(url, dijelovi);
    // Dvojezicna stranica: pravilo procitano s engleske inacice nema svoj citat na jeziku zemlje.
    if (!ima && /^html?$/.test(vrsta)) {
      const engleska = preuzmi(url, 'en');
      const vrstaEngleske = engleska && vrstaDokumenta(engleska);
      const dijeloviEngleske = engleska && vrstaEngleske === vrsta ? await cjeline(engleska, vrsta).catch(() => []) : [];
      if (engleska && nadi(url, dijeloviEngleske)) { bytes = engleska; ima = true; }
    }
    if (ima) registriraj(noviIzvor(z, url, bytes, vrsta), bytes);
    else if (z.sken || !dijelovi.join('').trim()) registriraj(noviIzvor(z, url, bytes, vrsta, SKEN), bytes);
  }
  for (const k of trazi.keys()) bezDokaza.push(`${z.unos ?? z.id}: citat za ${k} nije nadjen ni u jednom dokumentu`);
}
let preimenovano = 0;
for (const s of registar.filter((x) => x.id.startsWith(`${zemlja}-`))) {
  const z = potvrda.zapisi.find((x) => x.dokumenti.includes(s.url));
  const title = z ? naslov(z, datoteka(s.url)) : s.title;
  if (title !== s.title) { s.title = title; preimenovano += 1; }
}
if (dodano || preimenovano) {
  // Zemlje i prijepisi skenova smiju teci istodobno: u svjez registar ulazi samo ono sto je ovaj prolaz promijenio.
  const svjez = JSON.parse(readFileSync(registarPut, 'utf8')) as Izvor[];
  const naslovi = new Map(registar.filter((x) => x.id.startsWith(`${zemlja}-`)).map((x) => [x.id, x.title]));
  for (const s of svjez) s.title = naslovi.get(s.id) ?? s.title;
  const ima = new Set(svjez.map((s) => s.id));
  writeFileSync(registarPut, `${JSON.stringify([...svjez, ...registar.filter((s) => !ima.has(s.id))], null, 2)}\n`);
}
console.log(`snimke ${zemlja}: dodano ${dodano}, bez dokaza ${bezDokaza.length}`);
for (const r of bezDokaza) console.log(`  - ${r}`);
