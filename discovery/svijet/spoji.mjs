/**
 * Povezuje brzi crawler (scripts/svijet-crawler) s nalazima po fakultetu: njegovi se kandidati ponovno citaju
 * nasim strozim mjerilom i dodaju u nalazi/<kod>.json, odakle `pravila.mjs` izvlaci vrijednosti s citatom.
 *
 *   node discovery/svijet/spoji.mjs <mapa-kruga> si,ba
 *
 * Kandidat koji ovdje ne propisuje oblikovanje ne ulazi. Poznati nalazi ostaju; brzi krug nista ne brise.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { belongsTo, decoded, pageKey, siteOf } from '../../scripts/source-watch/core.mjs';
import { createFetcher } from '../../scripts/source-watch/fetcher.mjs';
import { createReader } from '../../scripts/source-watch/reader.mjs';
import { fileMightNamePerson } from '../../scripts/source-watch/text.mjs';
import { cistiNaziv } from './jedinice.mjs';
import { imaIme } from './osobe.mjs';
import { jePravilo, sastaviPojmove, svedi } from './pojmovi.mjs';
import { bezPonavljanja, imaPravila, procitajDokument, stanje, zadrziPoznato } from './pretrazi.mjs';

const MAPA = dirname(fileURLToPath(import.meta.url));
const PO_JEDINICI = 12;

const CASOPIS = /(?:^|[.\/])(?:revistas?|periodicos?|journals?|ojs|dergi\w*|czasopisma)(?:[.\/-]|$)|dergipark|\/about\/submissions|\/index\.php\/[^/]+\/(?:about|article|libraryFiles)/i;
const TUDJI_RAD = /versao (?:da banca|final)|(?:tese|dissertacao|tcc|monografia) final\b|versao corrigida|final version of/;
/** "Tese - Ime Prezime 2022": vrsta rada, ime i godina, a nijedna rijec o uputi. */
const NAZIV_RADA = /^(?:tese|dissertacao|tez|disertace|rozprawa) (?:de |d[ao] )?[a-z]+ [a-z]+(?: [a-z]+)* \d{4}\b/;
/** Poveznica je katkad slika ili ima prijelome redaka; bez teksta naslov je ime datoteke. */
const naslovDokumenta = (naziv, putanja) => (cistiNaziv(String(naziv ?? '').replace(/<[^>]*(?:>|$)/g, ' ')) || decoded(putanja).split('/').filter(Boolean).at(-1) || '').slice(0, 160);

/**
 * Kandidati po jedinici. Isti dokument brzi crawler prijavi i sveucilistu i fakultetu, pa pripada jedinici ciji je
 * to web; dokument s tudje ili nepoznate domene ostaje onome tko ga je nasao.
 */
export function rasporedi(upute, ustanove) {
  const jedinice = ustanove.flatMap((u) => u.sastavnice.map((s) => ({ s, u })));
  const weba = jedinice.filter(({ s }) => !s.podstranica).map(({ s }) => ({ id: s.id, host: siteOf(new URL(s.web).hostname) })).sort((a, b) => b.host.length - a.host.length);
  const pojmovi = new Map(ustanove.map((u) => [u.id, sastaviPojmove(u.jezici)]));
  const po = new Map(jedinice.map(({ s, u }) => [s.id, { s, u, kandidati: new Map() }]));
  const red = { upute: 0, mozda: 1 };
  for (const x of [...upute].sort((a, b) => (red[a.presuda] ?? 2) - (red[b.presuda] ?? 2))) {
    // "vanjsko" je poveznica na tudji spremnik (SharePoint, Drive) koji crawler nije otvorio, pa nema sto citati.
    if (!po.has(x.ustanova) || x.presuda === 'vanjsko') continue;
    const { hostname, pathname } = new URL(x.url);
    const cilj = po.get(weba.find((w) => belongsTo(hostname, [w.host]))?.id ?? x.ustanova);
    // Neovisna provjera 26. 12. 2026.: "upute" su tocne 102 od 113, a "mozda" samo 10 od 47. Zato uz "mozda" i naziv mora govoriti o uputi za rad.
    if (x.presuda !== 'upute' && !jePravilo(String(x.naziv ?? ''), decoded(pathname), pojmovi.get(cilj.u.id))) continue;
    // Upute autorima casopisa i konacna verzija neciji rada nisu uputa za pisanje rada; druga uz to zna nositi ime studenta.
    const datoteka = svedi(decoded(pathname).split('/').at(-1)); const tekst = svedi(cistiNaziv(String(x.naziv ?? ''))); const kuca = `${cilj.u.naziv} ${cilj.s.naziv}`;
    if (CASOPIS.test(`${hostname}${pathname}`) || [tekst, datoteka].some((t) => TUDJI_RAD.test(t) || (NAZIV_RADA.test(t) && !pojmovi.get(cilj.u.id).pravilo.test(t))) || imaIme(datoteka, kuca)) continue;
    // Ime u naslovu poveznice moze biti dekan koji je potpisao odluku; uputa tada ostaje, ali pod imenom datoteke.
    const saImenom = imaIme(tekst, kuca);
    if (saImenom && (/^(?:tese|disser|disert|tez|praca|rozprawa|diplom|tcc|monogra)/.test(tekst) || !jePravilo('', datoteka, pojmovi.get(cilj.u.id)))) continue;
    // Naziv datoteke moze nositi ime studenta; takva adresa ne ide u javni repozitorij.
    if (/\.(?:pdf|docx?|odt|rtf)$/i.test(pathname) && !jePravilo('', decoded(pathname.split('/').at(-1)), pojmovi.get(cilj.u.id)) && fileMightNamePerson(x.url)) continue;
    if (cilj.kandidati.size < PO_JEDINICI) cilj.kandidati.set(pageKey(x.url), { url: x.url, naslov: naslovDokumenta(saImenom ? '' : x.naziv, pathname) });
  }
  return [...po.values()].map(({ s, kandidati }) => ({ s, kandidati: [...kandidati.values()] }));
}

