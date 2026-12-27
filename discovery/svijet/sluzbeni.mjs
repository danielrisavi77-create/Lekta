/**
 * Sluzbeni registar visokih ucilista jedne drzave, i usporedba s nasim popisom.
 *   node discovery/svijet/sluzbeni.mjs rs me si mk
 * Svaka drzava ima citac koji vraca iste zapise: { ustanova, naziv, web, dozvola }. Registar je mjerilo
 * potpunosti, ali nije jedini izvor: jedinica koje u njemu nema (cesto privatna) ostaje kao `izvanRegistra`.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { USER_AGENT } from '../../scripts/source-watch/fetcher.mjs';

const pokreni = promisify(execFile);
const CIR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'dj', ѓ: 'g', е: 'e', ж: 'z', з: 'z', ѕ: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', ќ: 'k', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's' };
/** Isti naziv na cirilici i latinici, s crticama i navodnicima ili bez njih, daje isti kljuc. */
const MAPA = path.dirname(fileURLToPath(import.meta.url));
export const kljuc = (naziv) => naziv.toLowerCase().replace(/[\u0400-\u04ff]/g, (z) => CIR[z] ?? z).replace(/đ/g, 'dj')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const domena = (web) => { try { return new URL(web).hostname.replace(/^www\d?\./, ''); } catch { return ''; } };
/** Adresa bez jezika i pocetne stranice: dvije jedinice na istoj domeni razlikuju se putanjom. */
const adresa = (web) => { try { const u = new URL(web); return domena(web) + u.pathname.replace(/\/(index\.\w+|home|naslovna|(sr|en|mk|me|sl|lat|cir)(-\w+)?)?\/?$/i, '').toLowerCase(); } catch { return ''; } };
const cist = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '\n').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .split('\n').map((r) => r.replace(/\s+/g, ' ').trim()).filter(Boolean);

async function dohvati(url, pokusaj = 0) {
  const r = await fetch(url, { signal: AbortSignal.timeout(90_000), headers: { 'user-agent': USER_AGENT } });
  // Zastita od prometa vraca prolaznu stranicu "One moment" s kodom 200; zato se malo priceka i pita jos jednom.
  const prolazna = /html/.test(r.headers.get('content-type') ?? '') && /<title>\s*(One moment|Just a moment|Loader)/i.test(await r.clone().text());
  if (r.ok && !prolazna) return r;
  if (pokusaj === 3) throw new Error(`${url}: ${prolazna ? 'zastita od automatskog pristupa' : `HTTP ${r.status}`}`);
  await new Promise((ok) => setTimeout(ok, 6000 * (pokusaj + 1)));
  return dohvati(url, pokusaj + 1);
}
async function pdfTekst(url) {
  const mapa = await mkdtemp(path.join(tmpdir(), 'registar-'));
  try {
    const pdf = path.join(mapa, 'a.pdf');
    await writeFile(pdf, Buffer.from(await (await dohvati(url)).arrayBuffer()));
    return (await pokreni('pdftotext', ['-layout', pdf, '-'], { maxBuffer: 1 << 28 })).stdout;
  } finally { await rm(mapa, { recursive: true, force: true }); }
}

