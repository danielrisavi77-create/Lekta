/**
 * Trazi sluzbena pravila pisanja na stranicama ustanova jedne zemlje. Zemlja je podatak, ne kod:
 * `ustanove/<kod>.json` nosi sastavnice i jezike, `pojmovi.mjs` rijeci po jeziku.
 *
 *   node discovery/svijet/pretrazi.mjs ba                    cijela zemlja
 *   node discovery/svijet/pretrazi.mjs ba --samo ba-unsa     jedna ustanova ili sastavnica (vise ih odvoji zarezom)
 *   node discovery/svijet/pretrazi.mjs ba --siroko           drugi, siri krug samo za sastavnice bez pravila
 *
 * Nalaz je KANDIDAT: nista se ne boduje, ne upisuje u profile i ne objavljuje. Dokument se ne sprema, nego
 * njegova adresa, otisak i pravila oblikovanja koja se u njemu spominju. Dohvat (robots.txt, razmak, granice)
 * je isti kao u scripts/source-watch. Iza HTTPS_PROXY postavi NODE_USE_ENV_PROXY=1.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { belongsTo, decoded, pageKey, siteOf } from '../../scripts/source-watch/core.mjs';
import { mentionedYears, sha256 } from '../../scripts/source-watch/extract.mjs';
import { createFetcher, resolveUrl } from '../../scripts/source-watch/fetcher.mjs';
import { jezikZemlje } from './jezik.mjs';
import { documentFormat } from '../../scripts/source-watch/read.mjs';
import { createReader } from '../../scripts/source-watch/reader.mjs';
import { fileMightNamePerson } from '../../scripts/source-watch/text.mjs';
import { createPreglednik } from './preglednik.mjs';
import './lanac.mjs';
import { KNJIZNICA, UPITI, jePravilo, oRadu, sastaviPojmove, svedi, uzorakRijeci, vrijednost } from './pojmovi.mjs';

const MAPA = dirname(fileURLToPath(import.meta.url));
// `--siroko` je drugi krug za sastavnice u kojima prvi nije nasao pravila: vise stranica, dokumenata i vremena.
const SIROKO = process.argv.includes('--siroko');
const STRANICA = SIROKO ? 90 : 24;
const KARATA = 10;
// Jedna spora ustanova ne smije zaustaviti ostale.
const VRIJEME_MS = SIROKO ? 420_000 : 150_000;
const DOKUMENATA = SIROKO ? 40 : 12;
const DATOTEKA = /\.(?:pdf|docx?|odt|rtf)$/i;
/** Obrasci i prijave ne propisuju izgled rada; citaju se tek kad ostane mjesta. */
const OBRAZAC = /obra[sz]a?c|prijav|zahtjev|zahtev|molb|izjav|zapisnik|potvrd|form\b/;
const NEDOKUMENT = /\.(?:jpe?g|png|gif|svg|webp|zip|rar|xlsx?|pptx?|mp4|ics)$/i;

/** Sto dokument propisuje, po tekstu svedenom na latinicu bez dijakritike. Oznaka, ne vrijednost pravila. */
const OBLIK = {
  font: /times new roman|\barial\b|calibri|cambria|garamond/,
  velicina: /\b1[0-4] ?(?:pt|tock|tacak|tipograf|punkt)|(?:velicin|size|roman|arial|calibri|cambria)\w*,? ?(?:\w+ ){0,3}1[0-6]\b/,
  prored: /prored|razmak izme[dj]\w* redov|line spacing|razmik med vrstic|proored/,
  margine: /margin|\brob(?:ovi|a|ove)\b/,
  citiranje: /\bapa\b|harvard|vancouver|chicago|\bmla\b|ieee|fusnot|citir/,
  opseg: /(?:stranic|strana|strani|kartic|rijeci|reci|pages|words)\w*/,
};
/** Rijeci za jezike izvan `OBLIK` dolaze iz zajednickog popisa; `margina` je ondje sto su ovdje `margine`. */
const ZAJEDNICKI = JSON.parse(readFileSync(join(MAPA, '../../scripts/svijet-crawler/oblik.json'), 'utf8'));
const DOPUNA = Object.fromEntries([['font', 'font'], ['prored', 'prored'], ['margine', 'margina']].map(([k, z]) => [k, uzorakRijeci(ZAJEDNICKI[z])]));
export const oblikovanje = (tekst) => { const t = svedi(tekst); return Object.keys(OBLIK).filter((k) => OBLIK[k].test(t) || DOPUNA[k]?.test(t)); };
/** Ista datoteka na vise adresa (godisnje mape, http i https) jedan je dokument; ostaje prva, najvaznija. */
export const bezPonavljanja = (dokumenti) => dokumenti.filter((d, i) => !d.sha256 || dokumenti.findIndex((x) => x.sha256 === d.sha256) === i);
/** Pravilo oblikovanja je tek ono sto odreduje izgled stranice; sam opseg ili spomen citata nije dovoljan. */
export const imaPravila = (oblik) => ['font', 'velicina', 'prored', 'margine'].filter((k) => oblik.includes(k)).length >= 2;

