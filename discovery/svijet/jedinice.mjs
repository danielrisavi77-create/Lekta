/** Uredan popis jedinica jedne zemlje: svaka web-adresa jednom, kod prave ustanove i s vlastitom oznakom. */
import { belongsTo } from '../../scripts/source-watch/core.mjs';
import { nazivBezOsobe } from './osobe.mjs';
import { svedi } from './pojmovi.mjs';

const otkodiraj = (t) => { try { return decodeURIComponent(t); } catch { return t; } };
export const oznaka = (t) => svedi(otkodiraj(t)).replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
const domacin = (web) => new URL(web).hostname.replace(/^www\./, '');
const adresa = (s) => (s.podstranica ? s.web.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '') : domacin(s.web));

const ZNAKOVI = { amp: '&', quot: '"', apos: "'", nbsp: ' ' };
const naglasci = { acute: '\u0301', caron: '\u030c', uml: '\u0308', grave: '\u0300', circ: '\u0302', tilde: '\u0303', cedil: '\u0327', ring: '\u030a' };
/** Dio stranica u nazivu poveznice nosi HTML zapise ("l&eacute;karsk&aacute;"). */
export const cistiNaziv = (t) => t.replace(/&#(x?)([0-9a-f]+);/gi, (_, h, n) => String.fromCodePoint(parseInt(n, h ? 16 : 10)))
  .replace(/&([a-z])(acute|caron|uml|grave|circ|tilde|cedil|ring);/gi, (_, z, n) => (z + naglasci[n.toLowerCase()]).normalize('NFC'))
  .replace(/&(amp|quot|apos|nbsp);/g, (_, z) => ZNAKOVI[z]).replace(/\s+/g, ' ').trim();

/** Japanska poveznica nema razmaka ni velikog slova, pa "工学部" i vijest koja ga spominje pogadjaju isti uzorak. Naziv je kratak i zavrsava vrstom sastavnice. */
const JAPANSKI = /[\u3040-\u30ff\u4e00-\u9fff]/;
const JAPANSKA_SASTAVNICA = /^[^\d。、「」【】]{1,24}(?:学部|研究科|研究院|学府|学群|学域|学環|大学院|学科|専攻|コース)(?:[ (（][A-Za-z .,&)）-]*)?(?: ?arrow\w*)?$/;
const jeNaziv = (n) => !JAPANSKI.test(n) || JAPANSKA_SASTAVNICA.test(n) && !OPCENITO.test(n) && !/同窓会|附属|付属|紀要|寄附|入試|選抜/.test(n);

/** "農学部オリジナルサイトへ" i "医学部医学科（詳細はこちら）" su fakultet s dodatkom poveznice, a "学部ホームページ" nije nijedan. */
const DODATAK = /(?:\s*[（(][^（）()]*[）)]|\s*(?:の)?(?:オリジナルサイト|公式サイト|公式ホームページ|ホームページ|ウェブサイト|Webサイト|サイト|ページ|HP|トップ)(?:へ|はこちら)?)+$/i;
const bezDodatka = (n) => (JAPANSKI.test(n) ? n.replace(DODATAK, '').trim() || n : n);
const OPCENITO = /^(?:大学|各|全)?(?:学部|研究科|大学院|学科|専攻|コース)(?:[・･\/ ]*(?:学部|研究科|大学院|学科|専攻|コース))*$/;

/**
 * Isti fakultet sveuciliste cesto poveze i s pomocnim adresama (imenik, raspored, repozitorij) pod istim nazivom.
 * Ostaje najkraca adresa: "fmk.utb.cz", a ne "diplomky.fmk.utb.cz". Samo sveuciliste (prva jedinica) ostaje uvijek.
 */
export function jedanPoNazivu(ustanove) {
  return ustanove.map((u) => {
    const [sve, ...druge] = u.sastavnice.map((s) => ({ ...s, naziv: bezDodatka(nazivBezOsobe(cistiNaziv(s.naziv)).replace(/ ?arrow_\w+$/, '')) }));
    const ostale = druge.filter((s) => jeNaziv(s.naziv));
    const najbolja = new Map();
    for (const s of ostale) {
      const k = svedi(s.naziv); const dosad = najbolja.get(k);
      if (!dosad || adresa(s).length < adresa(dosad).length) najbolja.set(k, s);
    }
    return { ...u, sastavnice: [sve, ...ostale.filter((s) => najbolja.get(svedi(s.naziv)) === s)] };
  });
}

/**
 * Sveuciliste na svojim stranicama navodi i fakultete drugih sveucilista. Takav fakultet ide ustanovi cija je to
 * domena. Oznaka je kljuc pod kojim se cuvaju nalazi, pa bi dvije iste oznake pregazile jedna drugu.
 */
export function urediJedinice(ustanove) {
  const domene = ustanove.map((u) => domacin(u.sastavnice[0].web));
  const vlasnik = (web) => {
    const moguce = domene.map((d, i) => ({ d, i })).filter(({ d }) => belongsTo(domacin(web), [d])).sort((a, b) => b.d.length - a.d.length);
    return moguce[0]?.i;
  };
  const adrese = new Set(); const oznake = new Set(); const jedinice = ustanove.map(() => []);
  const stavi = (i, s, osnova) => {
    if (adrese.has(adresa(s))) return;
    let id = osnova; for (let n = 2; oznake.has(id); n += 1) id = `${osnova}-${n}`;
    adrese.add(adresa(s)); oznake.add(id); jedinice[i].push({ ...s, id });
  };
  const tudje = [];
  ustanove.forEach((u, i) => u.sastavnice.forEach((s, j) => {
    const pravi = j === 0 ? i : vlasnik(s.web) ?? i;
    if (pravi !== i && domene[pravi] !== domene[i]) tudje.push([pravi, s]);
    else stavi(i, s, s.podstranica ? `${u.id}-${oznaka(new URL(s.web).pathname)}` : s.id);
  }));
  for (const [i, s] of tudje) stavi(i, s, `${ustanove[i].id}-${oznaka(domacin(s.web).split('.')[0])}`);
  return ustanove.map((u, i) => ({ ...u, sastavnice: jedinice[i] })).filter((u) => u.sastavnice.length);
}
