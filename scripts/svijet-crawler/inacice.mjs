// Godisnje inacice istog dokumenta u izlazu crawlera: node inacice.mjs <mapa izlaza>. `upute.jsonl` ostaje cijel, a
// `vazece.jsonl` je isti popis bez izdanja za koja je sigurno da su starija; nejasna ostaju.
// Pravilo je namjerno usko: isti host i mapa te isti skup rijeci u nazivu i imenu datoteke, bez datuma i oznaka verzije.
// Time su vrsta, razina, odjel i studij jednaki bez popisa po jeziku. Sve sto nije jasno ostaje "nejasno".
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { svedi, CIRILICA } from '../../discovery/svijet/pojmovi.mjs';

const RJECNIK = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'rjecnik.json'), 'utf8'));
/** Kao `svedi`, ali cuva interpunkciju jer nju trebaju datumi. */
const slova = (s) => String(s).toLowerCase().replace(/[\u0400-\u04ff]/g, (z) => CIRILICA[z] ?? z)
  .replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const PRAVILO = Object.values(RJECNIK).flatMap((j) => [...j.uputa, ...(j.predlozak ?? [])]).map(svedi).filter(Boolean);
/** Izmjena i dopuna ne zamjenjuje osnovni akt, ni jedna drugu. */
const IZMJENA = /(?:^| )(?:izmjen|izmen|dopun|ispravak|spremem?b|dopolnit|amend|modosit|anderung|novel|nowelizac|zmian|zmen|zmin|modifi|degisiklik|perubahan)|改正|修订|修訂/;

/** Imena mjeseci daje Intl za sve jezike rjecnika, u nominativu i uz dan (genitiv). */
const MJESECI = new Map();
for (const jezik of [...Object.keys(RJECNIK), 'bs']) for (let m = 0; m < 12; m += 1) {
  for (const opcije of [{ month: 'long' }, { month: 'long', day: 'numeric' }]) {
    const dio = new Intl.DateTimeFormat(jezik, { ...opcije, timeZone: 'UTC' }).formatToParts(Date.UTC(2001, m, 1)).find((p) => p.type === 'month');
    const ime = slova(dio?.value ?? '');
    if (/^\p{L}{3,}$/u.test(ime)) MJESECI.set(ime, m + 1);
  }
}
const MJ = [...MJESECI.keys()].sort((a, b) => b.length - a.length).join('|');

const G = '(?:19[89]\\d|20[0-4]\\d)';
const datum = (g, m = 0, d = 0) => g * 10000 + m * 100 + d;
const RIMSKI = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const DATUMI = [
  // Madarski propisi pisu mjesec rimskim brojem: "hataly 2016. II. 1-tol", "2013_viii_01".
  [`(?<!\\d)(${G})[./_ -]{1,3}([ivx]{1,4})[./_ -]{1,3}(0?[1-9]|[12]\\d|3[01])(?!\\d)`, (m) => (RIMSKI.includes(m[2]) ? datum(+m[1], RIMSKI.indexOf(m[2]) + 1, +m[3]) : null)],
  [`(?<!\\d)(${G})[./_ -]{1,2}(0?[1-9]|1[0-2])[./_ -]{1,2}(0?[1-9]|[12]\\d|3[01])(?!\\d)`, (m) => datum(+m[1], +m[2], +m[3])],
  [`(?<!\\d)(0?[1-9]|[12]\\d|3[01])[._ -]{1,2}(0?[1-9]|1[0-2])[._ -]{1,2}(${G})(?!\\d)`, (m) => datum(+m[3], +m[2], +m[1])],
  // Akademska godina 2025/26 ili 2025-2026 vrijedi od pocetne godine.
  [`(?<!\\d)(20\\d\\d)\\s?[./_ \\u2013-]{1,3}\\s?((?:20)?\\d\\d)(?!\\d)`, (m) => (+m[2] % 100 === (+m[1] + 1) % 100 ? datum(+m[1]) : null)],
  // Kratki par "25-26" je akademska godina samo kad su brojevi uzastopni.
  [`(?<![\\d.])([2-3]\\d)[_-]([2-3]\\d)(?![\\d.])`, (m) => (+m[2] === +m[1] + 1 ? datum(2000 + +m[1]) : null)],
  [`(?<!\\p{L})(${MJ})[ ._-]{0,3}(${G})(?!\\d)`, (m) => datum(+m[2], MJESECI.get(m[1]))],
  [`(?<!\\d)(${G})[ ._-]{0,3}(${MJ})(?!\\p{L})`, (m) => datum(+m[1], MJESECI.get(m[2]))],
  [`(?<!\\d)(${G})(?!\\d)`, (m) => datum(+m[1])],
].map(([re, f]) => [new RegExp(re, 'gu'), f]);
const SUM = new Set(('pdf doc docx odt rtf zip kb mb za na od do po iz ob of to in on de la le el se az es sz im zu und der die das the and for ' +
  'novo nova novi final finalna konacna konacno vegleges procisceni procisceno tekst cistopis vazeci aktualno aktualis hataly hatalyos ' +
  'ervenyes tol ig new updated version verzija copy kopija godina godinu god ak akad tanev evi ' +
  'otvori dokument preuzmi download ovdje letoltes original').split(' '));
