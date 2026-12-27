/**
 * Koliko poznatih uputa iz mjerila crawler nalazi i zasto propusta ostale. Bez modela i bez mreze.
 *   node discovery/svijet-provjera/usporedi.mjs <mapa-kruga> <sjeme.jsonl> [--propusti]
 * Mapa kruga: upute.jsonl, webovi.jsonl (izlaz scripts/svijet-crawler); stranice.jsonl je neobvezan.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inacice, vazece } from '../../scripts/svijet-crawler/inacice.mjs';
import { jsonl } from './uzorak.mjs';

// Stari artefakti nemaju vazece.jsonl. Na njih primijeni isti filtar iz crawlera.
export function izdanja(mapa) {
  const put = join(mapa, 'vazece.jsonl');
  const sve = jsonl(join(mapa, 'upute.jsonl'));
  if (existsSync(put)) return jsonl(put);
  return vazece(sve, inacice(sve).redci);
}

// Sken i vanjska poveznica sami ne dokazuju citanje. OCR mora potvrditi isti sadrzaj.
export function potvrdeniNalazi(upute, ocr) {
  const pozitivno = (x) => x.presuda === 'upute' || x.presuda === 'mozda';
  const procitano = ocr.filter(pozitivno);
  return upute.filter((x) => pozitivno(x) ||
    (x.presuda === 'sken' && x.sha && procitano.some((z) => z.sha256?.startsWith(x.sha))));
}

/** Zadrzi i neprocitane skenove za naknadni OCR, ali ih ne broj u odziv. */
export function izdanjaKruga(mapa, obvezanOcr = true) {
  const vazeci = izdanja(mapa);
  const put = join(mapa, 'ocr.jsonl');
  const potvrdeni = potvrdeniNalazi(vazeci, obvezanOcr || existsSync(put) ? jsonl(put) : []);
  return { vazeci, potvrdeni };
}

export function nalaziKruga(mapa, obvezanOcr = true) {
  return izdanjaKruga(mapa, obvezanOcr).potvrdeni;
}

/** Sveucilisne poddomene dijele registriranu domenu, kao i u crawleru. */
export function domena(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
  const d = host.split('.');
  const nastavak = d.slice(-2).join('.');
  const n = /^(ac|edu|co|org|gov|in)\.(rs|me|ba|hu|si|hr)$/.test(nastavak) ||
    /^(ac\.(in|jp|at)|edu\.(in|pt)|res\.in)$/.test(nastavak) ? 3 : 2;
  return d.slice(-n).join('.');
}

const gazdina = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

