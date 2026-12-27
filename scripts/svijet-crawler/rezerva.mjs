// Rezerva kad crawler na webu ustanove ne nadje uputu: adrese iz javnog popisa Common Crawla.
//   node scripts/svijet-crawler/rezerva.mjs <mapa izlaza> <sjeme.jsonl> <izlaz.jsonl> [--rok s]
// Iz arhive se uzimaju SAMO ADRESE-KANDIDATI; sadrzaj crawler cita s pravog weba uz robots.txt.
// `rucno: true`: web se brani od robota, pa je adresa samo za covjeka i ne smije se dohvacati.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { imaIme } from '../../discovery/svijet/osobe.mjs';
import { jePravilo, sastaviPojmove, svedi, uzorakRijeci, vrijednost } from '../../discovery/svijet/pojmovi.mjs';
import { fileMightNamePerson, mightNamePerson } from '../source-watch/text.mjs';

const RJECNIK = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'rjecnik.json'), 'utf8'));
const DATA = 'https://data.commoncrawl.org';
const DOKUMENT = /\.(?:pdf|docx?|odt)$/i;
const MIME_DOKUMENTA = /pdf|msword|wordprocessingml|opendocument\.text/;
/** Zajednicke platforme nose tudje stranice; repozitoriji i casopisi nose tudje radove. */
const TUDI_HOST = /(?:^|\.)(?:google|facebook|wixsite|wordpress|blogspot|weebly|github)\.(?:com|io)$/;
const TUDI_POSLUZITELJ = /^(?:repozitorij|repository|repo|dspace|hrcak|ojs|journals?)\./;
export const NAJVISE = 40;
const BLOKOVA = 30;

/** SURT kljuc hosta, kako ga sortira Common Crawl: `www.agr.unizg.hr` -> `hr,unizg,agr`. */
export const surt = (host) => host.toLowerCase().replace(/^www\d*\./, '').replace(/\.$/, '').split('.').reverse().join(',');

const kljucRetka = (redak) => redak.slice(0, redak.indexOf(' '));

/**
 * Blokovi indeksa koji mogu sadrzavati kljuceve [od, doKljuca). `citaj(pomak, duljina)` cita dio cluster.idx.
 * Binarno trazenje zavrsava na prozoru, a krece jedan blok prije prvog kljuca.
 */
export async function blokovi(citaj, velicina, od, doKljuca, { prozor = 65536, proba = 8192, najvise = BLOKOVA } = {}) {
  let lo = 0;
  let hi = velicina;
  while (hi - lo > prozor) {
    const sredina = Math.floor((lo + hi) / 2);
    let duljina = proba;
    let redci;
    do { redci = (await citaj(sredina, duljina)).toString('latin1').split('\n'); duljina *= 2; }
    while (redci.length < 3 && sredina + duljina / 2 < velicina);
    if (redci.length >= 3 && kljucRetka(redci[1]) < od) lo = sredina; else hi = sredina;
  }
  let prije = null;
  const nadjeni = [];
  let ostatak = '';
  let prvi = lo > 0;
  for (let pomak = lo; pomak < velicina; pomak += prozor) {
    const redci = (ostatak + (await citaj(pomak, Math.min(prozor, velicina - pomak))).toString('latin1')).split('\n');
    ostatak = pomak + prozor < velicina ? redci.pop() : '';
    if (prvi) { redci.shift(); prvi = false; }
    for (const redak of redci) {
      if (!redak) continue;
      const k = kljucRetka(redak);
      const [, datoteka, pocetak, duljina] = redak.split('\t');
      const blok = { datoteka, pomak: Number(pocetak), duljina: Number(duljina) };
      if (k < od) { prije = blok; continue; }
      const sve = prije ? [prije, ...nadjeni] : nadjeni;
      if (k >= doKljuca || sve.length >= najvise) return { blokovi: sve.slice(0, najvise), odrezano: k < doKljuca };
      nadjeni.push(blok);
    }
  }
  return { blokovi: (prije ? [prije, ...nadjeni] : nadjeni).slice(0, najvise), odrezano: false };
}

