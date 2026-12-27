/**
 * Cita skenirane upute koje je crawler oznacio s `sken`, nakon obilaska:
 *
 *   node scripts/svijet-crawler/ocr.mjs <mapa izlaza> <sjeme.jsonl> [--zapamceno <ocr.jsonl>] [--rok <sekundi>]
 *
 * U `<mapa izlaza>/ocr.jsonl` idu samo adresa, otisak i presuda, nikad tekst dokumenta. Presuda `upute` procitana je
 * OCR-om i trazi ljudsku potvrdu. Dohvat (robots.txt, razmak, granice) isti je kao u scripts/source-watch.
 * Iza HTTPS_PROXY postavi NODE_USE_ENV_PROXY=1. Trazi `pdftoppm` i `tesseract` s jezicima ustanova.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { decoded } from '../source-watch/core.mjs';
import { sha256 } from '../source-watch/extract.mjs';
import { createFetcher } from '../source-watch/fetcher.mjs';
import { createOcr } from '../source-watch/ocr.mjs';
import { documentFormat } from '../source-watch/read.mjs';
import { jePravilo, sastaviPojmove, svedi } from '../../discovery/svijet/pojmovi.mjs';
import { imaPravila, oblikovanje } from '../../discovery/svijet/pretrazi.mjs';

const run = promisify(execFile);
const STRANICA = 6;
/** Pravilnici s prilozima oblikovanje navode tek iza clanaka; kad prvih nekoliko stranica ne presudi, cita se dalje. */
const NAJVISE_STRANICA = 30;
const DOKUMENT_MS = 240_000;
const ROK_S = 1500;
/** Jezik iz sjemena -> tesseractovi rjecnici. */
export const TESSERACT = {
  hr: ['hrv'], sl: ['slv'], sr: ['srp', 'srp_latn'], cnr: ['srp_latn', 'srp'], bs: ['bos'], hu: ['hun'], mk: ['mkd'], sq: ['sqi'],
  de: ['deu'], en: ['eng'], fr: ['fra'], es: ['spa'], pt: ['por'], it: ['ita'], pl: ['pol'], cs: ['ces'], tr: ['tur'], uk: ['ukr'],
  id: ['ind'], ja: ['jpn'], zh: ['chi_sim'],
};
/** Samo ovo se pamti: kvar mreze, rok ili jezik koji fali pokusavaju se ponovno u iducem krugu. */
const PROCITANO = new Set(['upute', 'mozda', 'ne', 'necitljivo', 'nije-pdf']);

export const popisJezika = (jezik) => String(jezik ?? '').split(',').map((j) => j.trim()).filter(Boolean);

/** `lang` za tesseract (prazno = ne citati) i razlog za rjecnike koji nisu instalirani; tudji jezik se ne podmece. */
export function jeziciOcr(jezik, instalirani) {
  const trazeni = [...new Set(popisJezika(jezik).flatMap((j) => TESSERACT[j] ?? [`?${j}`]))];
  const fali = trazeni.filter((k) => !instalirani.has(k));
  const lang = trazeni.filter((k) => instalirani.has(k)).join('+');
  const razlog = !trazeni.length ? 'nema jezika u sjemenu' : fali.length ? `tesseract nema jezik ${fali.join(', ')}` : null;
  return { lang, razlog };
}

/** Sto kaze procitani tekst. Naziv iz poveznice ili pocetak dokumenta mora govoriti o pravilima za rad. */
export function presudi(tekst, { naziv = '', url = '', jezik }) {
  const znakova = tekst.replace(/\s/g, '').length;
  if (znakova < 200) return { presuda: 'necitljivo', oblik: [], znakova };
  const pojmovi = sastaviPojmove([...new Set([...popisJezika(jezik), 'en'])]);
  const oblik = oblikovanje(tekst);
  // U tijelu pravilnika "odluka" i "povjerenstvo" su uobicajeni, pa za pocetak dokumenta ne vrijedi filtar naziva iz jePravilo.
  const pocetak = svedi(tekst.slice(0, 1500));
  const oRadu = jePravilo(naziv, decoded(new URL(url).pathname), pojmovi) || (pojmovi.rad.test(pocetak) && pojmovi.pravilo.test(pocetak));
  // Sam opseg ili citiranje nalazi se u svakom pravilniku: za `mozda` treba barem jedno pravilo izgleda stranice.
  const izgled = oblik.some((k) => ['font', 'velicina', 'prored', 'margine'].includes(k));
  return { presuda: oRadu && imaPravila(oblik) ? 'upute' : oRadu && izgled ? 'mozda' : 'ne', oblik, znakova };
}