/** Ista ustanova pod drugim oblikom adrese: potvrda cesto vrijedi samo s "www." ili samo bez njega. */
const inacice = (web) => {
  const u = new URL(web);
  const drugi = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
  // Registar cesto pamti staru http adresu ili staru podstranicu; naslovnica preko https i dalje postoji.
  const sigurna = web.replace(/^http:/, 'https:'); const obicna = web.replace(/^https:/, 'http:');
  return [...new Set([web, sigurna, sigurna.replace(u.hostname, drugi), obicna, obicna.replace(u.hostname, drugi), `https://${u.hostname}/`, `https://${drugi}/`])];
};

/** Adrese iz karte weba (sitemap): popis svih stranica koji ustanova sama objavljuje. */
async function izKarte(origin, fetcher) {
  const adrese = new Set();
  const loc = (bytes) => [...Buffer.from(bytes).toString('utf8').matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  for (const put of ['/wp-sitemap.xml', '/sitemap_index.xml', '/sitemap.xml']) {
    const got = await fetcher.get(origin + put);
    if (got.kind !== 'dohvaceno') continue;
    const prve = loc(got.bytes);
    const karte = prve.filter((a) => /\.xml(?:\?|$)/.test(a) && siteOf(new URL(a).hostname) === siteOf(new URL(origin).hostname));
    prve.filter((a) => !/\.xml(?:\?|$)/.test(a)).forEach((a) => adrese.add(a));
    // Stranice i dokumenti prije vijesti; korisnici i oznake ne nose pravila.
    const vaznost = (a) => (/user|author|tag|event/.test(a) ? 9 : /page|dokument|document|attachment|media/.test(a) ? 0 : /post/.test(a) ? 2 : 1);
    for (const karta of karte.filter((a) => vaznost(a) < 9).sort((a, b) => vaznost(a) - vaznost(b)).slice(0, KARATA)) {
      const dio = await fetcher.get(karta);
      if (dio.kind === 'dohvaceno') loc(dio.bytes).forEach((a) => adrese.add(a));
    }
    if (adrese.size) break;
  }
  return [...adrese];
}

/** Stranica bez ijedne poveznice, a sa skriptama, slaze se tek u pregledniku. */
const okvir = (html) => /<i?frame\b[^>]*\bsrc=["']?([^"'\s>]+)/i.exec(html)?.[1] ?? /http-equiv=["']?refresh["']?[^>]*url=["']?([^"'\s>]+)/i.exec(html)?.[1] ?? null;

/** Dohvati i procitaj jednog kandidata: sto propisuje, otisak i zapreka. */
export async function procitajDokument({ url, naslov }, { fetcher, reader }) {
  const got = await fetcher.get(url);
  if (got.kind !== 'dohvaceno') return { url, naslov, format: null, oblik: [], godine: [], sha256: null, zapreka: got.reason ?? got.kind };
  const { value: doc, reason } = await reader.read({ input: got });
  return {
    url, naslov, format: documentFormat(got.url, got.contentType, got.bytes), oblik: doc ? oblikovanje(doc.text) : [],
    godine: [...new Set(mentionedYears(`${naslov} ${decoded(url)}`))].sort(), sha256: sha256(got.bytes),
    ...(doc?.scanned && { sken: true }), ...(!doc && { zapreka: reason }),
  };
}