const dekodiraj = (t) => { try { return decodeURIComponent(t); } catch { return t; } };
export const adresaKljuc = (url) => url.replace(/^https?:\/\/(?:www\d*\.)?/i, '').replace(/#.*$/, '').replace(/\/$/, '').toLowerCase();

function pravilaJezika(jezik) {
  const jezici = [...new Set([...String(jezik).split(','), 'en'])].filter((j) => RJECNIK[j] || ['bs', 'cnr'].includes(j));
  const rijeci = (kljuc) => jezici.flatMap((j) => RJECNIK[j]?.[kljuc] ?? []);
  const ne = [...rijeci('ne'), ...rijeci('casopis'), ...rijeci('postupak')];
  return { pojmovi: sastaviPojmove(jezici), ne: ne.length ? uzorakRijeci(ne) : /(?!)/, nasi: jezici.some((j) => ['hr', 'bs', 'sr', 'cnr'].includes(j)) };
}

/** Ocjena adrese iz popisa; 0 znaci da nije kandidat. */
export function ocijeni(url, mime, pravila) {
  let u;
  try { u = new URL(url); } catch { return 0; }
  if (!/^https?:$/.test(u.protocol) || TUDI_POSLUZITELJ.test(u.hostname.replace(/^www\./, ''))) return 0;
  const dokument = DOKUMENT.test(u.pathname) || MIME_DOKUMENTA.test(mime);
  if (!dokument && !/html/.test(mime)) return 0;
  const put = dekodiraj(u.pathname + u.search);
  // Brojcani zavrsetak (`/upute-za-rad/35338`) nije naziv.
  const ime = put.split(/[/?&=]/).filter((d) => d && !/^\d+$/.test(d)).at(-1) ?? '';
  const { pojmovi, ne, nasi } = pravila;
  if (!jePravilo('', put, pojmovi) || ne.test(svedi(ime))) return 0;
  const imeKazePravilo = jePravilo('', ime, pojmovi);
  // Osobe (studentski radovi) ne izlaze: popis imena uvijek, stroze pravilo kad naziv sam ne kaze da je pravilo.
  // Obrazac zna nositi ime kandidata ispred rijeci o uputi; dvije nepoznate rijeci zaredom hvata samo nas rjecnik.
  if (imaIme(ime, u.hostname) || (!imeKazePravilo && fileMightNamePerson(url)) || (nasi && dokument && mightNamePerson(ime))) return 0;
  let ocjena = vrijednost('', put, pojmovi);
  if (!ocjena) return 0;
  const godine = put.match(/(?<!\d)20[0-2]\d(?!\d)/g);
  if (godine && Math.max(...godine.map(Number)) < 2016) ocjena -= 3;
  return ocjena + (imeKazePravilo ? 2 : 0) + (dokument ? 1 : 0);
}

/** Redci cdx bloka za jedan host i njegove poddomene -> kandidati. */
export function izBloka(tekst, host, pravila) {
  const od = surt(host);
  const van = [];
  for (const redak of tekst.split('\n')) {
    if (!redak.startsWith(od) || !/^[),]/.test(redak.slice(od.length))) continue;
    let z;
    try { z = JSON.parse(redak.slice(redak.indexOf('{'))); } catch { continue; }
    if (z.status !== '200') continue;
    const ocjena = ocijeni(z.url, z['mime-detected'] ?? z.mime ?? '', pravila);
    if (ocjena) van.push({ url: z.url, vrijeme: redak.split(' ')[1], ocjena });
  }
  return van;
}

/** Jedna adresa jednom (najnovija snimka), najbolje prve. */
export function najbolji(zapisi, procitano = new Set(), najvise = NAJVISE) {
  const po = new Map();
  for (const z of zapisi) {
    const k = adresaKljuc(z.url);
    if (!procitano.has(k) && !(po.get(k)?.vrijeme >= z.vrijeme)) po.set(k, z);
  }
  return [...po.values()].sort((a, b) => b.ocjena - a.ocjena || (b.vrijeme < a.vrijeme ? -1 : 1)).slice(0, najvise);
}

/** Zastita, prijava ili zabrana u robots.txt: arhiva ne smije biti zaobilaznica. */
export const jeZasticen = (w) => /zastita od robota|robots\.txt|HTTP 40[13]|HTTP 429/.test(w.stanje)
  || (w.propusteno ?? []).some(([, razlog]) => /zastita od robota/.test(razlog));