const redci = (tekst) => tekst.split('\n').flatMap((r) => { try { return r.trim() ? [JSON.parse(r)] : []; } catch { return []; } });
const kljuc = (z) => `${z.ustanova} ${z.url}`;

/** Skenovi iz upute.jsonl, jedan posao po sadrzaju (`sha`), slozeni tako da se domacini izmjenjuju. */
export function odaberi(upute) {
  const poSadrzaju = new Map();
  const videno = new Set();
  for (const n of upute) {
    if (n.presuda !== 'sken' || videno.has(kljuc(n)) || !URL.canParse(n.url)) continue;
    videno.add(kljuc(n));
    const k = n.sha || n.url;
    poSadrzaju.set(k, [...(poSadrzaju.get(k) ?? []), n]);
  }
  const redni = new Map();
  return [...poSadrzaju.values()].map((posao) => {
    const { host } = new URL(posao[0].url);
    redni.set(host, (redni.get(host) ?? 0) + 1);
    return { posao, red: redni.get(host) };
  }).sort((a, b) => a.red - b.red).map((x) => x.posao);
}

/** Raniji rezultat za isti sadrzaj. `sha` crawlera je pocetak punog sha256. */
export const zapamceno = (pamcenje, sha) => (sha ? pamcenje.find((z) => PROCITANO.has(z.presuda) && z.sha256?.startsWith(sha)) : undefined);

/** Najvise `n` poslova istodobno. */
function ograda(n) {
  let slobodno = n;
  const cekaju = [];
  return async (posao) => {
    if (slobodno > 0) slobodno -= 1; else await new Promise((r) => cekaju.push(r));
    try { return await posao(); } finally { const dalje = cekaju.shift(); if (dalje) dalje(); else slobodno += 1; }
  };
}

const uRoku = (obecanje, ms) => {
  let sat;
  return Promise.race([obecanje, new Promise((r) => { sat = setTimeout(r, ms, null); })]).finally(() => clearTimeout(sat));
};

