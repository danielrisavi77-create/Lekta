/**
 * Jedna naredba za jednu zemlju, od nalaza pretrazivaca do javnih profila:
 *
 *   npm run svijet:zemlja -- <kod>                    sto zemlji nedostaje (izlaz 1 dok nije potpuna)
 *   npm run svijet:zemlja -- <kod> pripremi <krug...> mjeri krug prema oglednom popisu i slaze snopove za citanje
 *                                                     s --dopuna zemlja koja vec ima pravila cita i krug slabijeg odziva
 *   npm run svijet:zemlja -- <kod> slozi              odgovori citaca -> potvrda, samo ono sto slijedi iz citata
 *   npm run svijet:zemlja -- <kod> dovrsi             izvori, prijepisi, tekst, profili i projekcije
 *
 * `<krug>` je izlazna mapa pretrazivaca (upute.jsonl). Radne datoteke su u .harvest-cache/svijet/<kod>/ i ne commitaju se:
 * snop-*.txt cita model, a odgovor je odg-*.jsonl. Korak koji ne moze dati potpun rezultat staje i kaze zasto.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../../discovery/svijet/lanac.mjs';
import { stranicaUmjestoDokumenta } from '../../discovery/svijet/pravila.mjs';
import { greskeOblika } from '../../discovery/svijet/provjeri-potvrdu.mjs';
import { sha256 } from '../source-watch/extract.mjs';
import { createFetcher } from '../source-watch/fetcher.mjs';
import { jezikZemlje } from '../../discovery/svijet/jezik.mjs';
import { createOcr } from '../source-watch/ocr.mjs';
import { createReader } from '../source-watch/reader.mjs';
import { fileMightNamePerson } from '../source-watch/text.mjs';
import { dodaj, odlomci, odziv, zaCitanje, type Procitano } from './citanje.mts';
import { imaVrste, type Zapis } from './izvori.mts';

/** Ispod ovoga krug ne ide na citanje: prvi je krug Svicarske dao 5 zapisa, a dublji 29. */
const NAJMANJI_ODZIV = 0.8;
/** Samo dokumenti koji se otvaraju i sadrze barem dva konkretna podatka o oblikovanju. */
const OGLEDNIH = 10;
const ZNAKOVA_U_SNOPU = 60_000;
const RADNIKA = 12;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const [kod = '', korak, ...ostalo] = process.argv.slice(2);
const dopuna = ostalo.includes('--dopuna');
const krugovi = ostalo.filter((a) => a !== '--dopuna');
const put = (rel: string): string => join(ROOT, rel);
const json = <T,>(rel: string): T | null => (existsSync(put(rel)) ? JSON.parse(readFileSync(put(rel), 'utf8')) as T : null);
const spremi = (rel: string, x: unknown): void => writeFileSync(put(rel), `${JSON.stringify(x, null, 1)}\n`);
const RAD = `.harvest-cache/svijet/${kod}`;

interface Opis { kod: string; naziv: string; adresa?: string; ocr?: string[] }
interface Popis { ustanove: { naziv: string; sastavnice: { id: string; naziv: string }[] }[] }
interface Potvrda { zapisi: Zapis[] }
interface Nalaz { ustanova: string; url: string; naziv?: string; presuda: string }
interface Dokument extends Nalaz { datoteka: string; odlomci: string[]; sken?: boolean }

const opis = json<Opis[]>('discovery/svijet/zemlje.json')!.find((z) => z.kod === kod.toUpperCase());
const popis = json<Popis>(`discovery/svijet/ustanove/${kod}.json`);
const potvrdaPut = `discovery/svijet/potvrda/${kod}.json`;
/** Ogledni dokumenti: vlastiti popis i neovisno mjerilo druge provjere, ako ga zemlja ima. */
const neovisno = json<{ fakulteti: { id: string; upute?: { url: string }[] }[] }>(`discovery/svijet-provjera/mjerilo/${kod}.json`)?.fakulteti ?? [];
const ogledni = [
  ...(json<{ dokumenti: { id: string; url: string }[] }>(`discovery/svijet/mjerilo/${kod}.json`)?.dokumenti ?? []),
  ...neovisno.flatMap((f) => (f.upute ?? []).map((u) => ({ id: f.id, url: u.url }))),
].filter((d, i, svi) => svi.findIndex((x) => x.url === d.url) === i);