/** Ustanove bez ijedne upute, s hostovima iz sjemena i s konacne adrese. */
export function ulaz(webovi, sjeme) {
  const poId = new Map(sjeme.map((s) => [`${s.drzava} ${s.id}`, s]));
  return webovi.filter((w) => !w.upute && !w.isto && w.stanje !== 'losa adresa').flatMap((w) => {
    const s = poId.get(`${w.drzava} ${w.id}`);
    if (!s) return [];
    const hostovi = [...new Set([s.url, w.web].flatMap((a) => { try { return [new URL(a).hostname.replace(/^www\d*\./, '')]; } catch { return []; } }))]
      .filter((h) => h.includes('.') && !TUDI_HOST.test(h) && !/^[\d.]+$/.test(h));
    // Poddomena hosta koji se vec trazi ne treba zaseban upit.
    const vlastiti = hostovi.filter((h) => !hostovi.some((d) => h.endsWith(`.${d}`)));
    return vlastiti.length ? [{ id: w.id, jezik: s.jezik, hostovi: vlastiti, rucno: jeZasticen(w) }] : [];
  });
}

const spavaj = (ms) => new Promise((r) => setTimeout(r, ms));

/** Zahtjev uz razmak medju pocecima i ponavljanje s rastucom stankom (403, 429, 503, prekid). */
function mreza(kraj, brojac) {
  let slobodno = 0;
  return async (url, opcije = {}) => {
    for (let pokusaj = 0; ; pokusaj += 1) {
      const sad = Date.now();
      const cekaj = Math.max(0, slobodno - sad);
      slobodno = sad + cekaj + 150;
      await spavaj(cekaj);
      if (Date.now() >= kraj) throw new Error('rok');
      try {
        brojac.zahtjeva += 1;
        const r = await fetch(url, { ...opcije, headers: { 'user-agent': 'uputnik/0.1', ...opcije.headers }, signal: AbortSignal.timeout(Math.min(60000, kraj - Date.now())) });
        if (r.ok) {
          const tijelo = Buffer.from(await r.arrayBuffer());
          brojac.bajtova += tijelo.length;
          return { tijelo, zaglavlja: r.headers };
        }
        if (![403, 429, 500, 502, 503, 504].includes(r.status)) throw new Error(`HTTP ${r.status} ${url}`);
        if (pokusaj >= 5) throw new Error(`HTTP ${r.status} ${url}`);
      } catch (e) {
        if (pokusaj >= 5 || /^HTTP /.test(e.message)) throw e;
      }
      brojac.ponavljanja += 1;
      await spavaj(Math.min(2000 * 2 ** pokusaj, Math.max(0, kraj - Date.now())));
    }
  };
}

const dio = (dohvati, url, pomak, duljina) => dohvati(url, { headers: { range: `bytes=${pomak}-${pomak + duljina - 1}` } }).then((r) => r.tijelo);

/** Tri najnovije zbirke s indeksom. */
async function zbirke(dohvati, koliko = 3) {
  const html = (await dohvati(`${DATA}/crawl-data/index.html`)).tijelo.toString();
  const sve = [...new Set(html.match(/CC-MAIN-20\d\d-\d\d/g))].sort().reverse();
  const van = [];
  for (const ime of sve.slice(0, koliko + 3)) {
    const idx = `${DATA}/cc-index/collections/${ime}/indexes/cluster.idx`;
    try { van.push({ ime, idx, velicina: Number((await dohvati(idx, { method: 'HEAD' })).zaglavlja.get('content-length')) }); } catch (e) { console.error(`${ime}: ${e.message}`); }
    if (van.length === koliko) break;
  }
  if (!van.length) throw new Error('nijedna zbirka Common Crawla nije dostupna');
  return van;
}