export async function obradi({ upute, sjeme, pamcenje = [], fetcher, exec = run, instalirani, procesa = availableParallelism(), rokMs = ROK_S * 1000, dokumentMs = DOKUMENT_MS, spremi = () => {} }) {
  const kraj = Date.now() + rokMs;
  const jezik = new Map(sjeme.map((u) => [`${u.drzava} ${u.id}`, u.jezik]));
  const red = ograda(procesa);
  // Stari zapisi ostaju i kad se adresa ovaj put ne pojavi: izlaz je ujedno pamcenje za iduci krug.
  const izlaz = new Map(pamcenje.filter((z) => PROCITANO.has(z.presuda)).map((z) => [kljuc(z), z]));
  const znano = [...izlaz.values()];
  const poslovi = odaberi(upute);
  const zbroj = { skenova: poslovi.flat().length, dokumenata: poslovi.length, iz_pamcenja: 0, presude: {} };

  async function citaj(posao) {
    const prvi = posao[0];
    const ranije = zapamceno(znano, prvi.sha);
    if (ranije) return { ...ranije, izPamcenja: true };
    const nista = (razlog, presuda = 'nedostupno', hash = null) => ({ sha256: hash, presuda, oblik: [], znakova: 0, razlog });
    const oznaka = jezik.get(`${prvi.drzava} ${prvi.ustanova}`);
    const { lang, razlog } = jeziciOcr(oznaka, instalirani);
    if (!lang) return nista(razlog);
    let got = null;
    for (const { url } of posao) {
      if (Date.now() >= kraj) return nista('isteklo vrijeme posla');
      got = await uRoku(fetcher.get(url), kraj - Date.now());
      if (got?.kind === 'dohvaceno') break;
    }
    if (got?.kind !== 'dohvaceno') return nista(got?.reason ?? got?.kind ?? 'isteklo vrijeme posla');
    const hash = sha256(got.bytes);
    const isti = zapamceno(znano, hash);
    if (isti) return { ...isti, izPamcenja: true };
    if (documentFormat(got.url, got.contentType, got.bytes) !== 'pdf') return nista('nije PDF', 'nije-pdf', hash);
    let rok = null; // tece od prvog pokrenutog procesa, ne od cekanja na red
    let isteklo = false;
    const ograniceno = (program, args, opcije) => red(async () => {
      rok ??= Math.min(kraj, Date.now() + dokumentMs);
      const ostalo = rok - Date.now();
      if (ostalo <= 0) { isteklo = true; throw new Error('rok'); }
      try { return await exec(program, args, { ...opcije, timeout: ostalo }); } catch (e) { isteklo ||= Boolean(e?.killed); throw e; }
    });
    let procitano = null;
    let p = null;
    for (const maxPages of [STRANICA, NAJVISE_STRANICA]) {
      const jos = await createOcr({ exec: ograniceno, lang, maxPages, dpi: 200, side: 2339 })(got.bytes);
      if (!jos) break;
      procitano = jos;
      p = presudi(jos.pages.join('\n\n'), { naziv: prvi.naziv, url: prvi.url, jezik: oznaka });
      if (p.presuda === 'upute' || !jos.cut) break;
    }
    // Dublje citanje koje nije stiglo do kraja pokusava se ponovno: `ne` s prvih stranica nije presuda.
    if (!procitano || (isteklo && p.presuda !== 'upute')) {
      const zasto = !isteklo ? 'OCR nije uspio' : Date.now() >= kraj ? 'isteklo vrijeme posla' : 'isteklo vrijeme za dokument';
      return nista(zasto, 'nedostupno', hash);
    }
    const dio = [p.presuda === 'upute' && 'pročitano OCR-om, traži ljudsku potvrdu', procitano.cut && `pročitano prvih ${procitano.pages.length} stranica`, razlog];
    return { sha256: hash, ...p, razlog: dio.filter(Boolean).join('; ') || null };
  }

  let i = 0;
  const radnik = async () => {
    while (i < poslovi.length) {
      const posao = poslovi[i++];
      const r = await citaj(posao).catch(() => ({ sha256: null, presuda: 'nedostupno', oblik: [], znakova: 0, razlog: 'greška u čitanju' }));
      if (r.izPamcenja) zbroj.iz_pamcenja += 1;
      zbroj.presude[r.presuda] = (zbroj.presude[r.presuda] ?? 0) + 1;
      if (PROCITANO.has(r.presuda)) znano.push(r);
      for (const n of posao) izlaz.set(kljuc(n), { ustanova: n.ustanova, url: n.url, sha256: r.sha256, presuda: r.presuda, oblik: r.oblik, znakova: r.znakova, razlog: r.razlog });
      spremi([...izlaz.values()]);
    }
  };
  // Vise radnika nego procesa: dok jedni cekaju mrezu, drugi citaju.
  await Promise.all(Array.from({ length: procesa * 3 }, radnik));
  return { zapisi: [...izlaz.values()], zbroj };
}

async function instaliraniJezici() {
  const { stdout } = await run('tesseract', ['--list-langs']);
  return new Set(stdout.split('\n').slice(1).map((r) => r.trim()).filter(Boolean));
}

async function main() {
  const { values, positionals } = parseArgs({ options: { zapamceno: { type: 'string' }, rok: { type: 'string' } }, allowPositionals: true });
  const [mapa, sjeme] = positionals;
  const rok = Number(values.rok ?? ROK_S);
  if (!mapa || !sjeme || !(rok > 0)) throw new Error('node ocr.mjs <mapa izlaza> <sjeme.jsonl> [--zapamceno <ocr.jsonl>] [--rok <sekundi>]');
  const cilj = join(mapa, 'ocr.jsonl');
  const procitaj = (put) => redci(readFileSync(put, 'utf8'));
  // Prvi krug nema pamcenja; prekinut pa ponovljen posao nastavlja iz vlastitog izlaza.
  const pamcenje = [values.zapamceno, cilj].filter((p) => p && existsSync(p)).flatMap(procitaj);
  const spremi = (zapisi) => { writeFileSync(`${cilj}.tmp`, zapisi.map((z) => `${JSON.stringify(z)}\n`).join('')); renameSync(`${cilj}.tmp`, cilj); };
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  // Iza proxyja imena razrjesava proxy, pa lokalna provjera adrese nije moguca.
  const fetcher = createFetcher({ budgetMs: rok * 1000, ...(proxy && { resolveHost: async () => [] }) });
  const pocetak = Date.now();
  const { zapisi, zbroj } = await obradi({ upute: procitaj(join(mapa, 'upute.jsonl')), sjeme: procitaj(sjeme), pamcenje, fetcher, instalirani: await instaliraniJezici(), rokMs: rok * 1000, spremi });
  spremi(zapisi);
  console.log(JSON.stringify({ ...zbroj, zahtjeva: fetcher.requestCount(), sekundi: Math.round((Date.now() - pocetak) / 1000) }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
