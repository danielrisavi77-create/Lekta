/**
 * Trazenje uputa i predlozaka za zavrsne i diplomske radove koje registar izvora jos nema.
 *
 * Tri sluzbena puta, sva na domeni fakulteta: popis datoteka WordPressa, mapa stranica (sitemap) i obilazak
 * od pocetne stranice. Trazilice i arhive weba se ne koriste: vracaju i tudje kopije i dokumente kojih na
 * fakultetu vise nema. Naziv samo bira sto ce se procitati; o tome je li dokument uputa odlucuje njegov
 * tekst. Pravila se odavde ne izvlace: rezultat je popis za covjeka u izvjestaju.
 */
import { gunzipSync } from 'node:zlib';
import { belongsTo, decoded, isShareable, pageKey, ruleImpact, siteOf } from './core.mjs';
import { namedYears, mentionedYears, quoteForm, sha256 } from './extract.mjs';
import { resolveUrl } from './fetcher.mjs';
import { fileMightNamePerson, fold } from './text.mjs';

const PAGES = 14;
const DOCUMENTS = 8;
const SITEMAPS = 8;
const SUBSITES = 25;
const MAX_LINKS = 4000;
const SEARCH = ['uput', 'naput', 'pravilnik', 'predlo', 'smjernic', 'diplomsk'];

const FILE = /\.(?:pdf|docx?|dotx?|rtf|odt)$/i;
const THESIS = /zavrsn\w*\s+(?:i\s+\w+\s+)?(?:rad|ispit)|diplomsk\w*\s+(?:i\s+\w+\s+)?(?:rad|ispit)|disertacij|doktorsk\w*\s+rad|(?:pisanj|izrad|oblikovanj|uredenj|opremanj|citiranj|navodenj)\w*|seminarsk|strucn\w*\s+rad/;
const GUIDE = /\b(?:uput|naput|smjernic|predloz|predlos|template|sablon|pravilnik)|kako (?:pisati|napisati|citirati)|citiranj|(?:tehnick|oblikovanj|opremanj)\w*\s+(?:\w+\s+){0,3}rad/;
const NOT_GUIDE = /\btem[ae]\b|katalog|kolegij|predmet|silab|raspored|rang|zapisnik|izjav|suglasnost|prijavnic|zahtjev|molb|zamolb|suradni|natjecaj|stipendij|izbor|povjerenst|nabav|upis|smjestaj|erasmus|mobilnost|praks|kalendar|\brok|termin|obrana|evaluacij|vrednovanj|ects|etick|disciplin|sjednic|pristupnic|potvrd|cjenik|iskaznic|zastit\w* na radu|pravilnik\w* o radu|unutarnj|nastavni plan/;
const SKIP_PAGE = /\/(?:en|de|eng|english)(?:\/|$)|[?&](?:lang|tag|category)=|\/tag\/|\/author\/|\/feed|login|returnurl|novosti|vijest|news|obavijest|aktualnost|publikacij|dogadan|kolegij|predmet|course|djelatni|zaposleni|osoblje|staff|galerij/i;

/** Kljuc obilaska cuva i prazne parametre: FSB svaku stranicu pise kao `index.php?fsbonline&naziv`. */
const visitKey = (value) => { const url = new URL(value); return `${siteOf(url.hostname)}${url.pathname.replace(/\/$/, '')}${url.search.replace(/=(?=&|$)/g, '')}`; };

export const documentUrl = (url) => FILE.test(new URL(url).pathname) || /download|fileticket|get_file|[?&]file=/i.test(url);
const words = (text, url) => fold(`${text} ${decoded(url).replace(/^https?:\/\/[^/]+/i, '').replace(/[-_/+%.]+/g, ' ')}`);

/** Koliko naziv i adresa obecavaju uputu za izradu rada; 0 = ne cita se. `onThesisPage`: poveznica stoji na stranici o radovima. */
export function guideScore(text, url, onThesisPage = false) {
  const t = words(text, url);
  if (NOT_GUIDE.test(t)) return 0;
  const [guide, thesis] = [GUIDE.test(t), THESIS.test(t)];
  if (guide && thesis) return /pravilnik/.test(t) ? 9 : 10;
  if (guide && onThesisPage) return 7;
  // Popisi obrana, termini i obrasci na istoj stranici nisu upute.
  return thesis && onThesisPage && !/\bobran|\bdatum|\bobrazac|\bobrasc/.test(t) ? 4 : 0;
}