async function upit(dohvati, zbirka, host, pravila, probe) {
  const citaj = (pomak, duljina) => {
    const k = `${zbirka.ime} ${pomak} ${duljina}`;
    if (!probe.has(k)) probe.set(k, dio(dohvati, zbirka.idx, pomak, Math.min(duljina, zbirka.velicina - pomak)).catch((e) => { probe.delete(k); throw e; }));
    return probe.get(k);
  };
  const { blokovi: svi, odrezano } = await blokovi(citaj, zbirka.velicina, `${surt(host)})`, `${surt(host)}-`);
  // Susjedni blokovi iste datoteke citaju se jednim zahtjevom.
  const spojeni = [];
  for (const b of svi) {
    const z = spojeni.at(-1);
    if (z?.datoteka === b.datoteka && z.pomak + z.duljina === b.pomak) z.duljina += b.duljina; else spojeni.push({ ...b });
  }
  const kandidati = [];
  for (const b of spojeni) {
    const gz = await dio(dohvati, zbirka.idx.replace('cluster.idx', b.datoteka), b.pomak, b.duljina);
    kandidati.push(...izBloka(gunzipSync(gz).toString(), host, pravila));
  }
  return { kandidati: kandidati.map((k) => ({ ...k, zbirka: zbirka.ime })), odrezano };
}

const jsonl = (put) => readFileSync(put, 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r));

async function main(args) {
  const rok = args.indexOf('--rok');
  const sekundi = rok < 0 ? 3600 : Number(args.splice(rok, 2)[1]);
  const [mapa, sjemePut, izlaz] = args;
  if (!izlaz || !(sekundi > 0)) throw new Error('node scripts/svijet-crawler/rezerva.mjs <mapa izlaza> <sjeme.jsonl> <izlaz.jsonl> [--rok s]');
  const pocetak = Date.now();
  const red = ulaz(jsonl(resolve(mapa, 'webovi.jsonl')), jsonl(sjemePut));
  // Adrese koje je crawler vec procitao nisu nov kandidat.
  const pregledano = resolve(mapa, 'pregledano.jsonl');
  const procitano = new Set(existsSync(pregledano) ? jsonl(pregledano).map((z) => adresaKljuc(z.url)) : []);
  const kesPut = `${izlaz}.kes`;
  const kes = new Map(existsSync(kesPut) ? jsonl(kesPut).map((z) => [z.k, z.v]) : []);
  const brojac = { zahtjeva: 0, bajtova: 0, ponavljanja: 0 };
  const dohvati = mreza(pocetak + sekundi * 1000, brojac);
  const popis = await zbirke(dohvati);
  const probe = new Map();
  const redci = new Map();
  let palih = 0;
  let odrezanih = 0;
  let sljedeca = 0;
  const radnik = async () => {
    while (sljedeca < red.length) {
      const i = sljedeca;
      sljedeca += 1;
      const u = red[i];
      const svi = [];
      let pala = false;
      let odrezana = false;
      const pravila = pravilaJezika(u.jezik);
      for (const host of u.hostovi) {
        for (const zbirka of popis) {
          const k = `${zbirka.ime} ${host} ${u.jezik}`;
          try {
            let v = kes.get(k);
            if (!v) {
              v = await upit(dohvati, zbirka, host, pravila, probe);
              appendFileSync(kesPut, `${JSON.stringify({ k, v })}\n`);
            }
            svi.push(...v.kandidati);
            odrezana ||= v.odrezano;
          } catch (e) {
            pala = true;
            if (e.message !== 'rok') console.error(`${u.id} ${zbirka.ime}: ${e.message}`);
          }
        }
      }
      palih += pala;
      odrezanih += odrezana;
      redci.set(i, najbolji(svi, procitano).map((c) => JSON.stringify({ ustanova: u.id, url: c.url, zbirka: c.zbirka, vrijeme: c.vrijeme, ocjena: c.ocjena, ...(u.rucno && { rucno: true }) })));
      // Zapis poslije svake ustanove: prekid ne gubi nadjeno.
      writeFileSync(izlaz, [...redci.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, r]) => r).map((r) => `${r}\n`).join(''));
    }
  };
  writeFileSync(izlaz, '');
  await Promise.all([radnik(), radnik(), radnik()]);
  console.log(JSON.stringify({
    zbirke: popis.map((z) => z.ime), ustanova: red.length, rucno: red.filter((u) => u.rucno).length,
    s_kandidatima: [...redci.values()].filter((r) => r.length).length, kandidata: [...redci.values()].flat().length,
    nepotpunih: palih, odrezanih, ...brojac, sekundi: Math.round((Date.now() - pocetak) / 1000),
  }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