/** Broj iza ovih rijeci je dio imena, ne kopija datoteke. */
const DIO = /(?:prilog|priloga|dio|part|annex|appendix|anlage|teil|melleklet|resz|zalacznik|priloha)[-_ .]*\d$/;

function dekodiraj(s) { try { return decodeURIComponent(s); } catch { return s; } }

/** Iz jednog teksta: datumi (raspon vrijedi od pocetka), verzija i preostale rijeci. */
function rasclani(tekst) {
  let t = slova(tekst).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&\w+;/g, ' ').replace(/\(?\d+([.,]\d+)?\s?[km]b\)?/g, ' ');
  let verzija = 0;
  t = t.replace(/(?<![\p{L}\d])(?:v|ver|verzija|version)[ ._]?(\d{1,2})(?:\.\d+)*(?![\p{L}\d])/gu, (_, n) => { verzija = Math.max(verzija, +n); return ' '; });
  const nadjeni = [];
  for (const [re, f] of DATUMI) t = t.replace(re, (...m) => {
    const d = f(m);
    if (d === null) return m[0];
    nadjeni.push({ d, od: m.at(-2), do: m.at(-2) + m[0].length });
    return '\u0001'.repeat(m[0].length);
  });
  // Drugi datum u "2023.09.01-2026.03.18" je kraj vazenja, ne novija inacica.
  const datumi = nadjeni.filter((x) => !nadjeni.some((y) => y !== x && y.do <= x.od && /^[\u0001 .]*[-\u2013][ .]*$/.test(t.slice(y.do, x.od)))).map((x) => x.d);
  const rijeci = (t.match(/[\p{L}\p{N}]+/gu) ?? []).filter((r) => (r.length > 1 || /\d/.test(r)) && !SUM.has(r) && !MJESECI.has(r));
  return { datumi, verzija, rijeci };
}