export async function pretraziSastavnicu(sastavnica, jezici, { fetcher, reader, preglednik = null }) {
  const pojmovi = sastaviPojmove(jezici);
  const domaci = [siteOf(new URL(sastavnica.web).hostname)];
  const red = [{ url: sastavnica.web, ocjena: 99, dubina: 0 }];
  const videno = new Set([pageKey(sastavnica.web)]);
  const kandidati = new Map();
  const izostavljeno = new Set();
  const nalaz = { id: sastavnica.id, naziv: sastavnica.naziv, web: sastavnica.web, stranica: 0, zapreka: null, dokumenti: [] };

  let sigurno = false;
  const dodaj = (cilj, text, dubina) => {
    let u; try { u = new URL(cilj); } catch { return; }
    // Ustanova koja radi preko https cesto u izborniku drzi stare http poveznice.
    if (sigurno && u.protocol === 'http:' && belongsTo(u.hostname, domaci)) { u.protocol = 'https:'; cilj = u.href; }
    if (!belongsTo(u.hostname, domaci) || NEDOKUMENT.test(u.pathname)) return;
    const putanja = decoded(u.pathname + u.search);
    const kljuc = pageKey(cilj);
    if (u.searchParams.has('s') || (DATOTEKA.test(u.pathname) && naslovnica.has(kljuc))) return;
    if (DATOTEKA.test(u.pathname) || /download|get_file/i.test(putanja)) {
      // Naziv koji sam kaze "pravilnik o zavrsnom radu" nije osobni; filtar imena zna samo hrvatske rijeci.
      const cist = jePravilo('', decoded(u.pathname.split('/').at(-1)), pojmovi) || !fileMightNamePerson(cilj);
      if (!jePravilo(text, putanja, pojmovi, naRadu)) return;
      if (!cist) izostavljeno.add(kljuc);
      else if (!kandidati.has(kljuc)) kandidati.set(kljuc, { url: cilj, naslov: text.slice(0, 160), ocjena: vrijednost(text, putanja, pojmovi) - (OBRAZAC.test(svedi(`${text} ${putanja}`)) ? 6 : 0) });
      return;
    }
    if (sastavnica.podstranica && !`${u.pathname}/`.startsWith(`${new URL(sastavnica.web).pathname.replace(/\/$/, '')}/`)) return;
    const ocjena = vrijednost(text, putanja, pojmovi) - dubina;
    // Ista skripta s mnogo parametara (popis programa) ne smije potrositi cijeli pregled.
    const istih = poPutanji.get(u.pathname) ?? 0;
    if (ocjena > 0 && dubina < 4 && !videno.has(kljuc) && (!u.search || istih < 6)) { poPutanji.set(u.pathname, istih + 1); videno.add(kljuc); red.push({ url: cilj, ocjena, dubina: dubina + 1 }); }
  };
  let naRadu = false;
  let skriptna = false;
  const poPutanji = new Map();
  const naslovnica = new Set();

  const kraj = Date.now() + VRIJEME_MS;
  while (red.length && nalaz.stranica < STRANICA && Date.now() < kraj) {
    red.sort((a, b) => b.ocjena - a.ocjena || a.dubina - b.dubina);
    const { url, dubina, ocjena } = red.shift();
    let got = await fetcher.get(url);
    if (dubina === 0) for (const druga of inacice(url).slice(1)) { if (got.kind === 'dohvaceno') break; nalaz.zapreka ??= got.reason ?? got.kind; got = await fetcher.get(druga); }
    if (process.env.TRAG) console.log(`  ${sastavnica.id} ${ocjena} ${dubina} ${got.kind} ${got.reason ?? ''} ${decoded(url).slice(-90)}`);
    if (got.kind !== 'dohvaceno') continue;
    if (dubina === 0) { nalaz.zapreka = null; sigurno = new URL(got.url).protocol === 'https:'; }
    nalaz.stranica += 1;
    if (dubina === 0) domaci.push(siteOf(new URL(got.url).hostname));
    let doc = (await reader.read({ input: got })).value;
    // Prazan kostur stranice: poveznice postoje tek kad ih slozi preglednik.
    if (preglednik && /html/i.test(got.contentType ?? 'html') && (doc?.links?.length ?? 0) < 8 && (dubina === 0 || skriptna)) {
      const slozena = await preglednik.read(got.url);
      if (slozena) { doc = slozena; skriptna ||= dubina === 0; }
    }
    naRadu = dubina > 0 && oRadu(doc?.title ?? '', decoded(new URL(got.url).pathname));
    if (dubina === 0) {
      const html = Buffer.from(got.bytes).toString('latin1');
      naRadu = false;
      if (!sastavnica.podstranica) for (const adresa of await izKarte(new URL(got.url).origin, fetcher)) dodaj(adresa, '', 1);
      // Mnoge ustanove koriste WordPress: njegova trazilica nalazi stranice kojih nema u izborniku.
      if (!sastavnica.podstranica && /wp-(?:content|includes)/.test(html)) for (const upit of UPITI[jezici[0]] ?? []) red.push({ url: new URL(`/?s=${encodeURIComponent(upit)}`, got.url).href, ocjena: 8, dubina: 1 });
      // Knjiznica datoteka: dokument koji je objavljen, a s nijedne stranice vise nije povezan.
      if (!sastavnica.podstranica && /wp-(?:content|includes)/.test(html)) for (const rijec of KNJIZNICA[jezici[0]] ?? []) {
        // WordPress zna biti u podmapi; adresu sucelja objavljuje sam u zaglavlju stranice.
        const api = /https?:\/\/[^"'\s]+\/wp-json\//.exec(html)?.[0].replace(/^http:/, new URL(got.url).protocol) ?? new URL('/wp-json/', got.url).href;
        const popis = await fetcher.get(`${api}wp/v2/media?per_page=100&search=${encodeURIComponent(rijec)}`);
        if (popis.kind !== 'dohvaceno') break;
        let stavke = []; try { stavke = JSON.parse(Buffer.from(popis.bytes).toString('utf8')); } catch { /* knjiznica nije javna */ }
        for (const m of Array.isArray(stavke) ? stavke : []) if (typeof m?.source_url === 'string') dodaj(m.source_url, String(m.title?.rendered ?? ''), 1);
      }
      if (!doc?.links?.length) {
        const unutra = resolveUrl(okvir(html), got.url);
        if (unutra && belongsTo(new URL(unutra).hostname, domaci)) red.push({ url: unutra, ocjena: 99, dubina: 1 });
        else if (!red.length && !kandidati.size) nalaz.zapreka = 'stranica se slaže tek u pregledniku';
      }
    }
    // Stranica koja je sama o pravilima cesto dokument samo ugradi (preglednik PDF-a, gumb), bez obicne poveznice.
    const oPravilu = dubina > 0 && jePravilo(doc?.title ?? '', decoded(new URL(got.url).pathname), pojmovi);
    if (oPravilu) for (const m of Buffer.from(got.bytes).toString('utf8').replace(/\\\//g, '/').matchAll(/(?:https?:\/\/|\/)[^"'<>\s()]+?\.(?:pdf|docx?)(?=["'<>\s()?&#]|$)/gi)) {
      const cilj = resolveUrl(decoded(m[0]), got.url);
      if (cilj) dodaj(cilj, doc.title, dubina);
    }
    for (const { href, text } of doc?.links ?? []) { const cilj = resolveUrl(href, got.url); if (cilj) dodaj(cilj, text, dubina); }
    // Datoteka iz izbornika ponavlja se na svakoj stranici, pa kasnije ne govori nista o toj stranici.
    if (dubina === 0) for (const { href } of doc?.links ?? []) { const cilj = resolveUrl(href, got.url); if (cilj && DATOTEKA.test(new URL(cilj).pathname)) naslovnica.add(pageKey(cilj)); }
    // Neke ustanove pravila objavljuju kao stranicu, bez datoteke.
    if (doc?.text && /html/i.test(got.contentType ?? '') && jePravilo(doc.title, decoded(new URL(got.url).pathname), pojmovi) && imaPravila(oblikovanje(doc.text))) {
      nalaz.dokumenti.push({ url: got.url, naslov: doc.title.slice(0, 160), format: 'html', oblik: oblikovanje(doc.text), godine: [], sha256: null });
    }
  }
  for (const k of [...kandidati.values()].sort((a, b) => b.ocjena - a.ocjena).slice(0, DOKUMENATA)) {
    nalaz.dokumenti.push(await procitajDokument(k, { fetcher, reader }));
  }
  nalaz.dokumenti = bezPonavljanja(nalaz.dokumenti);
  if (izostavljeno.size) nalaz.izostavljeno = izostavljeno.size;
  return nalaz;
}

/** Dokument koji ovaj put nije naden nije time i nestao: ostaje na popisu, a `pravila.mjs` provjerava postoji li jos. */
export function zadrziPoznato(staro, novo) {
  const ima = (d) => novo.dokumenti.some((x) => pageKey(x.url) === pageKey(d.url) || (x.sha256 && x.sha256 === d.sha256));
  return { ...novo, dokumenti: [...novo.dokumenti, ...(staro?.dokumenti ?? []).filter((d) => !ima(d))] };
}

export const stanje = (n) => (n.dokumenti.some((d) => imaPravila(d.oblik)) ? 'pravila' : n.dokumenti.some((d) => d.sken) ? 'sken' : n.dokumenti.length ? 'dokument bez pravila oblikovanja' : n.zapreka ? 'nedostupno' : 'ništa');

async function main() {
  const [kod, ...rest] = process.argv.slice(2);
  const staza = (mapa) => join(MAPA, mapa, `${kod}.json`);
  if (!/^[a-z]{2}$/.test(kod ?? '') || !existsSync(staza('ustanove'))) throw new Error('navedi zemlju za koju postoji ustanove/<kod>.json, npr. ba');
  const samo = rest.includes('--samo') ? rest[rest.indexOf('--samo') + 1].split(',') : null;
  const popis = JSON.parse(readFileSync(staza('ustanove'), 'utf8'));
  const izlaz = staza('nalazi');
  const prije = existsSync(izlaz) ? JSON.parse(readFileSync(izlaz, 'utf8')).nalazi : [];
  const poslovi = popis.ustanove.flatMap((u) => u.sastavnice.map((s) => ({ s, u }))).filter(({ s, u }) => !samo || samo.includes(s.id) || samo.includes(u.id))
    .filter(({ s }) => !SIROKO || !['pravila', 'nedostupno'].includes(prije.find((n) => n.id === s.id)?.stanje));
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  // Iza proxyja imena razrjesava proxy, pa lokalna provjera adrese nije moguca.
  const fetcher = createFetcher({ jezik: jezikZemlje(kod), delayMs: 600, timeoutMs: 15_000, globalLimit: 24, budgetMs: 3 * 3_600_000, ...(proxy && { resolveHost: async () => [] }) });
  const nalazi = new Map();
  let i = 0;
  const spremi = () => {
  const spojeno = new Map([...prije.map((n) => [n.id, n]), ...nalazi]);
  const red = popis.ustanove.flatMap((u) => u.sastavnice.map((s) => s.id)).filter((id) => spojeno.has(id)).map((id) => spojeno.get(id));
  mkdirSync(join(MAPA, 'nalazi'), { recursive: true });
  writeFileSync(izlaz, `${JSON.stringify({ zemlja: popis.zemlja, pregledano: new Date().toISOString().slice(0, 10), nalazi: red }, null, 1)}\n`);
  return red;
  };
  const preglednik = createPreglednik();
  const citaci = Array.from({ length: 6 }, () => createReader());
  const radnik = async (_, r) => {
    const reader = citaci[r % citaci.length];
    while (i < poslovi.length) {
      const { s, u } = poslovi[i++];
      const n = await pretraziSastavnicu(s, u.jezici, { fetcher, reader, preglednik }).catch((e) => ({ id: s.id, naziv: s.naziv, web: s.web, stranica: 0, zapreka: String(e.message).slice(0, 120), dokumenti: [] }));
      const spojeno = zadrziPoznato(prije.find((x) => x.id === s.id), n);
      nalazi.set(s.id, { ...spojeno, stanje: stanje(spojeno) });
      spremi();
      console.log(`${s.id}: ${stanje(n)} (${n.stranica} str., ${n.dokumenti.length} dok.)${n.zapreka ? ` ${n.zapreka}` : ''}`);
    }
  };
  await Promise.all(Array.from({ length: 24 }, radnik));
  citaci.forEach((c) => c.close());
  await preglednik.close();
  const red = spremi();
  const zbroj = {};
  for (const n of red) zbroj[n.stanje] = (zbroj[n.stanje] ?? 0) + 1;
  console.log(JSON.stringify(zbroj));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