/** Nalaz jedinice nakon brzog kruga: stari dokumenti ostaju, a novi ulaze samo ako propisuju oblikovanje ili su sken. */
export function dopuni(staro, s, web, procitano) {
  const vrijede = procitano.filter((d) => imaPravila(d.oblik) || d.sken);
  const osnova = staro ?? { id: s.id, naziv: s.naziv, web: s.web, stranica: web?.zahtjeva ?? 0, zapreka: !web ? 'nije obidjeno' : web.stanje === 'u redu' ? null : web.stanje, dokumenti: [] };
  const { dokumenti } = zadrziPoznato({ dokumenti: vrijede }, osnova);
  const n = { ...osnova, dokumenti: bezPonavljanja(dokumenti) };
  return { ...n, stanje: stanje(n) };
}

const jsonl = (put) => readFileSync(put, 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r));

async function main() {
  const [krug, kodovi] = process.argv.slice(2);
  if (!krug || !/^[a-z]{2}(,[a-z]{2})*$/.test(kodovi ?? '')) throw new Error('node discovery/svijet/spoji.mjs <mapa-kruga> si,ba');
  const upute = jsonl(join(krug, 'upute.jsonl')); const webovi = new Map(jsonl(join(krug, 'webovi.jsonl')).map((w) => [w.id, w]));
  const proxy = process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1';
  const fetcher = createFetcher({ delayMs: 600, timeoutMs: 15_000, globalLimit: 24, budgetMs: 3_600_000, ...(proxy && { resolveHost: async () => [] }) });
  const citaci = Array.from({ length: 6 }, () => createReader());
  for (const kod of kodovi.split(',')) {
    const popis = JSON.parse(readFileSync(join(MAPA, 'ustanove', `${kod}.json`), 'utf8'));
    const izlaz = join(MAPA, 'nalazi', `${kod}.json`);
    const prije = new Map((existsSync(izlaz) ? JSON.parse(readFileSync(izlaz, 'utf8')).nalazi : []).map((n) => [n.id, n]));
    const red = rasporedi(upute, popis.ustanove);
    const novo = new Array(red.length); let i = 0;
    await Promise.all(Array.from({ length: 24 }, async (_, r) => {
      while (i < red.length) {
        const j = i++; const { s, kandidati } = red[j]; const poznato = new Set((prije.get(s.id)?.dokumenti ?? []).map((d) => pageKey(d.url)));
        const procitano = [];
        for (const k of kandidati) if (!poznato.has(pageKey(k.url))) procitano.push(await procitajDokument(k, { fetcher, reader: citaci[r % citaci.length] }));
        novo[j] = dopuni(prije.get(s.id), s, webovi.get(s.id), procitano);
      }
    }));
    writeFileSync(izlaz, `${JSON.stringify({ zemlja: popis.zemlja, pregledano: new Date().toISOString().slice(0, 10), nalazi: novo }, null, 1)}\n`);
    const zbroj = {}; for (const n of novo) zbroj[n.stanje] = (zbroj[n.stanje] ?? 0) + 1;
    console.log(kod, JSON.stringify(zbroj), `dokumenata ${novo.reduce((a, n) => a + n.dokumenti.length, 0)}`);
  }
  citaci.forEach((c) => c.close());
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