/** Jedan nalaz u potpis (host, mapa, rijeci) i dob. */
export function opisi(n) {
  const u = new URL(n.url);
  const dijelovi = u.pathname.split('/').filter(Boolean).map(dekodiraj);
  const datoteka = dijelovi.at(-1) ?? '';
  const nastavak = /\.(pdf|docx?|odt|rtf|zip)$/i.exec(datoteka)?.[0] ?? '';
  let ime = nastavak ? datoteka.slice(0, -nastavak.length) : '';
  // "-1", "(2)" i "_0" na kraju imena dodaje sustav pri ponovnom ucitavanju.
  if (!DIO.test(slova(ime))) ime = ime.replace(/(?<=\p{L}[^\d]*|(?:19|20)\d\d)(?:[-_ ]+\(?\d\)?|\(\d\))$/u, '');
  const a = rasclani(String(n.naziv).replace(/\s*\(\d\)\s*$/, ''));
  const b = rasclani(ime);
  const mapa = dijelovi.slice(0, -1).map(slova)
    .filter((s) => !/^[\d._ \u2013-]+$/.test(s) && !/^(wp-content|uploads|files?|sites|default|downloads?|documents?|dokumenti|docs|images|assets|media)$/.test(s)).join('/');
  const put = /\/((?:20)\d\d)(?:[-/](0[1-9]|1[0-2]))?(?=[-/])/.exec(u.pathname);
  const rijeci = [...new Set([...a.rijeci, ...b.rijeci])].sort();
  const spojeno = ` ${rijeci.join(' ')}`;
  return {
    url: n.url, sha: n.sha, rijeci, mjesto: `${u.hostname.replace(/^www\./, '')}/${mapa}`,
    pravilo: [n.naziv, ime].some((s) => PRAVILO.some((p) => ` ${svedi(s)}`.includes(` ${p}`))),
    // Uz samo "Upute" ili "Pravilnik" ne zna se ni razina ni odjel.
    odredjen: rijeci.filter((r) => !PRAVILO.some((p) => r.startsWith(p))).length > 0,
    izmjena: IZMJENA.test(spojeno),
    datumi: [...a.datumi, ...b.datumi], verzija: Math.max(a.verzija, b.verzija),
    put: put ? datum(+put[1], +(put[2] ?? 0)) : 0,
  };
}

/** Isti sha na vise adresa je jedan dokument: datum iz imena je najnoviji, a iz mape prvi upload. */
function dokument(kopije) {
  const izImena = kopije.flatMap((k) => k.datumi);
  const putovi = kopije.map((k) => k.put).filter(Boolean);
  const d = izImena.length ? Math.max(...izImena) : putovi.length ? Math.min(...putovi) : 0;
  const nastavak = /\.(pdf|docx?|odt|rtf)$/i.exec(new URL(kopije[0].url).pathname)?.[1].toLowerCase();
  return { oblik: nastavak && (nastavak === 'pdf' ? 'pdf' : 'word'), url: kopije[0].url, d, izvor: izImena.length ? 'naziv' : d ? 'mapa' : null, put: putovi.length ? Math.min(...putovi) : 0, verzija: Math.max(...kopije.map((k) => k.verzija)) };
}

/** > 0 kad je x sigurno noviji od y, 0 kad se ne moze reci. */
function noviji(x, y) {
  const [gx, gy] = [Math.floor(x.d / 10000), Math.floor(y.d / 10000)];
  if (gx !== gy) return !gx || !gy ? 0 : gx - gy;
  if (x.verzija && y.verzija && x.verzija !== y.verzija) return x.verzija - y.verzija;
  // Unutar iste godine odlucuju samo mjeseci koje oba imaju iz istog izvora.
  return x.izvor === y.izvor && Math.floor(x.d / 100) % 100 && Math.floor(y.d / 100) % 100 ? x.d - y.d : 0;
}

/** PDF i Word iste godine su jedna inacica s dvije adrese; dva ista oblika ostaju dva dokumenta. */
function spojiOblike(docs) {
  const po = new Map();
  for (const x of docs) {
    const k = x.d >= 10000 ? `${Math.floor(x.d / 10000)} ${x.verzija}` : x;
    po.set(k, [...(po.get(k) ?? []), x]);
  }
  return [...po.values()].flatMap((par) => {
    const [pdf, word] = ['pdf', 'word'].map((o) => par.find((x) => x.oblik === o));
    // Dva razlicita mjeseca ili dana u imenima su dvije inacice, ne dva oblika.
    const razniDatumi = pdf?.izvor === 'naziv' && word?.izvor === 'naziv' && pdf.d % 10000 && word.d % 10000 && pdf.d !== word.d;
    if (par.length !== 2 || !pdf || !word || razniDatumi) return par;
    const glavni = word.izvor === 'naziv' && pdf.izvor !== 'naziv' ? word : pdf;
    const putovi = [pdf.put, word.put].filter(Boolean);
    return [{ ...glavni, url: pdf.url, put: putovi.length ? Math.min(...putovi) : 0, oblici: [pdf.url, word.url] }];
  });
}