/** Red obilaska stranica: prvo one o izradi radova, zatim one na kojima fakulteti drze dokumente za studente. */
export function guidePageScore(text, url) {
  if (SKIP_PAGE.test(url)) return 0;
  const t = words(text, url);
  if (/natjecaj|stipendij|erasmus|mobilnost|\btem[ae]\b|nabav|sjednic|galerij/.test(t)) return 0;
  if (GUIDE.test(t) && THESIS.test(t)) return 10;
  if (/(?:zavrsn|diplomsk)\w*\s+(?:i\s+\w+\s+)?(?:rad|ispit)/.test(t)) return 9;
  if (/zavrsetak studij|pravilni|obrasci|\bdokument/.test(t)) return 6;
  if (/\b(?:za )?student(?:i|e|ima|ata)\b|referad|studentska sluzba|knjiznic/.test(t)) return 5;
  return /\bstudij|studiranj|\bnastav|odsjek|odsjeci|\bodjel/.test(t) ? 2 : 0;
}

const FORM = [/\bfont|pismo\b|times new roman|\barial\b|calibri|cambria/, /\bprored|razmak izmedu red/, /\bmargin|\brubov/];
const PARTS = [/citira|navoden\w+ (?:izvor|literatur)|fusnot|biljesk/, /popis\w* literatur|literatur/, /naslovn\w* (?:stranic|list)|korice/, /sazet/, /\buvod/, /zakljuc/, /numerir|numeracij|broj\w* stranic/, /tablic|slik[aeu]\b/];

/** Vrsta dokumenta po sadrzaju: `upute` ili `predložak`, a null kad tekst ne govori o oblikovanju rada. */
export function guideKind(text, { name = '', word = false } = {}) {
  const t = fold(text.slice(0, 400_000));
  if (!/zavrsn|diplomsk|disertacij|doktorsk|seminarsk|pisan\w+ rad/.test(t)) return null;
  const [form, parts] = [FORM, PARTS].map((list) => list.filter((re) => re.test(t)).length);
  // Predlozak ima malo teksta o oblikovanju: prepoznaje ga naziv uz dijelove rada koje popunjava student.
  if (word && /predloz|predlos|template|sablon/.test(fold(name)) && parts >= 2) return 'predložak';
  return form >= 2 && parts >= 2 ? 'upute' : null;
}

/** Adrese iz mape stranica; `index` = popis drugih mapa. Bez XML parsera: vanjski entiteti se ne razrjesuju. */
export function readSitemap(bytes) {
  let raw = Buffer.from(bytes);
  try { if (raw[0] === 0x1f && raw[1] === 0x8b) raw = gunzipSync(raw, { maxOutputLength: 40 * 1024 * 1024 }); } catch { return { index: false, urls: [] }; }
  const xml = raw.toString('utf8');
  const urls = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]{1,2000})/gi)].map((m) => m[1].trim().replaceAll('&amp;', '&'));
  return { index: /<sitemapindex\b/i.test(xml.slice(0, 5000)), urls };
}