/** Sve sto zemlja mora imati; `prije` je potrebno vec za citanje, ostalo za objavu. */
function uvjeti(): { ime: string; ima: boolean; prije?: boolean }[] {
  const profili = json<Record<string, unknown>>('data/profiles/advisory-map.json') ?? {};
  return [
    { ime: 'opis u zemlje.json', ima: Boolean(opis), prije: true },
    { ime: 'jezici OCR-a (zemlje.json: ocr)', ima: Boolean(opis?.ocr?.length), prije: true },
    { ime: 'adresa javne stranice (zemlje.json: adresa)', ima: Boolean(opis?.adresa), prije: true },
    { ime: 'rijeci za vrste rada (izvori.mts: PO_ZEMLJI)', ima: imaVrste(kod), prije: true },
    { ime: `popis ustanova (ustanove/${kod}.json)`, ima: Boolean(popis?.ustanove.length), prije: true },
    { ime: `ogledni popis od barem ${OGLEDNIH} dokumenata (mjerilo/${kod}.json ili svijet-provjera)`, ima: ogledni.length >= OGLEDNIH, prije: true },
    { ime: `potvrdena pravila (${potvrdaPut})`, ima: Boolean(json<Potvrda>(potvrdaPut)?.zapisi.length) },
    { ime: 'profili', ima: Object.keys(profili).some((id) => id.startsWith(`${kod}-`)) || readFileSync(put('data/catalog/svijet-catalog.json'), 'utf8').includes(`"id": "${kod}-`) },
  ];
}

function trazi(samoPrije: boolean): void {
  const nema = uvjeti().filter((u) => !u.ima && (u.prije || !samoPrije));
  if (nema.length) throw new Error(`${kod}: nedostaje\n${nema.map((u) => `  - ${u.ime}`).join('\n')}`);
}

