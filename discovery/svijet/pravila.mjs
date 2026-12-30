/**
 * Pravila oblikovanja iz dokumenata koje je nasao pretrazivac: npm run svijet:pravila -- <kod zemlje> [--samo id,id]
 *
 * Svaki dokument iz nalazi/<kod>.json dohvati se ponovno, sken se procita lokalnim citacem (tesseract), a
 * `izvuciPravila` izvuce vrijednosti s doslovnim citatom. Ishod je pravila/<kod>.json: prijedlozi koje potvrduje
 * agent uz isti citat. Dok nisu potvrdeni, ne boduju se i ne idu u profile. Dokument s istim otiskom kao prosli put ne cita se ponovno.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sha256 } from '../../scripts/source-watch/extract.mjs';
import { createFetcher } from '../../scripts/source-watch/fetcher.mjs';
import { jezikZemlje } from './jezik.mjs';
import { createOcr } from '../../scripts/source-watch/ocr.mjs';
import { createReader } from '../../scripts/source-watch/reader.mjs';
import { izvuciPravila } from './izvuci.mjs';
import './lanac.mjs';
import { izPredloska } from './predlozak.mjs';

const MAPA = dirname(fileURLToPath(import.meta.url));
/** Povecaj kad se promijeni nacin izvlacenja: tada se i nepromijenjeni dokumenti citaju ponovno. */
export const INACICA = 5;
const RJECNIK = { hr: 'hrv', bs: 'bos', sr: 'srp+srp_latn', cnr: 'srp_latn+srp', sl: 'slv', mk: 'mkd', sq: 'sqi', ja: 'jpn', cs: 'ces', tr: 'tur', pt: 'por', pl: 'pol', en: 'eng' };
const STRANICA_SKENA = 40;
const RADNIKA = 12;

/**
 * Zastita od robota uz odgovor 200 salje stranicu "One moment, please..." umjesto dokumenta. To nije dokument
 * bez pravila nego nedostupan dokument; bez ove provjere novi bi krug izbrisao vec poznate vrijednosti.
 */
export function stranicaUmjestoDokumenta({ url, contentType, bytes }) {
  if (!/html/i.test(contentType ?? '')) return false;
  if (/\.(?:pdf|docx?|odt|rtf)$/i.test(new URL(url).pathname)) return true;
  return /<title>\s*(?:one moment|just a moment|attention required|checking your browser)/i.test(Buffer.from(bytes.subarray(0, 20_000)).toString('latin1'));
}

const jeZip = (b) => b[0] === 0x50 && b[1] === 0x4b;

/** Jedan dokument: { pravila, sporno } uz oznaku kako je procitan, ili zapreka. */
export async function procitajDokument(got, jezik, { reader, citacSkena }) {
  const { value: doc, reason } = await reader.read({ input: got, blokovi: true });
  if (!doc) return { zapreka: reason ?? 'nečitljivo' };
  if (!doc.scanned) return { ...izvuciPravila(doc.blocks), ...(jeZip(got.bytes) && { izPredloska: izPredloska(got.bytes) }) };
  const sken = await citacSkena(jezik)(got.bytes);
  if (!sken) return { sken: true, zapreka: 'sken se ne može pročitati' };
  return { sken: true, ...(sken.cut && { procitano: `prvih ${sken.pages.length} stranica` }), ...izvuciPravila(sken.pages.map((text, i) => ({ text, locator: `stranica ${i + 1}` }))) };
}