/** Vodic NAT-a: naslov ustanove velikim slovima, a svaka jedinica ima redak "Adresa:" i "WWW:". */
export function izVodica(tekst) {
  const redci = tekst.slice(tekst.lastIndexOf('УНИВЕРЗИТЕТИ И ФАКУЛТЕТИ ЧИЈИ ЈЕ ОСНИВАЧ РЕПУБЛИКА')).split('\n').map((r) => r.replace(/\s+/g, ' ').trim());
  const zapisi = [];
  let ustanova = null, maticna = null, dozvola = true, preskoci = false;
  for (const [i, r] of redci.entries()) {
    if (/^ЈЕДИНИЦЕ ВАН СЕДИШТА/.test(r)) { preskoci = true; continue; }
    if (/^УСТАНОВЕ СА ОДУЗЕТИМ/.test(r)) { preskoci = false; dozvola = false; ustanova = null; continue; }
    if (/^(АКАДЕМИЈЕ|ВИСОКЕ ШКОЛЕ) (СТРУКОВНИХ|АКАДЕМСКИХ)/.test(r)) { ustanova = null; continue; }
    if (/УНИВЕРЗИТЕТ/.test(r) && !/ОСНИВАЧ|\(|\)|МАС|ОАС|ДАС|ЗСП|\d/.test(r) && r === r.toUpperCase() && /^(УНИВЕРЗИТЕТ |ДРЖАВНИ|КРИМИН|МЕТРОПОЛИТАН|АЛФА|ЕВРОПСКИ)/.test(r)) { ustanova = r; continue; }
    if (preskoci || !/^Адреса:/.test(r)) continue;
    // Iznad adrese stoji naziv, a izmedju mogu biti "stari naziv:" i sami stari nazivi.
    let j = i - 1;
    while (j > 0 && redci[j]) j -= 1;
    const blok = redci.slice(j + 1, i);
    const stari = blok.findIndex((b) => /^стари назив/i.test(b));
    const naziv = (stari < 0 ? blok : blok.slice(0, stari)).join(' ').replace(/^\d+ /, '').replace(/ \d{4}\. год\. .*$| -$/, '').trim();
    if (!ustanova && !/^Одсек/.test(naziv)) maticna = naziv;
    const web = redci.slice(i + 1, i + 5).map((b) => /^WWW:\s*(\S+\.\S+)/.exec(b)?.[1]).find(Boolean);
    if (naziv && !/ -$/.test(naziv)) zapisi.push({ ustanova: ustanova ?? (/^Одсек/.test(naziv) ? maticna : naziv), naziv, web: web ? `https://${web.replace(/^https?:\/\//, '')}` : null, dozvola });
  }
  return zapisi;
}

/** AKOKVO: naslov ustanove, zatim tablica njezinih jedinica s datumom reakreditacije. */
export function izAkokvo(html) {
  const r = cist(html); const zapisi = []; let ustanova = null;
  for (let i = r.findIndex((x) => x.startsWith('УСТАНОВЕ ВИСОКОГ ОБРАЗОВАЊА')) + 1; i > 0 && i < r.length; i += 1) {
    if (/^Претрага$|^Адреса$/.test(r[i])) break;
    if (/^Универзитет/.test(r[i])) ustanova = r[i].replace(/\s*[-–]\s*[А-ЯЉЊЋЂЏ]+$/, '');
    else if (/^Самостални/.test(r[i])) ustanova = null;
    else if (!/^(Назив|Бр\.|Датум|Факултет$|\d)/.test(r[i]) && /[а-яљњћђџ]{4}/i.test(r[i]) && /^\d/.test(r[i + 1] ?? '')) zapisi.push({ ustanova: ustanova ?? r[i], naziv: r[i], web: null, dozvola: true });
  }
  return zapisi;
}

/** NAKVIS: javni strojni registar; clanica pokazuje na svoju univerzu. */
export function izNakvisa(zapisi) {
  const univerza = new Map(zapisi.map((z) => [z._id, z.naziv]));
  return zapisi.map((z) => ({ ustanova: univerza.get(z.univerza) ?? z.naziv, naziv: z.naziv, web: null, kratica: z.kratica, dozvola: z.veljavnost !== false }));
}

/** AKVO: numerirane tablice ustanova; fakultete ovaj registar ne navodi. */
export function izAkvo(tekst) {
  return tekst.split('\n').map((r) => /^\s*\d+\s+(\S.*?)\s{2,}\S/.exec(r)?.[1]?.replace(/\s+/g, ' ').trim()).filter((n) => n && n.length > 6)
    .map((naziv) => ({ ustanova: naziv, naziv, web: null, dozvola: true }));
}