async function pripremi(): Promise<void> {
  trazi(true);
  if (!krugovi.length) throw new Error('navedi izlaznu mapu pretrazivaca');
  const nalazi = krugovi.flatMap((k) => readFileSync(join(k, 'upute.jsonl'), 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r) as Nalaz))
    .filter((n) => n.ustanova.startsWith(`${kod}-`));
  const mjera = odziv(ogledni, nalazi.map((n) => n.url));
  console.log(`odziv: ${mjera.nadeno}/${ogledni.length} poznatih dokumenata`);
  // Prvi krug mora biti dovoljno dubok; dopuna samo dodaje nove dokumente zemlji koja pravila vec ima.
  if (dopuna && !json<Potvrda>(potvrdaPut)?.zapisi.length) throw new Error(`${kod}: --dopuna trazi zemlju koja vec ima pravila`);
  if (!dopuna && mjera.nadeno < ogledni.length * NAJMANJI_ODZIV) throw new Error(`premalo za citanje, propusteno:\n${mjera.propusteno.map((u) => `  - ${u}`).join('\n')}`);

  const jedinice = new Set(popis!.ustanove.flatMap((u) => u.sastavnice.map((s) => s.id)));
  const poznato = new Set((json<Potvrda>(potvrdaPut)?.zapisi ?? []).flatMap((z) => z.dokumenti));
  const poslovi = [...new Map(nalazi.filter((n) => ['upute', 'mozda', 'sken'].includes(n.presuda) && jedinice.has(n.ustanova) && !poznato.has(n.url)
    && !fileMightNamePerson(n.url)).map((n) => [n.url, n])).values()];
  mkdirSync(put(`${RAD}/tekst`), { recursive: true });
  for (const f of readdirSync(put(RAD))) if (/^(?:snop|odg)-/.test(f)) rmSync(put(`${RAD}/${f}`));
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  const mreza = createFetcher({ jezik: jezikZemlje(kod), delayMs: 600, timeoutMs: 20_000, globalLimit: RADNIKA, budgetMs: 3_600_000, ...(proxy && { resolveHost: async () => [] }) });
  const ocr = createOcr({ lang: opis!.ocr![0], maxPages: 40, timeoutMs: 120_000 });
  const dokumenti = new Map<string, Dokument>();
  const nedostupno: string[] = [];
  let i = 0;
  const radnik = async (): Promise<void> => {
    const citac = createReader();
    while (i < poslovi.length) {
      const n = poslovi[i++]!;
      try {
        const got = await mreza.get(n.url);
        if (got.kind !== 'dohvaceno' || stranicaUmjestoDokumenta({ ...got, url: n.url })) { nedostupno.push(`${n.url}: ${got.reason ?? got.kind}`); continue; }
        const { value: doc } = await citac.read({ input: got, blokovi: true });
        const slike = doc?.scanned ? await ocr(got.bytes) : null;
        if (!doc || (doc.scanned && !slike)) { nedostupno.push(`${n.url}: necitljivo`); continue; }
        const dijelovi: { text: string; locator: string }[] = slike ? slike.pages.map((text: string, k: number) => ({ text, locator: `stranica ${k + 1}` })) : doc.blocks;
        const tekst = dijelovi.map((b) => `[${b.locator}] ${b.text}`).join('\n').normalize('NFKC');
        const datoteka = `${sha256(got.bytes).slice(0, 12)}.txt`;
        if (dokumenti.has(datoteka)) continue;
        writeFileSync(put(`${RAD}/tekst/${datoteka}`), tekst);
        dokumenti.set(datoteka, { ...n, datoteka, odlomci: odlomci(tekst), ...(slike && { sken: true }) });
      } catch (e) { nedostupno.push(`${n.url}: ${(e as Error).message.slice(0, 80)}`); }
    }
    citac.close();
  };
  await Promise.all(Array.from({ length: RADNIKA }, radnik));

  const cita = [...dokumenti.values()].filter(zaCitanje).sort((a, b) => a.ustanova.localeCompare(b.ustanova));
  let snop = ''; let broj = 0; let zadnja = '';
  const zapisi = (): void => { if (snop) writeFileSync(put(`${RAD}/snop-${broj += 1}.txt`), snop); snop = ''; };
  for (const d of cita) {
    // Ista ustanova ostaje u jednom snopu, da citac vidi sva godista iste upute.
    if (snop.length > ZNAKOVA_U_SNOPU && d.ustanova !== zadnja) zapisi();
    zadnja = d.ustanova;
    snop += `### ${d.ustanova} | ${d.naziv ?? ''}\nurl: ${d.url}\n${d.sken ? 'SKEN (OCR)\n' : ''}tekst: tekst/${d.datoteka}\n${d.odlomci.map((o) => `  * ${o.replace(/\[(?:odlomak|stranica) \d+\]/g, '|')}\n`).join('')}\n`;
  }
  zapisi();
  spremi(`${RAD}/dokumenti.json`, cita.map(({ url, sken }) => ({ url, ...(sken && { sken }) })));
  writeFileSync(put(`${RAD}/nedostupno.txt`), `${nedostupno.join('\n')}\n`);
  console.log(`procitano ${dokumenti.size}, za citanje ${cita.length} u ${broj} snopova (${RAD}/snop-*.txt), nedostupno ${nedostupno.length}. Uputa: scripts/svijet/UPUTA-CITANJE.md`);
}