async function main() {
  const [kod, ...rest] = process.argv.slice(2);
  const staza = (mapa) => join(MAPA, mapa, `${kod}.json`);
  if (!/^[a-z]{2}$/.test(kod ?? '') || !existsSync(staza('nalazi'))) throw new Error('navedi zemlju za koju postoji nalazi/<kod>.json, npr. ba');
  const samo = rest[0] === '--samo' ? rest[1].split(',') : null;
  const jezici = new Map(JSON.parse(readFileSync(staza('ustanove'), 'utf8')).ustanove.flatMap((u) => u.sastavnice.map((s) => [s.id, u.jezici[0]])));
  const { zemlja, nalazi } = JSON.parse(readFileSync(staza('nalazi'), 'utf8'));
  const prije = existsSync(staza('pravila')) ? JSON.parse(readFileSync(staza('pravila'), 'utf8')) : { inacica: 0, dokumenti: [] };
  const kljuc = (d) => `${d.id} ${d.url}`;
  const staro = new Map(prije.dokumenti.map((d) => [kljuc(d), d]));
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  const fetcher = createFetcher({ jezik: jezikZemlje(kod), delayMs: 600, timeoutMs: 20_000, globalLimit: RADNIKA, budgetMs: 3_600_000, ...(proxy && { resolveHost: async () => [] }) });
  const skenovi = new Map();
  const citacSkena = (jezik) => skenovi.get(jezik) ?? skenovi.set(jezik, createOcr({ lang: RJECNIK[jezik] ?? 'eng', maxPages: STRANICA_SKENA, timeoutMs: 120_000 })).get(jezik);

  const poslovi = nalazi.flatMap((n) => n.dokumenti.map((d) => ({ id: n.id, naziv: n.naziv, url: d.url, naslov: d.naslov })));
  const novo = new Map();
  let i = 0;
  const spremi = () => {
    const dokumenti = poslovi.map((d) => novo.get(kljuc(d)) ?? staro.get(kljuc(d))).filter(Boolean);
    mkdirSync(join(MAPA, 'pravila'), { recursive: true });
    writeFileSync(staza('pravila'), `${JSON.stringify({ zemlja, inacica: INACICA, dokumenti }, null, 1)}\n`);
    return dokumenti;
  };
  const radnik = async () => {
    const reader = createReader();
    while (i < poslovi.length) {
      const d = poslovi[i++];
      if (samo && !samo.includes(d.id)) continue;
      const got = await fetcher.get(d.url);
      // Privremeno nedostupan dokument zadrzava ono sto je o njemu vec poznato.
      if (got.kind === 'nestalo') { novo.set(kljuc(d), { ...(staro.get(kljuc(d)) ?? { ...d, sha256: null }), nestalo: true }); continue; }
      if (got.kind !== 'dohvaceno') { if (!staro.has(kljuc(d))) novo.set(kljuc(d), { ...d, sha256: null, zapreka: got.reason ?? got.kind }); continue; }
      if (stranicaUmjestoDokumenta({ ...got, url: d.url })) { if (!staro.has(kljuc(d))) novo.set(kljuc(d), { ...d, sha256: null, zapreka: 'poslužitelj šalje stranicu za provjeru posjetitelja' }); continue; }
      const otisak = sha256(got.bytes); const isti = staro.get(kljuc(d));
      if (isti?.sha256 === otisak && prije.inacica === INACICA && !isti.zapreka && !isti.nestalo && (!jeZip(got.bytes) || isti.izPredloska !== undefined)) continue;
      novo.set(kljuc(d), { ...d, sha256: otisak, ...await procitajDokument(got, jezici.get(d.id), { reader, citacSkena }).catch((e) => ({ zapreka: String(e.message).slice(0, 120) })) });
      spremi();
    }
    reader.close();
  };
  await Promise.all(Array.from({ length: RADNIKA }, radnik));
  const sve = spremi();
  const broj = (f) => new Set(sve.filter(f).map((d) => d.id)).size;
  const ima = (d) => Object.keys(d.pravila ?? {}).length;
  console.log(JSON.stringify({ dokumenata: sve.length, procitano: novo.size, ustanovaSaVrijednoscu: broj((d) => ima(d) > 0), ustanovaSTriIliVise: broj((d) => ima(d) >= 3), sporno: broj((d) => Object.keys(d.sporno ?? {}).length > 0), skenova: sve.filter((d) => d.sken).length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