const CITACI = {
  rs: async () => {
    const pocetna = await (await dohvati('https://www.nat.rs/')).text();
    const url = /https?:\/\/[^"' ]+Vodi[^"']*\.pdf/i.exec(pocetna)?.[0];
    if (!url) throw new Error('nat.rs: na pocetnoj stranici nema vodica');
    const tekst = await pdfTekst(encodeURI(decodeURI(url))); const zapisi = izVodica(tekst); const rupe = neprocitano(tekst, zapisi);
    if (rupe.length) throw new Error(`rs: u vodicu su, a nisu procitane: ${rupe.join('; ')}`);
    return { izvor: encodeURI(decodeURI(url)), zapisi };
  },
  me: async () => { const izvor = 'https://akokvo.me/ustanove-visokog-obrazovanja/'; return { izvor, zapisi: izAkokvo(await (await dohvati(izvor)).text()) }; },
  si: async () => {
    const izvor = 'https://api.portal.nakvis.si/api/v1/higher-education-institutions';
    const popis = [];
    for (let p = 1, ukupno = 1; p <= ukupno; p += 1) { const d = await (await dohvati(`${izvor}?page=${p}&perPage=100&sortBy=naziv&sortOrder=asc`)).json(); popis.push(...d.data); ukupno = d.meta?.totalPages ?? d.totalPages; }
    for (let i = 0; i < popis.length; i += 12) await Promise.all(popis.slice(i, i + 12).map(async (z) => { z.univerza = (await (await dohvati(`${izvor}/${z._id}`)).json()).univerza; }));
    return { izvor, zapisi: izNakvisa(popis) };
  },
  mk: async () => { const izvor = 'https://akvo.mk/wp-content/uploads/akvo-docs/V-O-U/1-VISOKOOBRAZOVNI-USTANOVI.pdf'; return { izvor, zapisi: izAkvo(await pdfTekst(izvor)) }; },
};

/** Svaki zapis registra trazi se medju nasim jedinicama: prvo po adresi, zatim po nazivu unutar iste ustanove. */
export function uskladi(registar, ustanove, domene = {}, iste = {}) {
  const nase = ustanove.flatMap((u) => u.sastavnice.map((s) => ({ ...s, u })));
  const uzeto = new Set(); const nadeno = []; const nedostaje = [];
  const slobodna = (uvjet) => nase.find((s) => !uzeto.has(s.id) && uvjet(s));
  const ista = (a, b) => { const x = kljuc(a), y = kljuc(b); return x === y || (Math.min(x.length, y.length) > 12 && (x.includes(y) || y.includes(x))); };
  const naDomeni = (web, d) => Boolean(d) && (domena(web) === d || domena(web).endsWith(`.${d}`));
  const istaUstanova = (n, z) => ista(n.u.naziv, z.ustanova) || naDomeni(n.web, domene[z.ustanova]);
  const sami = new Map(); for (const z of registar) if (z.web) sami.set(domena(z.web), (sami.get(domena(z.web)) ?? 0) + 1);
  const isto = (a, b) => kljuc(a) === kljuc(b);
  // Prolazi idu od sigurnijeg prema slabijem kroz cijeli registar, da slican naziv ne uzme jedinicu koja drugome tocno odgovara.
  const prolazi = [
    (n, z) => iste[n.id] && z.naziv.startsWith(iste[n.id]),
    (n, z) => z.web && adresa(n.web) === adresa(z.web),
    (n, z) => z.web && domena(n.web) === domena(z.web) && sami.get(domena(z.web)) === 1,
    (n, z) => isto(n.naziv, z.naziv) && (istaUstanova(n, z) || z.ustanova === z.naziv),
    (n, z) => z.ustanova === z.naziv && domena(n.web) === domene[z.ustanova],
    (n, z) => ista(n.naziv, z.naziv) && (istaUstanova(n, z) || z.ustanova === z.naziv),
  ];
  const par = new Map();
  for (const uvjet of prolazi) for (const z of registar) {
    if (par.has(z)) continue;
    const s = slobodna((n) => !(iste[n.id] && !z.naziv.startsWith(iste[n.id])) && uvjet(n, z));
    if (s) { uzeto.add(s.id); par.set(z, s); }
  }
  // Adresa u registru zna biti zastarjela; nasa vrijedi kad smo na njoj vec citali stranicu.
  for (const z of registar) { const s = par.get(z); if (s) nadeno.push({ ...z, id: s.id, web: s.u.zapreka ? z.web ?? s.web : s.web }); else nedostaje.push(z); }
  return { nadeno, nedostaje, izvanRegistra: nase.filter((s) => !uzeto.has(s.id)).map((s) => ({ id: s.id, naziv: s.naziv, web: s.web, ustanova: s.u.naziv })) };
}

const oznaka = (t) => kljuc(t).replace(/ /g, '-').slice(0, 40).replace(/-$/, '');
const lijepo = (t) => (t === t.toUpperCase() && /[A-ZА-Я]{5}/.test(t) ? t.toLowerCase().replace(/(^|[„ -])([a-zа-яђјљњћџ])/g, (_, p, z) => p + z.toUpperCase()).replace(/ (У|И|О|За) /g, (m) => m.toLowerCase()).replace('Мб', 'МБ').replace('Бк', 'БК') : t).replace(/ - студије при.*$/i, '').trim();

/**
 * Popis za pretragu iz registra. Postojece oznake jedinica ostaju iste, jer na njih pokazuju vec procitana
 * pravila. Jedinica bez adrese ide u `bezStranice`, a jedinica izvan registra samo uz obrazlozenu odluku.
 */
export function popis(kod, zapisi, ustanove, { domene = {}, adrese = {}, clanice = {}, izvan = {}, iste = {} } = {}) {
  const svi = zapisi.filter((z) => z.dozvola).flatMap((z) => [
    { ...z, web: z.web ?? adrese[`${z.ustanova} | ${z.naziv}`] ?? (z.naziv === z.ustanova && domene[z.ustanova] ? `https://${domene[z.ustanova]}/` : null) },
    ...(z.naziv === z.ustanova ? clanice[z.ustanova]?.clanice ?? [] : []).map((c) => ({ ...c, ustanova: z.ustanova, dozvola: true })),
  ]);
  // Pravilnik sveucilista vrijedi za sve clanice, pa sveuciliste ulazi i kad ga registar navodi samo kao naslov.
  for (const [u, d] of Object.entries(domene)) if (svi.some((z) => z.ustanova === u) && !svi.some((z) => z.ustanova === u && z.naziv === u)) svi.unshift({ ustanova: u, naziv: u, web: `https://${d}/`, dozvola: true });
  const { nadeno, izvanRegistra } = uskladi(svi, ustanove, domene, iste);
  const idZa = new Map(nadeno.map((n) => [`${n.ustanova} | ${n.naziv}`, n]));
  const po = new Map(); const uzeti = new Set();
  const dodaj = (ust, s, web) => {
    const u = po.get(ust) ?? { naziv: lijepo(ust), sastavnice: [], bezStranice: [] }; po.set(ust, u);
    if (!web) { u.bezStranice.push(s.naziv); return; }
    let id = s.id ?? `${kod}-${oznaka(lijepo(ust))}${kljuc(s.naziv) === kljuc(ust) ? '' : `-${oznaka(s.naziv)}`}`;
    for (let n = 2, osnova = id; uzeti.has(id); n += 1) id = `${osnova}-${n}`;
    uzeti.add(id); u.sastavnice.push({ id, naziv: s.naziv, web });
  };
  for (const z of svi) { const n = idZa.get(`${z.ustanova} | ${z.naziv}`); dodaj(z.ustanova, { id: n?.id, naziv: lijepo(z.naziv) }, n?.web ?? z.web); }
  for (const s of izvanRegistra.filter((x) => izvan[x.id])) dodaj(s.ustanova, s, s.web);
  const jezici = { rs: ['sr'], me: ['sr', 'hr'], si: ['sl'], mk: ['mk', 'sq', 'en'] }[kod] ?? ['en'];
  return {
    ustanove: [...po.values()].map((u) => ({ id: `${kod}-${oznaka(u.naziv)}`, naziv: u.naziv, vrsta: /univerzi|универзи/i.test(u.naziv) ? 'univerzitet' : 'visoka skola', jezici, popisIzvor: 'registar', sastavnice: u.sastavnice, ...(u.bezStranice.length && { bezStranice: u.bezStranice }), ...(izvanRegistra.some((x) => izvan[x.id] && x.ustanova === u.naziv) && { izvanRegistra: true }) })),
    odbaceno: izvanRegistra.filter((x) => !izvan[x.id]),
  };
}

/** Vodic ima sadrzaj; sve sto je u njemu navedeno mora biti i procitano. */
export function neprocitano(tekst, zapisi) {
  const r = tekst.split('\n'); const a = r.findIndex((x) => /САДРЖАЈ/.test(x)), b = r.findIndex((x, i) => i > a && /УСТАНОВЕ СА ОДУЗ/.test(x));
  const k = zapisi.flatMap((z) => [kljuc(z.naziv), kljuc(z.ustanova)]);
  return r.slice(a + 1, b).filter((x) => /\.{4,}\s*\d+/.test(x)).map((x) => x.replace(/\.{3,}.*/, '').trim())
    .filter((x) => !/^(УВОД|УНИВЕРЗИТЕТИ И|АКАДЕМИЈЕ СТР|ВИСОКЕ|ЈЕДИНИЦЕ|УСТАНОВЕ)/.test(x) && !k.some((y) => y.includes(kljuc(x)) || (kljuc(x).includes(y) && y.length > 8)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const citaj = async (f) => JSON.parse(await readFile(path.join(MAPA, f), 'utf8'));
  const [domene, adrese, clanice, izvan, iste] = await Promise.all(['domene', 'adrese', 'clanice', 'izvan-registra', 'iste'].map((f) => citaj(`sluzbeni/${f}.json`)));
  // Pad jednog registra ne zaustavlja ostale drzave; njezin stari popis ostaje.
  const ishodi = await Promise.allSettled(process.argv.slice(2).filter((a) => !a.startsWith('--')).map(async (kod) => {
    const { izvor, zapisi } = await CITACI[kod]();
    if (!zapisi.length) throw new Error(`${kod}: registar je prazan, citac vise ne odgovara stranici`);
    const danas = new Date().toISOString().slice(0, 10);
    await writeFile(path.join(MAPA, `sluzbeni/${kod}.json`), `${JSON.stringify({ zemlja: kod.toUpperCase(), izvor, procitano: danas, zapisi }, null, 1)}\n`);
    const stari = await citaj(`ustanove/${kod}.json`);
    const p = popis(kod, zapisi, stari.ustanove, { domene: domene[kod], adrese: adrese[kod], clanice: clanice[kod], izvan: izvan[kod], iste: iste[kod] });
    const zbroj = (f) => p.ustanove.reduce((n, u) => n + f(u), 0);
    console.log(`${kod}: registar ${zapisi.length} (${zapisi.filter((z) => !z.dozvola).length} bez dozvole) -> ${p.ustanove.length} ustanova, ${zbroj((u) => u.sastavnice.length)} jedinica, ${zbroj((u) => u.bezStranice?.length ?? 0)} bez stranice; izvan registra i odbaceno ${p.odbaceno.length}`);
    for (const u of p.ustanove) if (u.bezStranice) console.log(`  bez stranice: ${u.naziv}: ${u.bezStranice.join('; ')}`);
    if (process.argv.includes('--odbaceno')) for (const x of p.odbaceno) console.log(`  odbaceno: ${x.id} | ${x.naziv.slice(0, 60)} ${x.web}`);
    if (process.argv.includes('--zapisi')) await writeFile(path.join(MAPA, `ustanove/${kod}.json`), `${JSON.stringify({ zemlja: kod.toUpperCase(), provjereno: danas, napomena: `Popis je slozen iz sluzbenog registra: ${izvor}`, ustanove: p.ustanove }, null, 1)}\n`);
  }));
  for (const i of ishodi) if (i.status === 'rejected') { console.error(String(i.reason?.message ?? i.reason)); process.exitCode = 1; }
}