function kljuc(url) {
  try {
    const u = new URL(url);
    let put = u.pathname.replace(/\/+$/, '');
    try { put = decodeURIComponent(put); } catch { /* ostaje kodirano */ }
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${put}${u.search}`;
  } catch { return url; }
}

/** Odbijena stranica zna u adresi nositi ime studenta, pa se umjesto adrese cuva samo otisak za usporedbu. */
export const otisak = (url) => createHash('sha256').update(kljuc(url)).digest('hex').slice(0, 16);

/** Isti dokument na istom webu zna biti na vise adresa; kratko ime (`1.pdf`, `Upute.docx`) nije dokaz da je isti. */
function imenjak(url) {
  const ime = kljuc(url).split('?')[0].split('/').pop();
  return /\.(pdf|docx?|odt|zip)$/i.test(ime) && ime.length >= 20 ? `ime:${gazdina(url)}/${ime.toLowerCase()}` : null;
}

const RAZLOZI = ['nadjeno', 'izostavljeno iz nalaza', 'krivo presudjeno', 'vidjeno, nije procitano', 'poveznica nije vidjena', 'sken, nije ocitan', 'necitljivo', 'nije procitano', 'web nedostupan', 'fakultet nije u popisu', 'nije poznato'];

function indeks({ upute, webovi, stranice, sjeme, pregledano = [] }) {
  const nalazi = new Map(upute.flatMap((x) => [[kljuc(x.url), x], [`sha:${x.sha}`, x], [imenjak(x.url), x]]).filter(([k]) => k));
  const procitano = new Map(stranice.flatMap((z) => [[kljuc(z.url), z], [`sha:${z.sha}`, z]]));
  const vidjeno = new Set(stranice.flatMap((z) => (z.veze ?? []).map((v) => kljuc(v.url))));
  const propusteno = new Set(webovi.flatMap((w) => (w.propusteno ?? []).map(([url]) => kljuc(url))));
  const stanje = new Map(webovi.map((w) => [w.id, w.stanje]));
  return { nalazi, procitano, vidjeno, propusteno, stanje, sjeme, saStranicama: stranice.length > 0, pregled: new Map(pregledano.map((z) => [z.otisak ?? otisak(z.url), z])) };
}

/** Ishod jedne poznate upute. `sha` hvata isti dokument na drugoj adresi. */
function presudi(uputa, fakultet, i) {
  const k = kljuc(uputa.url);
  const s = uputa.sha ? `sha:${uputa.sha}` : null;
  if (i.nalazi.has(k) || i.nalazi.has(imenjak(uputa.url)) || (s && i.nalazi.has(s))) return 'nadjeno';
  // stranice i pregledano nastaju prije zavrsnog filtra sredi(). Samo zadrzano izdanje dokazuje pogodak.
  const stranica = i.procitano.get(k) ?? (s ? i.procitano.get(s) : undefined);
  const z = i.pregled.get(otisak(uputa.url)) ?? stranica;
  if (z?.presuda === 'upute' || z?.presuda === 'mozda') return 'izostavljeno iz nalaza';
  if (z) return { ne: 'krivo presudjeno', sken: 'sken, nije ocitan', necitljivo: 'necitljivo' }[z.presuda] ?? (stranica ? 'krivo presudjeno' : 'vidjeno, nije procitano');
  if (i.vidjeno.has(k) || i.propusteno.has(k)) return 'vidjeno, nije procitano';
  // Fakultet je obidjen ako ga sjeme ima izravno ili preko zajednicke domene sveucilista.
  const adrese = [fakultet.web, uputa.url].filter(Boolean);
  const domene = new Set(adrese.map(domena));
  const izravno = i.sjeme.filter((u) => adrese.map(gazdina).includes(gazdina(u.url)));
  const ustanove = izravno.length ? izravno : i.sjeme.filter((u) => domene.has(domena(u.url)));
  if (!ustanove.length) return 'fakultet nije u popisu';
  if (!ustanove.some((u) => i.stanje.get(u.id) === 'u redu')) return 'web nedostupan';
  // Bez stranice.jsonl ne zna se je li poveznica vidjena ni je li dokument procitan.
  if (i.saStranicama) return 'poveznica nije vidjena';
  return i.pregled.size ? 'nije procitano' : 'nije poznato';
}

export function usporedi(mjerila, podaci) {
  const i = indeks(podaci);
  return mjerila.map(({ zemlja, fakulteti }) => {
    const redovi = fakulteti.flatMap((f) => (f.upute ?? []).filter((u) => u.oblikovanje).map((u) => ({ fakultet: f.id, url: u.url, razlog: presudi(u, f, i) })));
    const po = Object.fromEntries(RAZLOZI.map((r) => [r, redovi.filter((x) => x.razlog === r).length]));
    const saUputom = new Set(redovi.map((x) => x.fakultet));
    const pogodjeni = new Set(redovi.filter((x) => x.razlog === 'nadjeno').map((x) => x.fakultet));
    const ishodi = {};
    for (const f of fakulteti) ishodi[f.ishod] = (ishodi[f.ishod] ?? 0) + 1;
    return { zemlja, fakulteta: fakulteti.length, ishodi, uputa: redovi.length, po, fakultetaSaUputom: saUputom.size, fakultetaPogodjeno: pogodjeni.size, redovi };
  });
}

function ispisi(rezultati, propusti = false) {
  const postotak = (a, b) => (b ? `${a}/${b} (${Math.round((100 * a) / b)} %)` : `0/0 (nema mjere)`);
  const redci = [];
  for (const r of rezultati) {
    redci.push(`${r.zemlja}: upute ${postotak(r.po.nadjeno, r.uputa)}, fakulteti s barem jednom ${postotak(r.fakultetaPogodjeno, r.fakultetaSaUputom)}; uzorak ${r.fakulteta} fakulteta ${JSON.stringify(r.ishodi)}`);
    for (const razlog of RAZLOZI.slice(1)) if (r.po[razlog]) redci.push(`  propusteno, ${razlog}: ${r.po[razlog]}`);
    if (propusti) for (const x of r.redovi.filter((y) => y.razlog !== 'nadjeno')) redci.push(`    ${x.razlog} | ${x.fakultet} | ${x.url}`);
  }
  return redci.join('\n');
}

export function mjerila(mapa = new URL('./mjerilo/', import.meta.url)) {
  return readdirSync(mapa).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(new URL(f, mapa), 'utf8')));
}

/** Drugo, ranije slozeno mjerilo za BiH (discovery/svijet/mjerilo/ba.json): ispisuje se zasebno, nije slucajan uzorak. */
function dodatnoBa(put = new URL('../svijet/mjerilo/ba.json', import.meta.url)) {
  if (!existsSync(put)) return [];
  const { dokumenti } = JSON.parse(readFileSync(put, 'utf8'));
  return [{ zemlja: 'BA-dodatno', fakulteti: dokumenti.map((d) => ({ id: d.id, web: d.url, ishod: 'nadjeno', upute: [{ url: d.url, oblikovanje: true }] })) }];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [krug, sjeme, opcija] = process.argv.slice(2);
  if (!krug || !sjeme) throw new Error('node discovery/svijet-provjera/usporedi.mjs <mapa-kruga> <sjeme.jsonl> [--propusti]');
  const ulaz = (ime) => {
    const put = join(krug, ime);
    // Djelomican krug mora srusiti mjerenje, ne dati postotak.
    if (!existsSync(put)) throw new Error(`nema ${put}`);
    return jsonl(put);
  };
  const podaci = { upute: nalaziKruga(krug, false), webovi: ulaz('webovi.jsonl'), stranice: existsSync(join(krug, 'stranice.jsonl')) ? ulaz('stranice.jsonl') : [], sjeme: jsonl(sjeme), pregledano: existsSync(join(krug, 'pregledano.jsonl')) ? ulaz('pregledano.jsonl') : [] };
  console.log(ispisi(usporedi([...mjerila(), ...dodatnoBa()], podaci), opcija === '--propusti'));
}