/** Datoteke iz odgovora WordPressa; sve sto nije ocekivani oblik daje prazan popis. */
export function readMedia(bytes) {
  let rows;
  try { rows = JSON.parse(Buffer.from(bytes).toString('utf8')); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => (typeof r?.source_url === 'string' ? [{ url: r.source_url, text: String(r.title?.rendered ?? '').replace(/<[^>]*>|&#?\w+;/g, ' ') }] : []));
}

const newest = (c) => Math.max(0, ...mentionedYears(decoded(c.url)), ...namedYears(decoded(c.url), c.text));

/**
 * Kandidati jednog fakulteta: { candidates, withheld }. Adresa cija objava moze imenovati osobu ne ulazi ni
 * u popis ni u stanje, samo se broji (slab kandidat ni to: na takvim stranicama stoje i sami radovi).
 */
export async function findGuides({ homepage, hosts, get, read, sitemaps = async () => [], links = [], pages = [], sites = [] }) {
  const found = new Map();
  const withheld = new Set();
  const offer = (url, text, score) => {
    if (!score || !belongsTo(new URL(url).hostname, hosts)) return;
    if (!isShareable(text, url) || fileMightNamePerson(url)) { if (score >= 7) withheld.add(url); return; }
    const key = pageKey(url);
    if (score > (found.get(key)?.score ?? 0)) found.set(key, { url, text, score });
  };
  for (const url of links) offer(url, '', guideScore('', url, true));

  const base = homepage.endsWith('/') ? homepage : new URL('.', homepage).href;
  const asked = new Set();
  // Odsjeci i knjiznice cesto imaju svoj WordPress na poddomeni, pa se isti popis trazi i ondje.
  const searchMedia = async (root, list) => {
    if (asked.has(root)) return false;
    asked.add(root);
    let api = false;
    for (const word of list) {
      const result = await get(`${root}wp-json/wp/v2/media?search=${word}&per_page=100&_fields=source_url,title`);
      // Prvi upit pokazuje ima li popisa; bez njega se ostali ne salju.
      if (result.kind !== 'dohvaceno' || !/json/.test(result.contentType)) { if (!api) return false; continue; }
      api = true;
      for (const { url, text } of readMedia(result.bytes)) { const full = resolveUrl(url, root); if (full && /^https?:/.test(full) && FILE.test(new URL(full).pathname)) offer(full, text, guideScore(text, full)); }
    }
    return api;
  };
  if (!await searchMedia(base, SEARCH)) await searchMedia(new URL('/', homepage).href, SEARCH);
  const main = siteOf(new URL(homepage).hostname);
  const others = new Map();
  const note = (url) => { const { hostname, origin } = new URL(url); if (belongsTo(hostname, hosts) && siteOf(hostname) !== main && !others.has(siteOf(hostname))) others.set(siteOf(hostname), `${origin}/`); };

  const queue = [{ url: homepage, score: 11, depth: 0 }];
  const seen = new Set([visitKey(homepage)]);
  // Vec poznate stranice s uputama najkraci su put do novih dokumenata.
  for (const url of [...pages, ...links, ...sites]) if (belongsTo(new URL(url).hostname, hosts)) note(url);
  for (const url of pages) if (belongsTo(new URL(url).hostname, hosts) && !seen.has(visitKey(url))) { seen.add(visitKey(url)); queue.push({ url, score: 9, depth: 1 }); }
  const enqueue = (url, text, depth) => {
    if (!belongsTo(new URL(url).hostname, hosts) || seen.has(visitKey(url)) || /\.\w{2,5}$/.test(new URL(url).pathname.replace(/\.(?:html?|php|aspx?)$/, ''))) return;
    const score = guidePageScore(text, url);
    if (!score) return;
    seen.add(visitKey(url));
    queue.push({ url, score, depth });
  };
  const named = (await sitemaps(homepage)).map((url) => resolveUrl(url, homepage)).filter((url) => url && belongsTo(new URL(url).hostname, hosts));
  const maps = named.length ? named : [new URL('/sitemap.xml', homepage).href];
  const mapped = new Set(maps);
  for (let n = 0; n < SITEMAPS && maps.length; n += 1) {
    const result = await get(maps.shift());
    if (result.kind !== 'dohvaceno') continue;
    const { index, urls } = readSitemap(result.bytes);
    for (const raw of urls) {
      const url = resolveUrl(raw, result.url);
      if (!url || !/^https?:/.test(url) || !belongsTo(new URL(url).hostname, hosts)) continue;
      if (index) {
        if (mapped.has(url) || /post_tag|category|author|post-|product|event|kolegij|image|video|news|\/(?:en|de)\//i.test(url)) continue;
        mapped.add(url);
        // Mape stranica i dokumenata prije ostalih.
        if (/page|document|dokument|download/i.test(url)) maps.unshift(url); else maps.push(url);
      } else if (FILE.test(new URL(url).pathname)) offer(url, '', guideScore('', url));
      // Korijen mape stranica nije dublji od pocetne: s njega se smiju pratiti poveznice.
      else if (guidePageScore('', url) >= 6) enqueue(url, '', 1);
    }
  }

  for (let n = 0; n < PAGES && queue.length; n += 1) {
    queue.sort((a, b) => b.score - a.score || a.depth - b.depth);
    const item = queue.shift();
    const result = await get(item.url);
    if (result.kind !== 'dohvaceno') continue;
    const { value: doc } = await read({ input: result });
    if (doc?.format !== 'html') continue;
    const thesisPage = item.score >= 9 && item.depth > 0;
    if (thesisPage) offer(result.url, doc.title, guideScore(doc.title, result.url, true));
    for (const link of doc.links.slice(0, MAX_LINKS)) {
      const url = resolveUrl(link.href, result.url);
      if (!url || !/^https?:/.test(url)) continue;
      note(url);
      if (documentUrl(url)) offer(url, link.text, guideScore(link.text, url, thesisPage));
      else if (item.depth < 3) enqueue(url, link.text, item.depth + 1);
    }
  }
  await Promise.all([...others.values()].slice(0, SUBSITES).map((root) => searchMedia(root, SEARCH.slice(0, 1).concat('predlo', 'smjernic'))));
  const candidates = [...found.values()].sort((a, b) => b.score - a.score || newest(b) - newest(a) || a.url.localeCompare(b.url));
  return { candidates, withheld };
}

// Dva skena bez teksta oba daju prazninu; to nije dokaz da je dokument isti.
const sameText = (a, b) => quoteForm(a ?? '').length >= 40 && quoteForm(a) === quoteForm(b);

/**
 * Cita nove kandidate i vraca { state, guides }. `gone` su izvori istog fakulteta kojih na staroj adresi vise
 * nema ({ id, snapshotHash, snapshot, rules }): za njih se trazi zamjena, pa se i vec poznati dokumenti citaju
 * ponovno. `known` je stanje iz proslog kruga, `accepted` ono s mastera.
 */
export async function judgeGuides({ candidates, known, accepted, registered, hashes, gone, get, read, limit = DOCUMENTS }) {
  const state = {};
  const guides = [];
  let left = limit;
  let waiting = 0;
  for (const c of candidates) {
    if (registered.has(pageKey(c.url))) continue;
    let row = known[c.url];
    let replaces = row?.sha ? gone.find((s) => s.snapshotHash === row.sha) : null;
    let quotes = null;
    if (!row || (gone.length && row.kind && !replaces)) {
      if (!left) { if (row) state[c.url] = row; else { waiting += 1; continue; } } else {
        left -= 1;
        const result = await get(c.url);
        const doc = result.kind === 'dohvaceno' ? (await read({ input: result })).value : null;
        if (doc) {
          const text = doc.text ?? '';
          row = { sha: doc.format === 'html' ? sha256(quoteForm(text)) : sha256(result.bytes), kind: guideKind(text, { name: `${c.text} ${decoded(c.url)}`, word: doc.format === 'word' }) };
          replaces = gone.find((s) => s.snapshotHash === row.sha || sameText(s.snapshot, text)) ?? null;
          if (!replaces && row.kind) {
            const best = gone.map((s) => ({ s, kept: ruleImpact(s.rules, text, s.snapshot).filter((r) => r.quoteState === 'citat i dalje stoji').length })).sort((a, b) => b.kept - a.kept)[0];
            if (best?.kept) { replaces = best.s; quotes = `${best.kept} od ${best.s.rules.length}`; }
          }
        } else if (!row) continue;
      }
    }
    state[c.url] = row;
    // Ista datoteka vec je u registru pod drugom adresom, a ta adresa i dalje radi: nema se sto javiti.
    if (!replaces && hashes.has(row.sha)) continue;
    if (!replaces && (!row.kind || accepted[c.url])) continue;
    guides.push({ url: c.url, kind: row.kind ?? 'upute', ...(replaces ? { replaces: replaces.id, quotes } : {}) });
  }
  const seen = new Set();
  return { state, waiting, guides: guides.filter((g) => { const { sha } = state[g.url]; return !seen.has(sha) && seen.add(sha); }) };
}