const javno = (x) => ({ url: x.url, godina: Math.floor(x.d / 10000) || null, izvorGodine: x.izvor, ...(x.oblici && { oblici: x.oblici }) });

export function inacice(nalazi) {
  const skupine = new Map();
  for (const n of nalazi) {
    if (n.vrsta !== 'dokument') continue;
    const o = opisi(n);
    if (!o.pravilo || o.izmjena) continue;
    const kljuc = `${o.mjesto} ${o.rijeci.join(' ')}`;
    const id = JSON.stringify([n.ustanova, kljuc]);
    const s = skupine.get(id) ?? { ustanova: n.ustanova, kljuc, odredjen: o.odredjen, po: new Map() };
    s.po.set(o.sha || o.url, [...(s.po.get(o.sha || o.url) ?? []), o]);
    skupine.set(id, s);
  }
  const redci = [];
  for (const { ustanova, kljuc, odredjen, po } of skupine.values()) {
    if (po.size < 2) continue;
    const docs = spojiOblike([...po.values()].map(dokument)).sort((a, b) => b.d - a.d || b.verzija - a.verzija);
    const [prvi, ...ostali] = docs;
    let razlog = null;
    if (!odredjen) razlog = 'naziv ne kaze o cemu je';
    else if (docs.some((x) => !x.d && !x.verzija)) razlog = 'nema godine';
    else if (ostali.some((x) => !(noviji(prvi, x) > 0))) razlog = 'izjednaceno';
    // Stariji po nazivu, a ucitan poslije "novijeg": ne zna se koji vrijedi.
    else if (ostali.some((x) => prvi.put && x.put > prvi.put)) razlog = 'mapa proturjeci nazivu';
    redci.push(razlog
      ? { ustanova, kljuc, najnovija: null, starije: [], sigurnost: 'nejasno', razlog, kandidati: docs.map(javno) }
      : { ustanova, kljuc, najnovija: javno(prvi), starije: ostali.map(javno), sigurnost: docs.every((x) => x.izvor === 'naziv') ? 'visoka' : 'srednja' });
  }
  const sazetak = { skupina: redci.length, starijih: redci.reduce((z, r) => z + r.starije.length, 0), nejasnih: redci.filter((r) => r.sigurnost === 'nejasno').length };
  return { redci, sazetak };
}

/** Nalazi bez sigurno starijih izdanja. Stariji Word uz stariji PDF je isto izdanje, pa odlaze sve njegove adrese. */
export function vazece(nalazi, redci) {
  const starije = new Set(redci.flatMap((r) => r.starije.flatMap((x) => [x.url, ...(x.oblici ?? [])]).map((u) => `${r.ustanova} ${u}`)));
  const sha = new Set(nalazi.filter((n) => n.sha && starije.has(`${n.ustanova} ${n.url}`)).map((n) => `${n.ustanova} ${n.sha}`));
  return nalazi.filter((n) => !starije.has(`${n.ustanova} ${n.url}`) && !sha.has(`${n.ustanova} ${n.sha}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mapa = process.argv[2];
  if (!mapa) throw new Error('node inacice.mjs <mapa izlaza>');
  const nalazi = readFileSync(join(mapa, 'upute.jsonl'), 'utf8').split('\n').filter((r) => r.trim()).map((r) => JSON.parse(r));
  const { redci, sazetak } = inacice(nalazi);
  writeFileSync(join(mapa, 'inacice.jsonl'), redci.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const ostaje = vazece(nalazi, redci);
  writeFileSync(join(mapa, 'vazece.jsonl'), ostaje.map((n) => `${JSON.stringify(n)}\n`).join(''));
  console.log(JSON.stringify({ ...sazetak, vazecih: ostaje.length }));
}