function slozi(): void {
  trazi(true);
  const datoteke = existsSync(put(RAD)) ? readdirSync(put(RAD)) : [];
  const nema = datoteke.filter((f) => f.startsWith('snop-')).map((f) => f.replace(/^snop-(\d+)\.txt$/, 'odg-$1.jsonl')).filter((f) => !datoteke.includes(f));
  if (nema.length) throw new Error(`${kod}: nedostaje odgovor citaca ${nema.join(', ')}`);
  const sken = new Set((json<{ url: string; sken?: boolean }[]>(`${RAD}/dokumenti.json`) ?? []).filter((d) => d.sken).map((d) => d.url));
  const novi = datoteke.filter((f) => f.startsWith('odg-')).flatMap((f) => readFileSync(put(`${RAD}/${f}`), 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r) as Procitano))
    .map((n) => ({ ...n, sken: sken.has(n.url) }));
  const prije = json<Potvrda>(potvrdaPut);
  const { zapisi, odbijeno } = dodaj(prije?.zapisi ?? [], novi, popis!);
  const greske = greskeOblika(zapisi, new Set(popis!.ustanove.flatMap((u) => u.sastavnice.map((s) => s.id)))) as string[];
  if (greske.length) throw new Error(greske.join('\n'));
  spremi(potvrdaPut, { zemlja: kod, provjereno: new Date().toISOString().slice(0, 10), provjerio: 'agent, po izricitom nalogu vlasnika', nacin: 'svaki citat usporeden sa svjeze preuzetim dokumentom, skenovi procitani lokalnim OCR-om', ...prije, zapisi });
  console.log(`zapisa ${prije?.zapisi.length ?? 0} -> ${zapisi.length}, odbijeno ${odbijeno.length}\n${odbijeno.map((o) => `  - ${o}`).join('\n')}`);
}

/** Pokrene korak; greska prekida lanac jer iduci korak pretpostavlja potpun rezultat. */
function pokreni(naredba: string, argumenti: string[]): string {
  console.log(`== ${naredba} ${argumenti.join(' ')}`);
  const r = spawnSync(naredba, argumenti, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  const ispis = `${r.stdout}${r.stderr}`;
  console.log(ispis.trimEnd().split('\n').slice(-4).join('\n'));
  if (r.status !== 0) for (const l of ispis.split('\n').filter((x) => x.includes('GRESKA'))) console.log(l);
  if (r.status !== 0) throw new Error(`pao korak: ${naredba} ${argumenti.join(' ')}`);
  return ispis;
}

function dovrsi(): void {
  trazi(true);
  const alat = (ime: string, ...a: string[]): string => pokreni('npx', ['vite-node', `scripts/svijet/${ime}.mts`, ...a]);
  pokreni('npm', ['run', '-s', 'svijet:potvrda', '--', kod]);
  // Vrsta rada koju dokument ne ureduje ispada; zapis bez ijedne vrste ostaje i ispise se, da ga netko pogleda.
  const bez = new Map<string, Set<string>>();
  for (const m of alat('snimke', kod).matchAll(/- (\S+): citat za [a-z]+ \(([^)]+)\) nije nadjen/g)) bez.set(m[1]!, (bez.get(m[1]!) ?? new Set()).add(m[2]!));
  const p = json<Potvrda>(potvrdaPut)!;
  for (const z of p.zapisi) {
    const vrste = z.vrste.filter((v) => !bez.get(z.unos ?? '')?.has(v));
    if (vrste.length) z.vrste = vrste; else console.log(`  bez dokaza: ${z.unos} ${z.dokumenti[0]}`);
  }
  spremi(potvrdaPut, p);
  alat('prijepis', kod); alat('snimke', kod); alat('tekst'); alat('profili', kod);
  pokreni('node', ['scripts/regen-all.mjs', '--fast']);
  for (const s of ['claim-modality', 'drift-adjudicate', 'corpus:inventory', 'corpus:coverage', 'status', 'audit:scored-quotes']) pokreni('npm', ['run', '-s', s]);
  trazi(false);
}

try {
  if (!/^[a-z]{2}$/.test(kod)) throw new Error('koristenje: npm run svijet:zemlja -- <kod> [pripremi <krug...> | slozi | dovrsi]');
  if (!korak) {
    const u = uvjeti();
    console.log(u.map((x) => `${x.ima ? 'ima     ' : 'NEDOSTAJE'} ${x.ime}`).join('\n'));
    process.exitCode = u.every((x) => x.ima) ? 0 : 1;
  } else if (korak === 'pripremi') await pripremi();
  else if (korak === 'slozi') slozi();
  else if (korak === 'dovrsi') dovrsi();
  else throw new Error(`nepoznat korak ${korak}`);
  process.exit();
} catch (e) { console.error((e as Error).message); process.exit(1); }
