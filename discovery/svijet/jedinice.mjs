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

/** Rijec koja imenuje sastavnicu na jezicima izvan hrvatskog kruga; u naslovu weba razdvaja naziv od slogana i izbornika. */
const SASTAVNICA = /\bufr\b|facultat|college|school|facult|institut|academy|department|universit|faculdade|escola|departamento|fakult|fachbereich|hochschule|[eé]cole|d[eé]partement|dipartiment|facolt[aà]|facultad|escuela|学部|研究科|研究院|学府|学群|学環|学院/i;
const UVOD = /^(?:[├└|:\s]+|(?:website|webseite|homepage|startseite) (?:der|des|von) |startseite *[-–:]? *(?=\p{Lu})|(?:visit |official )?web ?(?:site|サイト)(?: [–-])? |(?:home(?:page)?|welcome to) *[-–:]? *(?=\p{Lu}))+/iu;
/** Naslov stranice koja pripada fakultetu, ali ga ne predstavlja: upisi, natjecaji, prijava, laboratorij, centar. */
const NIJE_SASTAVNICA = /https?:|\b(?:admissions? (?:open|announce|brochure)|online admission|apply |applications? invited|e-tender|login\b|log in|anmeldeseite|moodle|studip|e-learning|lernplattform|jobs|karriere|bewerbung|wiki\b|intranet|bibliothek\b|biblioth[eè]que|beratungstermin|professur|sch[uü]lerschaft|hochschulranking|paym?ent|blog|repository|recruit|positions at|catalogue|examinations?\b|nodal officer|placement|scholarship|iqac|activity report|journal\b|robotics club|registration for|entrance exam|executive education|idea lab|office|regulations|educational experiences|master's (?:course|program)|graduating cohort)|\((?:master|doctorate)[,)]|^(?:centro|n[uú]cleo|membro|plataforma|servi[cç]o|associa[cç]|[A-Z+]{3,}(?: [-–] | )?centro|inforestudante|instituto de (?:investiga|engenharia de sistemas|telecom))|école professionnelle|escuela profesional|^école$/i;
/** Njemacka i francuska rijec za fakultet stoji i u vijestima i u izbornicima, pa ondje naziv mora i poceti kao fakultet. */
const DE_FR = /fakultät|fachbereich|hochschul|faculté|[eé]cole/iu;
const FAKULTET_DE_FR = /^(?:(?:(?!der |des |den |die |zu |zur |food )[\p{L}-]+(?:,| und| u\.)? ){0,4}fakultät(?: (?:für|der|[\p{Lu}(I]).{3,80})?|fachbereich (?!campus)(?:\d+|[\p{Lu}].{3,70}|für .{3,60})|(?:kunst|musik)?hochschule (?:für|der) .{3,60}|faculté (?:de|des|du|d['’]).{3,70}|(?:haute )?[eé]cole (?!doctorale)(?:de|des|du|d['’]|nationale|polytechnique|supérieure).{3,70}|(?:HE\w+ ?[-|–] )?haute [eé]cole .{3,70})$/iu;
const NIJE_DE_FR = /prüfungsamt|dekanat|veranstaltung|forschung an|labore|studieren|ranking|leitbild|verein|geschichte der|aktuell|willkommen|portal|newsletter|shop|audit|stellen|professional school of|corps enseignant|lettre|admission|rapport|conseil|association|liste/i;
/** "Home | School of Law | RK University, Best University" je "School of Law"; naslov bez sastavnice daje prazan naziv. */
export function nazivIzNaslova(n) {
  if (NIJE_SASTAVNICA.test(n)) return '';
  const dijelovi = n.split(/\s*[|｜]\s*|\s+I\s+(?=\p{Lu}\p{Ll})|\s*::\S*\s*/u).map((d) => d.replace(UVOD, '').trim()).filter((d) => d && !/^(?:home(?:page)?|startseite|accueil|website|campus)$/i.test(d));
  if (dijelovi.length < 2) return uredanFakultet(dijelovi[0] ?? '');
  if (dijelovi.some((d) => NIJE_SASTAVNICA.test(d))) return '';
  const prvi = dijelovi.find((d) => SASTAVNICA.test(d) && !/^(?:best|top|leading)\b/i.test(d));
  return uredanFakultet(prvi ?? '');
}
/** Isto za romanske jezike: "Actividades de la Facultad", "Sito del Dipartimento" i "Escuelas de Verano" nisu fakulteti. */
const ROMANSKI = /\bufr\b|facultad|facultat|facultade|escuela|escola |dipartiment|facolt[aà]|scuola/iu;
const FAKULTET_ROMANSKI = /^(?:[A-Z][\p{L}]{1,8}[.:]? [-–]? ?)?(?:UFR|facultad|facultat|facultade|escuela|escola|dipartimento|facolt[aà]|scuola|struttura di raccordo) (?!y |e |virtual|de verano|estiva|della funzione|professional|infantil)[\p{L}\d"“'].{2,90}$/iu;
function uredanFakultet(n) {
  if (ROMANSKI.test(n)) {
    const naziv = n.replace(/ ?(?:&lt;|<)br ?\/?(?:&gt;|>) ?/gi, " ").replace(/ ?\((?:s'obre|se abre|abre en|apre in)[^)]*\)?/i, '').trim();
    return FAKULTET_ROMANSKI.test(naziv) ? naziv : '';
  }
  if (!DE_FR.test(n)) return n;
  // "Website der Rechtswissenschaftlichen Fakultät": bez uvoda naziv je u prvom padezu.
  const naziv = n.replace(/^Zur (?=Fakultät)/, '').replace(/ Zur Webseite .*$/, '').replace(/^(.{8,}?) [-–] \1.*$/u, '$1').replace(/^((?:[\p{L}-]+ (?:und )?){0,3}[\p{L}-]+(?:isch|lich))en (?=Fakultät)/u, '$1e ');
  return FAKULTET_DE_FR.test(naziv) && !NIJE_DE_FR.test(naziv) ? naziv : '';
}

/**
 * Isti fakultet sveuciliste cesto poveze i s pomocnim adresama (imenik, raspored, repozitorij) pod istim nazivom.
 * Ostaje najkraca adresa: "fmk.utb.cz", a ne "diplomky.fmk.utb.cz". Samo sveuciliste (prva jedinica) ostaje uvijek.
 */
export function jedanPoNazivu(ustanove) {
  return ustanove.map((u) => {
    const druge = u.sastavnice.slice(1).map((s) => ({ ...s, naziv: bezDodatka(nazivIzNaslova(nazivBezOsobe(cistiNaziv(s.naziv)).replace(/ ?arrow_\w+$/, ''))) }));
    const ostale = druge.filter((s) => s.naziv && jeNaziv(s.naziv) && svedi(s.naziv) !== svedi(u.naziv ?? ''));
    const najbolja = new Map();
    for (const s of ostale) {
      const k = svedi(s.naziv); const dosad = najbolja.get(k);
      if (!dosad || adresa(s).length < adresa(dosad).length) najbolja.set(k, s);
    }
    return { ...u, sastavnice: [...u.sastavnice.slice(0, 1).map((s) => ({ ...s, naziv: cistiNaziv(s.naziv) })), ...ostale.filter((s) => najbolja.get(svedi(s.naziv)) === s)] };
  });
}

/** Indija ima dvanaest ustanova "Government Medical College". Druga i svaka sljedeca dobiva broj, a njezine jedinice isti pocetak oznake. */
function razlikujUstanove(ustanove) {
  const vid = new Set();
  return ustanove.map((u) => {
    let id = u.id; for (let n = 2; vid.has(id); n += 1) id = `${u.id}-${n}`;
    vid.add(id);
    return id === u.id ? u : { ...u, id, sastavnice: u.sastavnice.map((s) => ({ ...s, id: s.id.startsWith(`${u.id}-`) ? id + s.id.slice(u.id.length).replace(/^-sve-\d+$/, '-sve') : s.id })) };
  });
}

/**
 * Sveuciliste na svojim stranicama navodi i fakultete drugih sveucilista. Takav fakultet ide ustanovi cija je to
 * domena. Oznaka je kljuc pod kojim se cuvaju nalazi, pa bi dvije iste oznake pregazile jedna drugu.
 */
export function urediJedinice(popis) {
  const ustanove = razlikujUstanove(popis);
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
