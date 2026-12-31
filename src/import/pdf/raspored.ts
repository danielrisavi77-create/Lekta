/** Iz redaka s polozajem u model rada: mjere, odlomci, naslovi, sadrzaj, fusnote, tablice i slike. */
import { jeCmTekst, mjereFonta, opisiFont, prepoznajProgram, velicina, type Font } from './fontovi';
import { jeOznaka, oznaciPopise, type NizPopisa, type Oznaka, type Popis } from './popisi';
import { bezOkvira, najcesce, sloziDijakritike, tekstRijeci, uOkviru, uRetke } from './retci';
import { nadjiTablice, tekstCelije } from './tablice';
import { NAJVISE_ZNAKOVA_UZ_SLIKU, prekoStranice, RUB, type Celija, type Okvir, type PdfMedij, type PdfProducer, type PdfSirovo, type PdfTablica, type Redak, type Rijec, type SlikaStranice, type SpojCelija } from './tipovi';

export interface Dio {
  t: string;
  /** Prazno ime znaci osnovni font rada (matematika i nepoznati fontovi). */
  font: string;
  vel: number;
  bold: boolean;
  italic: boolean;
  indeks: boolean;
  fusnota?: number;
}
interface Odlomak {
  vrsta: 'p';
  dijelovi: Dio[];
  tekst: string;
  /** Razina naslova; 0 je obican odlomak. */
  naslov: number;
  /** Razina stavke sadrzaja; 0 znaci da nije stavka. */
  sadrzaj: number;
  stranicaStavke: string;
  poravnanje: 'both' | 'left' | 'center';
  visecaUvlaka: boolean;
  /** Redak s velikim prazninama (zaglavlje tablice bez crta), pa nije naslov. */
  uStupcima: boolean;
  novaStranica: boolean;
  stranica: number;
  /** Moguca oznaka stavke; `oznaciPopise` odlucuje je li to popis. */
  oznaka?: Oznaka;
  popis?: Popis;
}
/** `redovi` i `dijelovi` su sadrzaj istih celija: cisti tekst i njegovo oblikovanje. */
interface Tablica { vrsta: 't'; stupci: number[]; spojevi: SpojCelija[]; rubovi: number[][]; redovi: string[][]; dijelovi: Dio[][][]; zaglavlje: number; stranica: number }
interface Slika {
  vrsta: 's'; w: number; h: number; stranica: number;
  /** Redni broj u `Rad.mediji`; bez njega ostaje prazan okvir. */
  medij?: number;
  rez?: SlikaStranice['rez'];
  poravnanje?: 'left' | 'center' | 'right';
  /** Stoji u istom retku s prethodnom slikom. */
  uRetku?: boolean;
}
export type Element = Odlomak | Tablica | Slika;

/** Niz stranica s istim nacinom numeriranja. */
export interface Odsjecak { od: number; oblik: 'decimal' | 'lowerRoman' | 'upperRoman' | null; pocetak: number | null }

export interface Rad {
  producer: PdfProducer;
  elementi: Element[];
  mediji?: PdfMedij[];
  popisi?: NizPopisa[];
  fusnote: { id: number; dijelovi: Dio[] }[];
  font: string;
  fontNepoznat: boolean;
  velicina: number;
  prored: number;
  proredFusnota: number | null;
  /** Gore, desno, dolje, lijevo, u centimetrima. */
  margine: [number, number, number, number];
  stranica: number;
  format: [number, number];
  odsjecci: Odsjecak[];
  polozajBroja: 'left' | 'center' | 'right';
  brojUZaglavlju: boolean;
  omotnica: boolean;
  /** Ima li dovoljno punih stranica da se vidi rub ispisa. */
  rubSiguran: boolean;
}

const POPIS_TOCAKA = /(?:\.\s?){4,}|…{2,}|_{4,}|(?:·\s?){4,}/;
const BROJ_STRANICE = /^(?:[-\u2013|]\s*)?(?:str(?:anica|\.)?\s*)?(\d{1,4}|[ivxlc]{1,7}|[IVXLC]{1,7})(?:\s*(?:\/|od)\s*\d{1,4})?\.?(?:\s*[-\u2013|])?$/;
const NATPIS = /^(?:Tablica|Tabela|Slika|Grafikon|Graf|Shema|Table|Figure|Izvor|Source)\b/;
const NATUKNICA = /^(?:[•●○◦▪■□‣⁃*➢✓·]|[-\u2013\u2014](?=\s)|o(?=\s+\p{Lu})|\p{Ll}\)|\d{1,2}\))\s*/u;
/** "18)" ili "b)" na pocetku retka: oznaka stavke, ali i kraj navoda koji je otvoren u prethodnom retku. */
const OZNAKA_SA_ZAGRADOM = /^(?:\p{Ll}|\d{1,2})\)/u;
const ZAVRSENA = /[.!?:]\W*$/;
const ZNANI = /^(?:\d+\.?\s*)?(?:uvod|zaključak|zaključci|zaključna razmatranja|literatura|popis (?:literature|slika|tablica|grafikona|priloga|kratica|oznaka|izvora)[^.]{0,30}|izvori|izvori i literatura|sadržaj|sažetak|summary|abstract|bibliografija|references|bibliography|contents|introduction|conclusion|predgovor|zahvala|prilozi|prilog|dodatak|životopis|kratice)\W*$/i;
const LITERATURA = /^(?:[\dIVX]+\.?\s*)?(?:popis )?(?:literatur[ae]|bibliografija|izvori|references|bibliography|izvori i literatura|literatura i izvori|korištena literatura)\W*$/i;
const IZA_LITERATURE = /^(?:[\dIVX]+\.?\s*)?(?:prilo|popis (?:slika|tablica|grafikona|priloga)|životopis|dodatak|dodaci|sažetak|summary|abstract)/i;
/** Pocetak numerirane stavke literature i stavke "Prezime, Ime (2014)". */
const BROJ_STAVKE = /^(?:\[\d{1,3}\]|\d{1,3}[.)](?=\s+\D))/;
const AUTOR_GODINA = /^\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+)?, \p{Lu}[^()]{0,60}\((?:\d{4}[a-z]?|n\. ?d\.|bez dat)/u;
const POCETAK = /^(?:\d+\.?\s*)?(?:uvod|sažetak|sadržaj|abstract|summary|predgovor|zahvala|introduction|contents)\W*$/i;

/** Dubina decimalnog broja na pocetku ("2.1" je 2, dodatak "A.1" takodjer); 0 kad broja nema. */
const dubina = (t: string): number => /^((?:\d+|[A-Z](?=\.\d))(?:\.\d+)*)\.?\s+\S/.exec(t)?.[1].split('.').length ?? 0;

/** Je li na kraju teksta zagrada jos otvorena. Oznake stavki ("a)") zatvaraju bez otvaranja, a zaboravljena zagrada ne vrijedi dovijeka. */
function otvorenaZagrada(t: string): boolean {
  let dubinaZagrade = 0;
  for (const c of t.slice(-300)) {
    if (c === '(') dubinaZagrade++;
    else if (c === ')') dubinaZagrade = Math.max(0, dubinaZagrade - 1);
  }
  return dubinaZagrade > 0;
}
/** Pocinje li redak stavku popisa. "(Autor, 2010:" pa "18)" je nastavak navoda, ne osamnaesta stavka. */
const pocinjeStavku = (t: string, prije: readonly Redak[]): boolean =>
  NATUKNICA.test(t) && !(OZNAKA_SA_ZAGRADOM.test(t) && otvorenaZagrada(prije.map((r) => r.t).join(' ')));

const kljuc = (t: string): string => t.toLowerCase().replace(/[^\p{L}\d]+/gu, '');
const medijan = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
const kvantil = (xs: number[], q: number): number => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0; };

/** Stari fontovi zapisuju Ž kao Ţ i Đ kao Ď; Ţ u hrvatskom tekstu ne postoji. */
const STARO_PISMO: Record<string, string> = { Ţ: 'Ž', ţ: 'ž', Ď: 'Đ', ď: 'đ' };
export const imaStaroPismo = (s: PdfSirovo): boolean => s.stranice.reduce((a, x) => a + x.znakovi.filter((z) => z.c === 'ţ' || z.c === 'Ţ').length, 0) >= 3;

interface Str { p: number; w: number; h: number; retci: Redak[]; tablice: PdfTablica[]; slike: SlikaStranice[]; crte: Okvir[]; broj: string | null; pomak: number }

export function sloziRad(s: PdfSirovo): Rad {
  const producer = prepoznajProgram(s);
  const latex = producer === 'latex';
  const fontovi = s.fontovi.map(opisiFont);
  const zaokruzi = (v: number): number => velicina(v, latex);
  const staroPismo = imaStaroPismo(s);
  let stupciPrije: number[] = [];
  let stranice: Str[] = s.stranice.map((sir, p) => {
    const znakovi = sloziDijakritike(sir.znakovi, sir.crte);
    if (staroPismo) znakovi.forEach((z, i) => {
      z.c = STARO_PISMO[z.c] ?? z.c;
      if (z.c === 'Đ' && /\p{Ll}/u.test(znakovi[i - 1]?.c ?? '') && z.x0 - znakovi[i - 1].x1 < 0.1 * z.s) z.c = 'đ';
    });
    const str = { ...sir, znakovi };
    const tablice = nadjiTablice(str, (z) => uRetke(z, fontovi, zaokruzi), () => uRetke(znakovi, fontovi, zaokruzi), stupciPrije);
    stupciPrije = tablice[tablice.length - 1]?.stupci ?? [];
    const prazna = sir.znakovi.filter((z) => z.c.trim()).length < NAJVISE_ZNAKOVA_UZ_SLIKU;
    const slike = spojiSlike(sir.slike.filter((o) => o.x1 - o.x0 > 50 && o.y1 - o.y0 > 40 && (!prekoStranice(o, sir) || (prazna && o.medij !== undefined))))
      .filter((o) => !tablice.some((t) => uOkviru(t.okvir, (o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2)));
    // Tehnicki crtez preko cijele stranice nosi sastavnicu, ne tekst rada.
    const crtez = sir.crte.length + sir.crtezi.length > 200;
    let retci = uRetke(bezOkvira(str, [...tablice.map((t) => t.okvir), ...slike]), fontovi, zaokruzi);
    // Manja slika ulazi samo kad je procitana i kad u njezinoj visini nema teksta: ikona ili znak usred retka nije slika rada.
    slike.push(...sir.slike.filter((o) => o.medij !== undefined && !(o.x1 - o.x0 > 50 && o.y1 - o.y0 > 40) && o.x1 - o.x0 > 24 && o.y1 - o.y0 > 14
      && ![...tablice.map((t) => t.okvir), ...slike].some((t) => uOkviru(t, (o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2)) && !retci.some((r) => r.y > o.y0 - 1 && r.y - 0.7 * r.s < o.y1 + 1)));
    if (crtez && !tablice.length && !retci.some((r) => r.t.length > 60 || NATPIS.test(r.t))) retci = [];
    // Vektorski graf nema sliku; prepoznaje se samo uz natpis ispod, inace bi svaki ukras bio slika.
    for (const n of retci.filter((r) => /^(?:Slika|Grafikon|Graf|Shema|Figure)\s*\d/.test(r.t))) {
      if (slike.some((o) => o.y1 < n.y && n.y - o.y1 < 60)) continue;
      const iznad = [...retci].reverse().find((r) => r.y < n.y - 1 && r.x1 - r.x0 > 0.45 * sir.w && /\p{L}{3}.{30}/u.test(r.t));
      const vrh = Math.max(iznad?.y ?? 0, ...tablice.filter((t) => t.okvir.y1 < n.y).map((t) => t.okvir.y1));
      const dijelovi = [...sir.crtezi, ...sir.crte].filter((o) => o.y0 > vrh - 2 && o.y1 < n.y);
      if (dijelovi.length < 6) continue;
      const o = { x0: Math.min(...dijelovi.map((d) => d.x0)), y0: Math.min(...dijelovi.map((d) => d.y0)), x1: Math.max(...dijelovi.map((d) => d.x1)), y1: Math.max(...dijelovi.map((d) => d.y1)) };
      if (o.x1 - o.x0 < 60 || o.y1 - o.y0 < 40) continue;
      slike.push(o);
      const u = { x0: o.x0 - 40, x1: o.x1 + 40, y0: o.y0 - 5, y1: n.y - n.s };
      retci = retci.filter((r) => !uOkviru(u, (r.x0 + r.x1) / 2, r.y));
    }
    return { p, w: sir.w, h: sir.h, retci, tablice, slike, crte: sir.crte, broj: null, pomak: 0 };
  });

  const prva = stranice[0]?.retci.map((r) => r.t).join(' ') ?? '';
  const omotnica = stranice.length > 1 && /Datum preuzimanja|Download date/i.test(prva) && /urn:nbn|Trajna poveznica|Permanent link/i.test(prva);
  if (omotnica) stranice = stranice.slice(1).map((x, p) => ({ ...x, p }));
  const n = stranice.length;
  const format = (najcesce(stranice, (x) => `${Math.round(x.w)}x${Math.round(x.h)}`) ?? '595x842').split('x').map(Number) as [number, number];
  const uFormatu = (x: Str): boolean => Math.abs(x.w - format[0]) < 2 && Math.abs(x.h - format[1]) < 2;

  makniZnakove(stranice);
  const { polozajBroja, brojUZaglavlju } = makniZaglavlja(stranice, format[0]);

  // Osnovni font i velicina: matematika ne glasuje, a znamenke Computer Moderna glasuju samo kad je on font rada.
  const sviRetci = stranice.flatMap((x) => x.retci);
  const rijeci = sviRetci.flatMap((r) => r.r.map((w) => ({ w, s: r.s })));
  const vel = najcesce(sviRetci, (r) => r.s, (r) => r.t.length) ?? 12;
  const osnovni = rijeci.filter(({ w }) => !fontovi[w.f].matematika);
  const imeFonta = najcesce(osnovni.filter(({ w }) => /\p{L}{2}/u.test(w.t)), ({ w }) => fontovi[w.f].ime, ({ w }) => w.t.length) ?? '';
  const cmJeStrani = imeFonta !== 'Latin Modern';
  const imeRijeci = (f: number): string => (fontovi[f].matematika || (cmJeStrani && jeCmTekst(s.fontovi[f].ime)) || fontovi[f].ime === imeFonta ? '' : fontovi[f].ime);
  const tijelo = (x: Str): Redak[] => x.retci.filter((r) => Math.abs(r.s - vel) < 0.6);
  const pdfVel = medijan(rijeci.filter(({ w, s: q }) => Math.abs(q - vel) < 0.6 && !w.indeks).map(({ w }) => w.s)) || vel;

  // Rubovi teksta. Dvostrani slog ima drugi lijevi rub na lijevim stranicama pa se one pomaknu.
  const sredisnje = stranice.filter((x) => uFormatu(x) && (x.p > 1 || n < 4));
  const dugi = (xs: Str[]): Redak[] => xs.flatMap(tijelo).filter((r) => r.t.length > 45);
  const lijeviRub = (xs: Str[]): number | null => {
    const d = dugi(xs);
    const m = najcesce(d, (r) => Math.round(r.x0));
    return m === undefined ? null : medijan(d.filter((r) => Math.abs(r.x0 - m) < 1).map((r) => r.x0));
  };
  const L = lijeviRub(sredisnje.filter((x) => x.p % 2 === 0)) ?? lijeviRub(sredisnje) ?? 71;
  const Lparne = lijeviRub(sredisnje.filter((x) => x.p % 2 === 1)) ?? L;
  if (Math.abs(L - Lparne) > 5 && dugi(sredisnje).length > 40) {
    for (const x of stranice) {
      if (x.p % 2 === 0) continue;
      x.pomak = L - Lparne;
      for (const r of x.retci) { r.x0 += x.pomak; r.x1 += x.pomak; for (const w of r.r) { w.x0 += x.pomak; w.x1 += x.pomak; } }
    }
  }
  const desni = dugi(sredisnje).map((r) => r.x1);
  const daleko = kvantil(desni, 0.9) - 12;
  const rubni = najcesce(desni.filter((x) => x > daleko), (x) => Math.round(x));
  const naRubu = desni.filter((x) => Math.abs(x - (rubni ?? 0)) < 1.5).length;
  const obostrano = naRubu > 0.5 * desni.length;
  const R = desni.length ? (obostrano ? medijan(desni.filter((x) => Math.abs(x - (rubni ?? 0)) < 1.5)) : kvantil(desni, 0.997)) : format[0] - 71;

  // Korak redaka i prored.
  const koraci: number[] = [];
  for (const x of stranice) {
    const q = tijelo(x);
    for (let i = 1; i < q.length; i++) {
      const d = q[i].y - q[i - 1].y;
      if (d > 0.8 * pdfVel && d < 2.7 * pdfVel && q[i - 1].t.length > 40) koraci.push(d);
    }
  }
  const korakM = najcesce(koraci, (d) => Math.round(d * 2) / 2) ?? pdfVel * 1.15;
  const korak = medijan(koraci.filter((d) => Math.abs(d - korakM) < 0.6)) || korakM;
  const mjere = mjereFonta(imeFonta);
  const prored = izracunajProred(korak, pdfVel, vel, latex, mjere.redak);

  const sadrzi = sredisnje.filter((x) => x.retci.length > 3 && x.p > 0);
  const vrhovi = sadrzi.flatMap((x) => (Math.abs(x.retci[0].s - vel) < 0.6 && !x.tablice.some((t) => t.okvir.y0 < x.retci[0].y) ? [x.retci[0].y] : []));
  const vrhM = najcesce(vrhovi, (y) => Math.round(y)) ?? kvantil(sadrzi.map((x) => x.retci[0].y), 0.1);
  // LaTeXov \topskip jednak je velicini slova; Word i LibreOffice slazu po usponu fonta.
  const gornji = (vrhovi.length ? vrhM : vrhM || 71 + pdfVel) - (latex ? 1 : mjere.uspon) * pdfVel;
  // Donja margina: najpunija stranica; prva ili dvije najdublje mogu biti iznimka.
  const dna = sadrzi.map((x) => x.retci[x.retci.length - 1].y).sort((a, b) => b - a);
  const dno = dna[Math.min(dna.length - 1, Math.floor(dna.length * 0.04))] ?? format[1] - 71 - 3;
  const cm = (x: number): number => Math.round(Math.max(0, x) / 72 * 254) / 100;
  const margine: Rad['margine'] = [cm(gornji), cm(format[0] - R), cm(format[1] - dno - (latex ? 0 : mjere.redak - mjere.uspon) * pdfVel), cm(L)];

  // Crtice na kraju retka: spajaju se kad program sam dijeli rijeci, inace je crtica dio složenice.
  const rijecnik = new Set(sviRetci.flatMap((r) => r.t.toLowerCase().match(/[\p{L}-]{4,}/gu) ?? []));
  const poznate = new Set(sviRetci.flatMap((r) => r.t.toLowerCase().match(/(?<![\p{L}\d./@_-])\p{L}+(?![\p{L}\d/@_-]|\.\S)/gu) ?? []));
  const pocetci = new Set([...poznate].flatMap((w) => Array.from({ length: Math.max(0, w.length - 4) }, (_v, i) => w.slice(0, 5 + i))));
  const strana = (w: string): number => (poznate.has(w) ? 0 : w.length > 5 && pocetci.has(w.slice(0, Math.max(5, w.length - 3))) ? 0.3 : 1);
  const krajevi = sviRetci.filter((r) => r.t.length > 45);
  const dijeli = krajevi.filter((r) => /\p{L}-$/u.test(r.t)).length > 0.02 * krajevi.length;
  const slaganje: Slaganje = { fontovi, imeRijeci, zaokruzi, latex, vel, rijecnik, strana, dijeli };

  const fusnote: Rad['fusnote'] = [];
  const { elementi, razmaciFusnota } = sloziElemente(stranice, fusnote, { ...slaganje, L, R, korak, pdfVel, obostrano, H: format[1] });
  oznaciNaslove(elementi, vel);
  // Tocka na kraju stavke sadrzaja ne razlikuje se od tockica do broja; vraca je naslov iz teksta.
  const naslovi = new Set(elementi.flatMap((e) => (e.vrsta === 'p' && e.naslov ? [e.tekst.trim()] : [])));
  for (const e of elementi) if (e.vrsta === 'p' && e.sadrzaj && e.stranicaStavke && !naslovi.has(e.tekst.trim()) && naslovi.has(`${e.tekst.trim()}.`)) {
    e.tekst = `${e.tekst.trimEnd()}.`;
    const d = e.dijelovi[e.dijelovi.length - 1];
    d.t = `${d.t.trimEnd()}.`;
  }
  const popisi = oznaciPopise(elementi);
  const velFus = medijan(fusnote.flatMap((f) => f.dijelovi.map((d) => d.vel))) || 10;
  return {
    producer, elementi, mediji: s.mediji, popisi, fusnote, font: imeFonta || 'Times New Roman', fontNepoznat: !imeFonta, velicina: vel, prored,
    proredFusnota: razmaciFusnota.length ? izracunajProred(medijan(razmaciFusnota), latex ? velFus * 72 / 72.27 : velFus, velFus, latex, mjere.redak) : null,
    margine, stranica: n, format, odsjecci: odsjecciBrojeva(stranice), polozajBroja, brojUZaglavlju, omotnica, rubSiguran: vrhovi.length >= 2 && desni.length >= 40,
  };
}

/** Znak ustanove u zaglavlju: ista slika na istom mjestu uz rub vise stranica. Na prvoj stranici ostaje. */
function makniZnakove(stranice: Str[]): void {
  const k = (o: SlikaStranice): string => `${o.medij}|${Math.round(o.y0 / 3)}|${Math.round(o.x0 / 3)}`;
  const broj = new Map<string, number>();
  const uzRub = (x: Str, o: SlikaStranice): boolean => o.medij !== undefined && (o.y1 < 0.16 * x.h || o.y0 > 0.84 * x.h);
  for (const x of stranice) for (const o of x.slike) if (uzRub(x, o)) broj.set(k(o), (broj.get(k(o)) ?? 0) + 1);
  for (const x of stranice.slice(1)) x.slike = x.slike.filter((o) => !uzRub(x, o) || (broj.get(k(o)) ?? 0) < 3);
}

/** Slike izrezane u trake (ispis u PDF) jedna su slika. */
function spojiSlike(o: readonly SlikaStranice[]): SlikaStranice[] {
  const out: SlikaStranice[] = [];
  for (const a of [...o].sort((x, y) => x.y0 - y.y0)) {
    // Procitane trake vec je spojio citac; dvije procitane slike jedna ispod druge ostaju dvije.
    const b = a.medij !== undefined ? undefined : out.find((q) => q.medij === undefined && Math.abs(q.x0 - a.x0) < 2 && Math.abs(q.x1 - a.x1) < 2 && a.y0 - q.y1 < 2);
    if (b) b.y1 = Math.max(a.y1, b.y1);
    else if (!out.some((q) => a.x0 >= q.x0 - 1 && a.x1 <= q.x1 + 1 && a.y0 >= q.y0 - 1 && a.y1 <= q.y1 + 1)) out.push({ ...a });
  }
  return out;
}

/**
 * Zaglavlja, podnozja i brojevi stranica: oznaka u PDF-u, broj na rubu ili tekst koji se ponavlja na istoj visini.
 * Prvi redak tijela je na istoj visini kao i zaglavlje, pa sama visina nije dovoljna.
 */
/** Red naziva stupaca tablice bez crta: iduca dva retka pocinju u istim stupcima. Zaglavlje stranice nema taj slijed. */
function zaglavljeTablice(r: Redak, ispod: readonly Redak[]): boolean {
  const stupci = (q: Redak): number[] => q.r.filter((w, i) => i === 0 || w.x0 - q.r[i - 1].x1 > 1.2 * q.s).map((w) => w.x0);
  const s = stupci(r);
  return s.length > 2 && ispod.length > 1 && ispod.slice(0, 2).every((q) => { const d = stupci(q); return d.length > 2 && d.every((x) => s.some((y) => Math.abs(x - y) < 3)); });
}

function makniZaglavlja(stranice: Str[], sirina: number): Pick<Rad, 'polozajBroja' | 'brojUZaglavlju'> {
  const norma = (t: string): string => t.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const bezBroja = (t: string): string => t.replace(/^\s*(?:\d{1,4}|[ivxlc]{1,7})\s+(?=\p{L})|(?<=\S)\s+(?:\d{1,4}|[ivxlc]{1,7})\s*$/gu, '').trim();
  const rubni = (x: Str): Redak[] => [...new Set([...x.retci.slice(0, 2), ...x.retci.slice(-2)])];
  const ponavljanja = new Map<string, number>();
  const visine = new Map<string, number>();
  const visina = (r: Redak): string => `${Math.round(r.y / 2)}`;
  for (const x of stranice) for (const r of rubni(x)) {
    const k = `${norma(bezBroja(r.t))}`;
    ponavljanja.set(k, (ponavljanja.get(k) ?? 0) + 1);
  }
  // Kratke biljeske ("1 Ibid.") ponavljaju se na dnu, ali su fusnote: indeks na pocetku, crta iznad ili oznaka u tekstu.
  const jeFusnota = (x: Str, r: Redak): boolean => {
    const b = /^(\d{1,3})\s/.exec(r.t)?.[1];
    return r.r[0].indeks || (b !== undefined && (x.retci.some((q) => q.r.some((w) => w.indeks && w.t === b))
      || x.crte.some((c) => c.x1 - c.x0 > 50 && c.x1 - c.x0 < 0.5 * x.w && c.y1 - c.y0 < 2 && c.y0 < r.y && c.y0 > 0.3 * x.h)));
  };
  const ponavljaSe = (r: Redak): boolean => (ponavljanja.get(norma(bezBroja(r.t))) ?? 0) >= Math.max(3, Math.min(8, stranice.length * 0.15));
  const jeBroj = (r: Redak): boolean => BROJ_STRANICE.test(r.t);
  for (const x of stranice) for (const r of rubni(x)) if ((ponavljaSe(r) && !jeBroj(r) && r.t.length > 3) || (r.art && !jeBroj(r))) visine.set(visina(r), (visine.get(visina(r)) ?? 0) + 1);
  const polozaji = new Map<'left' | 'center' | 'right', number>();
  let gore = 0;
  let dolje = 0;
  // Broj stranice mora pratiti redni broj stranice, inace bi godina ili popis brojki nestali iz teksta.
  const brojRetka = (r: Redak): string | undefined => BROJ_STRANICE.exec(r.t)?.[1] ?? (ponavljaSe(r) || r.art ? /(?:^|\s)(\d{1,4}|[ivxlc]{1,7})\s*$/.exec(r.t)?.[1] ?? /^(\d{1,4})\s/.exec(r.t)?.[1] : odvojen(r));
  // "8     POGLAVLJE 2. NASLOV": broj na rubu odvojen velikom prazninom od naslova poglavlja.
  const odvojen = (r: Redak): string | undefined => {
    const n = r.r.length;
    if (n < 2) return undefined;
    if (/^\d{1,4}$/.test(r.r[0].t) && r.r[1].x0 - r.r[0].x1 > 2 * r.s) return r.r[0].t;
    return /^\d{1,4}$/.test(r.r[n - 1].t) && r.r[n - 1].x0 - r.r[n - 2].x1 > 2 * r.s ? r.r[n - 1].t : undefined;
  };
  // Crta tablice nije crta zaglavlja, ni kad tablica nije prepoznata: tada se okomite crte nastavljaju ispod nje.
  const crtaTablice = (x: Str, c: Okvir): boolean => x.tablice.some((t) => c.y0 > t.okvir.y0 - 4 && c.y1 < t.okvir.y1 + 4)
    || x.crte.some((o) => o.x1 - o.x0 < 3 && o.y0 < c.y0 + 4 && o.y1 > c.y0 + 5 && o.x0 > c.x0 - 4 && o.x1 < c.x1 + 4);
  // Crta ispod prvog retka preko cijelog teksta (LaTeXov fancyhdr, Wordov obrub zaglavlja). Natpis pripada tablici ispod,
  // a crta tik uz osnovicu podcrtava sam redak (poveznica).
  const nadCrtom = (x: Str, r: Redak): boolean => r === x.retci[0] && !NATPIS.test(r.t)
    && x.crte.some((c) => c.x1 - c.x0 > 0.6 * x.w && c.y0 - r.y > 0.2 * r.s && c.y0 - r.y < 1.3 * r.s && !crtaTablice(x, c));
  const arapski = stranice.flatMap((x) => rubni(x).flatMap((r) => { const b = brojRetka(r); return b && /^\d+$/.test(b) ? [Number(b) - x.p] : []; }));
  const potpora = Math.min(3, stranice.length);
  const prati = (b: string, p: number): boolean => !/^\d+$/.test(b) || arapski.filter((d) => d === Number(b) - p).length >= potpora;
  for (const x of stranice) {
    const zadrzi = new Set(x.retci);
    const uzmi = (r: Redak | undefined, vrh: boolean): boolean => {
      if (!r || !zadrzi.has(r) || (!vrh && jeFusnota(x, r)) || (vrh && !r.art && zaglavljeTablice(r, x.retci.slice(x.retci.indexOf(r) + 1)))) return false;
      const m = BROJ_STRANICE.exec(r.t);
      // Godina na dnu naslovnice nije broj stranice.
      if (m && !r.art && /^(?:19|20)\d\d$/.test(m[1]) && !prati(m[1], x.p)) return false;
      const naRubu = vrh ? r.y < 0.14 * x.h : r.y > 0.86 * x.h;
      const susjed = visine.get(visina(r)) ?? 0;
      const broj = !!m && naRubu && (r.art || prati(m[1], x.p));
      const uz = odvojen(r);
      const ponovljen = naRubu && (r.art || (vrh && nadCrtom(x, r)) || (uz !== undefined && !POPIS_TOCAKA.test(r.t) && prati(uz, x.p)) || ponavljaSe(r) || susjed >= Math.max(5, stranice.length * 0.2));
      if (!broj && !ponovljen) return false;
      zadrzi.delete(r);
      const nosi = brojRetka(r);
      if (nosi && x.broj === null && prati(nosi, x.p)) {
        x.broj = nosi;
        const w = r.r.find((q) => q.t.includes(nosi) && (m || q === r.r[0] || q === r.r[r.r.length - 1])) ?? r.r[0];
        const sredina = (w.x0 + w.x1) / 2 / sirina;
        const gdje = sredina < 0.4 ? 'left' : sredina > 0.6 ? 'right' : 'center';
        polozaji.set(gdje, (polozaji.get(gdje) ?? 0) + 1);
        if (vrh) gore++; else dolje++;
      }
      return true;
    };
    for (let k = 0; k < 3 && uzmi(x.retci[k], true); k++);
    for (let k = 1; k < 4 && uzmi(x.retci[x.retci.length - k], false); k++);
    x.retci = x.retci.filter((r) => zadrzi.has(r));
  }
  const polozajBroja = [...polozaji].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'center';
  return { polozajBroja, brojUZaglavlju: gore > dolje };
}

/** Odsjecci iz otisnutih brojeva: bez broja, rimski, arapski. Broj na manje od trecine stranica nije numeriranje. */
function odsjecciBrojeva(stranice: readonly Str[]): Odsjecak[] {
  const s = stranice.map((x) => x.broj);
  if (s.filter(Boolean).length < Math.max(1, stranice.length * 0.3)) return [{ od: 0, oblik: null, pocetak: null }];
  // Pojedinacna stranica bez broja (naslov poglavlja, slika preko cijele stranice) nastavlja niz.
  const oblik = (b: string | null): Odsjecak['oblik'] => (b === null ? null : /^\d/.test(b) ? 'decimal' : /^[A-Z]/.test(b) ? 'upperRoman' : 'lowerRoman');
  const out: Odsjecak[] = [];
  let zadnji: { p: number; v: number } | null = null;
  s.forEach((b, p) => {
    const o = oblik(b);
    const v = b === null ? null : /^\d/.test(b) ? Number(b) : rimski(b);
    const t = out[out.length - 1];
    const prvi = !t;
    const promjena = !prvi && o !== null && (o !== t.oblik || (v === 1 && zadnji !== null && v - p !== zadnji.v - zadnji.p));
    const prestaje = !prvi && o === null && t.oblik !== null && s.slice(p).every((q) => q === null) && s.length - p > 3;
    if (prvi || promjena || prestaje) out.push({ od: p, oblik: o, pocetak: v });
    if (v !== null) zadnji = { p, v };
  });
  // Previse prekida znaci da brojevi nisu pouzdano procitani.
  return out.length > 6 ? [{ od: 0, oblik: 'decimal', pocetak: null }] : out;
}

function rimski(t: string): number {
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  return [...t.toLowerCase()].reduce((a, c, i, s) => a + (v[c] < (v[s[i + 1]] ?? 0) ? -v[c] : v[c]), 0);
}

/**
 * Word: korak je prored puta prirodni razmak fonta. LaTeX: korak je faktor puta `\baselineskip`, a naredba
 * `\onehalfspacing` (paket setspace) koristi faktor oko 1,24 i autor je njome zadao prored 1,5.
 */
export function izracunajProred(korak: number, pdfVel: number, vel: number, latex: boolean, redak: number): number {
  let p = korak / (pdfVel * redak);
  if (latex) {
    const osnovni: Record<number, number> = { 8: 9.5, 9: 11, 10: 12, 11: 13.6, 12: 14.5, 14: 18, 17: 22 };
    p = korak * 72.27 / 72 / (osnovni[vel] ?? vel * 1.2);
    const pola: Record<number, [number, number]> = { 10: [1.25, 1.667], 11: [1.213, 1.618], 12: [1.241, 1.655] };
    const [jedanIPol, dvostruki] = pola[vel] ?? [1.24, 1.65];
    if (Math.abs(p - jedanIPol) < 0.015) return 1.5;
    if (Math.abs(p - dvostruki) < 0.02) return 2;
  }
  for (const t of [1, 1.15, 1.5, 2]) if (Math.abs(p - t) < 0.035) return t;
  return Math.round(p * 20) / 20;
}

interface Slaganje {
  fontovi: readonly Font[];
  imeRijeci: (f: number) => string;
  zaokruzi: (s: number) => number;
  latex: boolean;
  vel: number;
  rijecnik: ReadonlySet<string>;
  /** Koliko je rijec strana prozi rada: 0 stoji u njoj, 0.3 stoji njezin drugi oblik, 1 nema je. */
  strana: (rijec: string) => number;
  dijeli: boolean;
}
interface Geometrija extends Slaganje { L: number; R: number; korak: number; pdfVel: number; obostrano: boolean; H: number }

const ADRESA = /^\(?(?:https?:\/\/|www\.|doi:|10\.\d{4})\S*$/i;
const IZA_ADRESE = /^(?:\(|\[|Pristup|Preuzeto|Accessed)/i;

/**
 * Adresa duza od retka lomi se bilo gdje: redak je tada sama adresa bez mjesta za jos jedan znak. Rijeci adrese nisu
 * rijeci proze, pa o spoju odlucuje samo sirina. Prvu rijec nastavka oznacava kao spojenu.
 */
export function spojiAdrese(retci: readonly Redak[], desno: number): Redak[] {
  let uAdresi = false;
  return retci.map((r, i) => {
    const pret = retci[i - 1];
    uAdresi = !!pret && jedanNiz(pret) && (uAdresi || ADRESA.test(pret.t)) && pret.x1 + r.r[0].prvi > desno + 0.1 && /[\p{L}\d]$/u.test(pret.t) && !IZA_ADRESE.test(r.t) && !ADRESA.test(r.r[0].t);
    return uAdresi ? { ...r, r: [{ ...r.r[0], spojena: true }, ...r.r.slice(1)] } : r;
  });
}

/** Spoj dvaju redaka: '' kad se rijec ili poveznica nastavlja, inace razmak. `bezCrtice` brise crticu. */
export function spojRedaka(a: string, b: string, o: Pick<Slaganje, 'rijecnik' | 'dijeli'> & { latex?: boolean }): { razmak: boolean; bezCrtice: boolean } {
  // Adresa ide prva: crtica na kraju retka u njoj je dio adrese, ne rastavljena rijec.
  const zadnja = /\S+$/.exec(a)?.[0] ?? '';
  const prva = /^\S+/.exec(b)?.[0] ?? '';
  // Word i LibreOffice iza "doi:" lome samo na razmaku, a iza adrese s ";" dolazi nova; LaTeX lomi i bez razmaka.
  const novaAdresa = (!o.latex && /^\(?doi:$/i.test(zadnja)) || (/[;,]$/.test(zadnja) && ADRESA.test(prva));
  if (ADRESA.test(zadnja) && !novaAdresa && !IZA_ADRESE.test(prva)
    && (/[/\-_.=&?%#]$/.test(zadnja) || /[/=_%&?#]/.test(prva) || /^[a-z\d-]+\.(?:html?|pdf|php|aspx?)/i.test(prva))) return { razmak: false, bezCrtice: false };
  const lijevo = /(\p{L}+)-$/u.exec(a)?.[1];
  const desno = /^(\p{Ll}+)/u.exec(b)?.[1];
  if (lijevo && desno) {
    const spojeno = (lijevo + desno).toLowerCase();
    // "SAD-a", "rule-of-law": crtica je dio rijeci, a "sada" iz rjecnika druga je rijec.
    if ((/^\p{Lu}{2,}$/u.test(lijevo) && desno.length < 5) || (desno.length < 4 && b[desno.length] === '-')) return { razmak: false, bezCrtice: false };
    if (o.rijecnik.has(spojeno)) return { razmak: false, bezCrtice: true };
    if (o.rijecnik.has(`${lijevo}-${desno}`.toLowerCase())) return { razmak: false, bezCrtice: false };
    // "liberalno-demokratski": oba dijela stoje u radu kao samostalne rijeci, a zajedno nigdje.
    if (lijevo.length > 5 && desno.length > 5 && /o$/.test(lijevo) && o.rijecnik.has(lijevo.toLowerCase()) && o.rijecnik.has(desno)) return { razmak: false, bezCrtice: false };
    return { razmak: false, bezCrtice: o.dijeli };
  }
  // "COVID-" pa "19", "1947.-" pa "1991.", "1980-" pa "ih": crtica pripada rijeci. Crtica iza razmaka je stanka
  // u recenici, a "10-" ispred veznika ("10- do 20-godisnji") ispusten je drugi dio slozenice.
  if ((/[\p{L}\d][-\u2013]$/u.test(a) && /^[\p{Lu}\d]/u.test(b)) || (/\d\.[-\u2013]$/.test(a) && /^\d/.test(b))
    || (/\d-$/.test(a) && /^\p{Ll}/u.test(b) && !/^(?:i|ili|do|te|a|odnosno|and|or|to)(?!\p{L})/u.test(b))) return { razmak: false, bezCrtice: false };
  return { razmak: true, bezCrtice: false };
}

const jedanNiz = (r: Redak): boolean => r.r.every((w, i) => i === 0 || w.spojena);

/**
 * Rijec ili broj prelomljen po slovima jer nije stao u sirinu (uska celija, dugacka adresa): cijeli je redak jedan
 * neprekinut niz, a za jos jedan znak nema mjesta. Vraca retke kojima prva rijec nastavlja redak iznad. Puna sirina
 * nije dovoljna, jer i cijela rijec moze doci tocno do ruba: od svih podjela bira se ona s najmanje nepoznatih rijeci.
 */
export function prelomiUsredRijeci(retci: readonly Redak[], sirina: number, strana: Slaganje['strana']): Set<number> {
  const out = new Set<number>();
  const pun = (i: number): number => sirina - (retci[i - 1].x1 - retci[i - 1].x0);
  const mogucSpoj = (i: number): boolean => {
    const [a, b] = [retci[i - 1], retci[i]];
    if (!jedanNiz(a) || a.x1 - a.x0 + b.r[0].prvi <= sirina + 0.1) return false;
    if (/\d[.,]\d+$/.test(a.t)) return /^\d+%?(?:\s|$)/.test(b.t);
    return /\p{L}$/u.test(a.t) && (/^\p{Ll}/u.test(b.t) || (/^\p{Lu}+$/u.test(a.t) && /^\p{Lu}/u.test(b.t)));
  };
  for (let i = 1; i < retci.length; i++) {
    if (!mogucSpoj(i)) continue;
    let j = i;
    while (j + 1 < retci.length && j - i < 9 && mogucSpoj(j + 1)) j++;
    if (/\d$/.test(retci[i - 1].t)) { out.add(i); continue; }
    const komadi = retci.slice(i - 1, j + 1).map((r, k, svi) => (k === 0 ? /\p{L}+$/u : k === svi.length - 1 ? /^\p{L}+/u : /^.*$/u).exec(r.t)?.[0].toLowerCase() ?? '');
    let najbolji: [number, number] = [Infinity, 0];
    for (let m = 0; m < 1 << (komadi.length - 1); m++) {
      let nepoznatih = 0;
      let rijec = komadi[0];
      let rub = Infinity;
      for (let k = 1; k <= komadi.length; k++) {
        if (k < komadi.length && m >> (k - 1) & 1) { rijec += komadi[k]; rub = Math.min(rub, pun(i - 1 + k)); nepoznatih -= 0.01; continue; }
        // Izjednaceno: spoji, osim kad spoj nije poznat, a redak doseze sam rub (stupac sirok kao najdulja rijec).
        nepoznatih += strana(rijec) + (rub < 0.3 && strana(rijec) === 1 ? 0.6 : 0);
        rijec = komadi[k];
        rub = Infinity;
      }
      if (nepoznatih < najbolji[0]) najbolji = [nepoznatih, m];
    }
    for (let k = 1; k < komadi.length; k++) if (najbolji[1] >> (k - 1) & 1) out.add(i - 1 + k);
    i = j;
  }
  return out;
}

/** Retci celije kao tekst; `sirina` je mjesto za tekst izmedju rubova celije. */
function dijeloviCelije(c: Celija, sirina: number, g: Slaganje): Dio[] {
  const prelomi = prelomiUsredRijeci(c, sirina, g.strana);
  return uDijelove(c.map((r, i) => (prelomi.has(i) ? { ...r, r: [{ ...r.r[0], spojena: true }, ...r.r.slice(1)] } : r)), g);
}

/** Retci u dijelove istog oblikovanja. Prva rijec retka oznacena kao `spojena` nastavlja rijec iz retka iznad. */
function uDijelove(retci: readonly Redak[], g: Slaganje, fusnota: (w: Rijec) => number | undefined = () => undefined): Dio[] {
  const out: Dio[] = [];
  retci.forEach((r, ri) => {
    r.r.forEach((w, i) => {
      let razmak = i > 0 && !w.spojena;
      if (i === 0 && ri > 0) {
        const pret = out[out.length - 1];
        const s = spojRedaka(out.map((d) => d.t).slice(-3).join(''), r.t, g);
        razmak = s.razmak && !w.spojena;
        if (s.bezCrtice && pret) pret.t = pret.t.replace(/-$/, '');
      }
      const f = g.fontovi[w.f];
      const id = fusnota(w);
      const indeks = w.indeks;
      const d: Dio = {
        t: w.t, font: g.imeRijeci(w.f), vel: indeks ? r.s : f.matematika ? r.s : g.zaokruzi(w.s), bold: f.bold || w.rub, italic: f.italic, indeks,
      };
      if (id !== undefined) { d.t = ''; d.fusnota = id; }
      const zadnji = out[out.length - 1];
      if (zadnji && id === undefined && zadnji.fusnota === undefined && zadnji.font === d.font && zadnji.vel === d.vel && zadnji.bold === d.bold && zadnji.italic === d.italic && zadnji.indeks === d.indeks) {
        zadnji.t += (razmak ? ' ' : '') + d.t;
      } else {
        if (razmak && zadnji && zadnji.fusnota === undefined) zadnji.t += ' ';
        else if (razmak) d.t = ` ${d.t}`;
        out.push(d);
      }
    });
  });
  return out;
}

/**
 * Fusnote stranice: sitni retci na dnu koji pocinju brojem. Vraca ih i uklanja iz redaka. `iduci` je broj koji
 * slijedi iza zadnje fusnote rada: dokaz je i kad oznaka u tekstu nije procitana kao indeks, a crte nema.
 */
function izdvojiFusnote(x: Str, g: Geometrija, iduci: string): { broj: string; retci: Redak[] }[] {
  let k = x.retci.length;
  while (k > 0 && x.retci[k - 1].s <= g.vel - 1 && !POPIS_TOCAKA.test(x.retci[k - 1].t)) k--;
  // Kratka crta iznad fusnota je granica; bez nje pocinju prvim retkom s brojem.
  // Podcrtana poveznica u fusnoti nije ta crta: stoji tik ispod osnovice svojeg retka.
  const podcrtano = (c: Okvir): boolean => x.retci.some((r) => c.y0 - r.y > -1 && c.y0 - r.y < 4 && r.x0 - 1 < c.x1 && r.x1 + 1 > c.x0);
  const crta = x.crte.find((c) => !podcrtano(c) && c.x1 - c.x0 > 50 && c.x1 - c.x0 < 0.5 * x.w && c.y1 - c.y0 < 2 && Math.abs(c.x0 + x.pomak - g.L) < 6 && c.y0 > 0.2 * x.h
    && x.retci.some((r) => r.y > c.y0) && (x.retci.every((r, i) => (r.y > c.y0 ? i >= k : true)) || /^\d{1,3}\s/.test(x.retci.find((r) => r.y > c.y0)?.t ?? '')));
  if (crta) k = x.retci.findIndex((r) => r.y > crta.y0);
  const sitni = x.retci.slice(k);
  // Broj fusnote: indeks na pocetku retka, ili sam u retku iznad (LibreOffice i LaTeX ga dignu).
  const pocetak = (r: Redak): string | null => {
    const w = r.r[0];
    if (r.x0 > g.L + 60) return null;
    const m = /^(\d{1,3}|\*{1,3}|[a-z])$/.exec(w.t);
    if (m && (w.indeks || (/^\d/.test(m[1]) && r.r.length > 1))) return m[1];
    const sp = /^(\d{1,3})(?=\p{L})/u.exec(w.t);
    return sp ? sp[1] : null;
  };
  const ref = new Set(x.retci.slice(0, k).flatMap((r) => r.r.filter((w) => w.indeks).map((w) => w.t)));
  if (!sitni.length && !crta) {
    // Fusnote iste velicine kao tekst i bez crte: redak na dnu ciji broj ima oznaku u tekstu iste stranice.
    const i = x.retci.findIndex((r) => r.y > 0.5 * x.h && !r.r[0].indeks && /^\d{1,3}\s/.test(r.t) && ref.has(pocetak(r) ?? ''));
    if (i > 0) { k = i; sitni.push(...x.retci.slice(i)); }
  }
  let prvi = sitni.findIndex((r) => pocetak(r) !== null);
  if (prvi < 0 && !crta) return [];
  const out: { broj: string; retci: Redak[] }[] = [];
  if (prvi < 0) prvi = sitni.length;
  // Bez crte i bez oznake u tekstu to je sitno pisan popis, ne fusnota.
  if (!crta && !sitni.slice(prvi).some((r) => { const b = pocetak(r); return b !== null && (ref.has(b) || b === iduci); })) return [];
  if (crta && prvi > 0) out.push({ broj: '', retci: sitni.slice(0, prvi) });
  for (const r of sitni.slice(prvi)) {
    const b = pocetak(r);
    const zadnja = out[out.length - 1]?.broj;
    const slijedi = b !== null && (ref.has(b) || !/^\d/.test(b) || !zadnja || Number(b) === Number(zadnja) + 1);
    if (b !== null && slijedi) {
      const [w, ...ostalo] = r.r;
      const o = w.t === b ? ostalo : [{ ...w, t: w.t.slice(b.length) }, ...ostalo];
      out.push({ broj: b, retci: o.length ? [{ ...r, r: o.map((q, i) => (i ? q : { ...q, spojena: false })), t: tekstRijeci(o) }] : [] });
    } else out[out.length - 1]?.retci.push(r);
  }
  x.retci = x.retci.slice(0, crta ? k : k + prvi);
  return out;
}

interface Skupina { retci: Redak[]; toc: boolean; bold: boolean; sred: boolean; vel: number; p: number; nova: boolean; lit: boolean; formula: boolean; visi: boolean; kraj: number }

/** Redak izdvojene formule ili njezin dio (razlomak, korijen): ima znakove za matematiku, a nema rijeci. */
const jeFormula = (r: Redak, fontovi: readonly Font[]): boolean =>
  r.r.some((w) => fontovi[w.f].matematika) && !r.r.some((w) => !fontovi[w.f].matematika && !w.indeks && /\p{L}{4}/u.test(w.t));

/** Slike stranice redom kojim se citaju: one jedna pokraj druge idu u isti redak, a poravnanje je iz polozaja. */
function slikeUNizu(x: Str, g: Geometrija): { y: number; e: Slika }[] {
  const redovi: SlikaStranice[][] = [];
  for (const o of [...x.slike].sort((a, b) => a.y0 - b.y0)) {
    const r = redovi.find((q) => q.every((p) => Math.min(p.y1, o.y1) - Math.max(p.y0, o.y0) > 0.5 * Math.min(p.y1 - p.y0, o.y1 - o.y0) && (p.x1 < o.x0 + 3 || o.x1 < p.x0 + 3)));
    if (r) r.push(o); else redovi.push([o]);
  }
  return redovi.flatMap((r) => {
    r.sort((a, b) => a.x0 - b.x0);
    const lijevo = r[0].x0 + x.pomak - g.L;
    const desno = g.R - r[r.length - 1].x1 - x.pomak;
    const poravnanje = Math.abs(lijevo - desno) < 12 ? 'center' as const : lijevo < desno ? (lijevo < 12 ? 'left' as const : 'center' as const) : desno < 12 ? 'right' as const : 'center' as const;
    const sirina = r.reduce((a, o) => a + o.x1 - o.x0, 0);
    // Vise slika u retku i slika cijele stranice moraju stati u sirinu teksta; samostalna slika zadrzava mjeru.
    const m = r.length > 1 ? Math.min(1, (g.R - g.L - 3 * r.length) / sirina) : prekoStranice(r[0], x) ? Math.min(1, (g.R - g.L) / sirina, 0.8 * x.h / (r[0].y1 - r[0].y0)) : 1;
    const y = Math.min(...r.map((o) => o.y0));
    return r.map((o, i) => ({ y, e: {
      vrsta: 's' as const, w: (o.x1 - o.x0) * m, h: (o.y1 - o.y0) * m, stranica: x.p, poravnanje,
      ...(o.medij === undefined ? {} : { medij: o.medij }), ...(o.rez ? { rez: o.rez } : {}), ...(i ? { uRetku: true } : {}),
    } }));
  });
}

interface SirovaTablica { vrsta: 't'; tablica: PdfTablica; stranica: number }

/** Stupci tablice bez okomitih crta mjere se po tekstu stranice, pa je kod njih dokaz ponovljeno zaglavlje i jednaka sirina. */
function istiStupci({ stupci: a, redovi: [ra] }: PdfTablica, { stupci: b, redovi: [rb] }: PdfTablica): boolean {
  if (a.length !== b.length) return false;
  const isti = (i: number): boolean => Math.abs(a[i] - b[i]) < 5;
  return a.every((_x, i) => isti(i)) || (isti(0) && isti(a.length - 1) && ra.map(tekstCelije).join('|') === rb.map(tekstCelije).join('|'));
}

/**
 * Crta na rubu stranice zatvara stranicu, ne red: tablica s tri crte ima je i ondje gdje se samo nastavlja. Ostaje
 * u stupcu u kojem crte dijele i ostale redove, ili kad drugih redova za usporedbu nema.
 */
function crtaNaPrijelomu(t: PdfTablica, n: PdfTablica, zaglavlja: number, c: number): boolean {
  const ima = ({ rubovi: b }: PdfTablica, r: number): boolean => ((b[r][c] & RUB.gore) | (b[r - 1][c] & RUB.dolje)) > 0;
  const uzorak: boolean[] = [];
  for (let r = Math.max(1, zaglavlja) + 1; r < t.rubovi.length; r++) uzorak.push(ima(t, r));
  for (let r = zaglavlja + 1; r < n.rubovi.length; r++) uzorak.push(ima(n, r));
  return uzorak.filter(Boolean).length * 2 >= uzorak.length;
}

/** Nastavak tablice na iducoj stranici: ponovljeno zaglavlje otpada, a red prelomljen preko stranice se sastavlja. */
function nastaviTablicu(t: PdfTablica, n: PdfTablica): void {
  const tekst = (r: Celija[]): string => r.map(tekstCelije).join('|');
  let zaglavlja = 0;
  while (zaglavlja < Math.min(3, n.redovi.length, t.redovi.length) && tekst(n.redovi[zaglavlja]) === tekst(t.redovi[zaglavlja])) zaglavlja++;
  if (zaglavlja) t.zaglavlje = zaglavlja;
  const novi = n.redovi.slice(zaglavlja);
  const rubovi = n.rubovi.slice(zaglavlja).map((r) => [...r]);
  const zadnji = t.rubovi[t.rubovi.length - 1];
  if (rubovi.length) zadnji.forEach((_b, c) => {
    if (crtaNaPrijelomu(t, n, zaglavlja, c)) return;
    zadnji[c] &= ~RUB.dolje;
    rubovi[0][c] &= ~RUB.gore;
  });
  const spojevi = n.spojevi.filter((q) => q.r >= zaglavlja).map((q) => ({ ...q, r: q.r - zaglavlja }));
  const [a, b] = [t.redovi[t.redovi.length - 1], novi[0]];
  if (b && !spojevi.some((q) => q.r === 0) && !t.spojevi.some((q) => q.r + q.visina === t.redovi.length) && b.every((c, i) => !c.length || a[i].length)) {
    const ostali = t.redovi.slice(1, -1);
    const malo = (c: Celija): boolean => /^\p{Ll}/u.test(tekstCelije(c));
    const nastavlja = b.some((c, i) => malo(c) && !/[.!?:;]$/.test(tekstCelije(a[i])) && ostali.filter((r) => malo(r[i])).length < 0.4 * ostali.length + 0.5);
    if (nastavlja || (!b[0].length && ostali.length > 0 && ostali.every((r) => r[0].length))) {
      b.forEach((c, i) => a[i].push(...c));
      novi.shift();
      rubovi.shift()?.forEach((q, c) => { zadnji[c] = (zadnji[c] & ~RUB.dolje) | (q & ~RUB.gore); });
      spojevi.forEach((q) => { q.r--; });
    }
  }
  t.spojevi.push(...spojevi.map((q) => ({ ...q, r: q.r + t.redovi.length })));
  t.redovi.push(...novi);
  t.rubovi.push(...rubovi);
}

function sloziElemente(stranice: Str[], fusnote: Rad['fusnote'], g: Geometrija): { elementi: Element[]; razmaciFusnota: number[] } {
  const out: (Skupina | SirovaTablica | Slika)[] = [];
  const poStranici: Map<string, number>[] = [];
  const razmaci: number[] = [];
  let lit = false;
  let iducaFusnota = '1';
  let numerirana: boolean | null = null;
  let zonaSadrzaja = false;
  let stavkiUZoni = 0;
  let nova = false;
  const popis = (r: Redak, iduci: Redak | undefined): boolean => {
    const imaBroj = /(?:^|\s|[.…_·])(\d{1,4}|[ivxlc]{1,7}|[IVXLC]{1,7})$/.test(r.t);
    if (zonaSadrzaja && /\p{L}\.{1,3}\d{1,4}$/u.test(r.t) && Math.abs(r.x1 - g.R) < 5) return true;
    if (POPIS_TOCAKA.test(r.t) && (imaBroj || (iduci !== undefined && /^\d{1,4}$/.test(iduci.t)))) return true;
    if (!zonaSadrzaja || !imaBroj) return false;
    const z = r.r[r.r.length - 1];
    const pz = r.r[r.r.length - 2];
    // "i" na kraju retka je veznik, ne rimski broj, osim uz veliku prazninu.
    return !!pz && (z.x0 - pz.x1 > 1.5 * r.s || (/^\d/.test(z.t) && Math.abs(z.x1 - g.R) < 5) || (z.x1 > g.R - 25 && /^\d+(?:\.\d+)*\.?\s+\S/.test(r.t)));
  };
  for (const x of stranice) {
    const mapa = new Map<string, number>();
    poStranici.push(mapa);
    if (x.p > 0) {
      for (const f of izdvojiFusnote(x, g, iducaFusnota)) {
        for (let i = 1; i < f.retci.length; i++) razmaci.push(f.retci[i].y - f.retci[i - 1].y);
        const dijelovi = uDijelove(spojiAdrese(f.retci, g.R), g);
        const zadnja = fusnote[fusnote.length - 1];
        if (!f.broj) { if (zadnja && dijelovi.length) zadnja.dijelovi.push({ ...dijelovi[0], t: ` ${dijelovi[0].t}` }, ...dijelovi.slice(1)); continue; }
        // Redni broj je jedinstven i kad LaTeX broji fusnote ispocetka u svakom poglavlju.
        const id = fusnote.length + 1;
        mapa.set(f.broj, id);
        iducaFusnota = /^\d+$/.test(f.broj) ? String(Number(f.broj) + 1) : '';
        fusnote.push({ id, dijelovi });
      }
    }
    const niz: ({ y: number; r: Redak } | { y: number; e: SirovaTablica | Slika })[] = [
      ...x.retci.map((r) => ({ y: r.y - 0.5 * r.s, r })),
      ...x.tablice.map((t) => ({ y: t.okvir.y0, e: { vrsta: 't' as const, tablica: t, stranica: x.p } })),
      ...slikeUNizu(x, g),
    ];
    niz.sort((a, b) => a.y - b.y);
    let pre: Skupina | null = null;
    let prvaNaStranici = true;
    // Desni rubovi koji se na stranici ponavljaju: i uvuceni obostrano poravnat blok ima svoj rub.
    const rubovi = !g.obostrano ? [] : [...new Set(x.retci.map((r) => Math.round(r.x1)))].filter((e) => x.retci.filter((r) => r.t.length > 30 && Math.abs(r.x1 - e) < 1).length >= 3);
    // Lijevi rub stavki literature i ima li popis visecu uvlaku, od naslova literature nadalje.
    const naslovLiterature = x.retci.findIndex((r) => LITERATURA.test(r.t.trim()));
    const duzi = x.retci.slice(naslovLiterature + 1).filter((r) => r.t.length > 20);
    const rubStavke = Math.min(...duzi.map((r) => r.x0));
    const visi = duzi.filter((r) => r.x0 > rubStavke + 8).length > 0.2 * duzi.length;
    niz.forEach((el, i) => {
      if ('e' in el) {
        const zadnji = out[out.length - 1];
        // Tablica koja se nastavlja na iducoj stranici, s istim stupcima, ista je tablica.
        if (el.e.vrsta === 't' && prvaNaStranici && zadnji && 'vrsta' in zadnji && zadnji.vrsta === 't' && zadnji.stranica >= x.p - 1
          && istiStupci(zadnji.tablica, el.e.tablica)) {
          nastaviTablicu(zadnji.tablica, el.e.tablica);
          zadnji.stranica = x.p;
        } else out.push(el.e);
        pre = null;
        prvaNaStranici = false;
        return;
      }
      const o = el.r;
      const iduci = niz.slice(i + 1).find((q): q is { y: number; r: Redak } => 'r' in q)?.r;
      const cist = o.t.trim();
      if (/^(?:sadržaj|contents|table of contents|popis (?:slika|tablica|grafikona|ilustracija|priloga|kratica|oznaka).{0,30}|list of (?:figures|tables))\s*:?$/i.test(cist)) { zonaSadrzaja = true; stavkiUZoni = 0; }
      const toc = popis(o, iduci);
      if (toc) stavkiUZoni++;
      else if (zonaSadrzaja && (stavkiUZoni > 0 || cist.length > 60) && !(iduci && popis(iduci, undefined))) zonaSadrzaja = false;
      const bold = o.bold;
      // Uvuceni blok (citat, sazetak) ima ravne rubove; centrirani retci nemaju.
      const susjedi = [niz[i - 1], niz[i + 1]].flatMap((q) => (q && 'r' in q && Math.abs(q.r.y - o.y) < 1.4 * g.korak ? [q.r] : []));
      const uBloku = susjedi.some((q) => Math.abs(q.x0 - o.x0) < 1 && (Math.abs(q.x1 - o.x1) < 1 || Math.max(o.t.length, q.t.length) > 45));
      const sred = !uBloku && ((Math.abs((o.x0 - g.L) - (g.R - o.x1)) < 8 && o.x0 - g.L > 12)
        || (Math.abs((o.x0 + o.x1) / 2 - x.w / 2 - x.pomak) < 3 && o.x0 - g.L > 25 && g.R - o.x1 > 25));
      const formula = jeFormula(o, g.fontovi);
      const pr = pre as Skupina | null;
      const pz = pr?.retci[pr.retci.length - 1];
      let sam = true;
      if (pr && pz) {
        const granica = 1.3 * Math.max(Math.abs(o.s - g.vel) < 0.6 ? g.korak : 0, o.s > g.vel + 0.6 ? 1.2 * o.s * Math.max(1, g.korak / (1.15 * g.pdfVel)) : 0, Math.min(g.korak, 1.8 * o.s));
        const rubR = rubovi.some((e) => Math.abs(pz.x1 - e) < 1) ? pz.x1 : o.s < g.vel - 0.9 ? Math.max(pz.x1, g.R - 40) : g.R;
        // Naslov u vise redaka na istoj sredini: redak koji gotovo puni sirinu sam za sebe ne izgleda sredisnje.
        const isteSredine = Math.abs(o.x0 + o.x1 - pz.x0 - pz.x1) < 3 && (Math.abs(o.x0 - pz.x0) > 4 || (o.x0 > g.L + 12 && Math.abs(o.x1 - pz.x1) < 3)) && (bold || o.s > g.vel + 0.6)
          && (/^[^\p{Lu}]/u.test(cist) || !/\p{Ll}/u.test(cist) || /[:,]$/.test(pz.t.trim()));
        const stane = (sred && pr.sred ? rubR - g.L - (pz.x1 - pz.x0) : rubR - pz.x1) > o.r[0].x1 - o.r[0].x0 + 0.3 * o.s + 4;
        const recenicaGotova = !sred && !pr.sred && ZAVRSENA.test(pz.t) && !/^\p{Ll}/u.test(cist);
        // U obostrano poravnatom odlomku samo zadnji redak ne doseze rub, pa iza njega pocinje novi i kad prva rijec ne bi stala.
        const ostaliDoRuba = pr.retci.length > 1 ? pr.retci.slice(0, -1).every((r) => r.x1 > g.R - 2.5) : Math.abs(o.s - g.vel) < 0.6 && pz.x1 - pz.x0 > 0.6 * (g.R - g.L);
        const krajProze = recenicaGotova && g.obostrano && !lit && Math.abs(pz.x0 - g.L) < 40 && pz.x1 < g.R - 2.5 && ostaliDoRuba;
        // Zadnji redak pun do ruba: kraj odlomka odaje samo razmak veci od koraka redaka.
        const razmaknut = recenicaGotova && Math.abs(o.s - g.vel) < 0.6 && o.y - pz.y > 1.15 * g.korak;
        const nedovrsena = !ZAVRSENA.test(pz.t);
        const doRuba = g.obostrano && Math.abs(pz.x1 - g.R) < 1;
        // Prvi redak viseceg odlomka pun je do ruba; nov uvucen odlomak dolazi iza dovrsenog retka.
        const viseca = pr.retci.length === 1 && !stane && o.y - pz.y < 1.1 * g.korak && (doRuba || (nedovrsena && /^\p{Ll}/u.test(cist))) && !bold && !pr.bold;
        // Podebljan samo dio odlomka: redak nije dovrsen, a iduci pocinje malim slovom.
        const nastavljaRecenicu = nedovrsena && !stane && !toc && !pr.toc && /^\p{Ll}/u.test(cist) && Math.abs(o.x0 - pz.x0) < 1;
        sam = krajProze || razmaknut || toc || pr.toc || o.y - pz.y > granica || Math.abs(o.s - pr.vel) > 0.6 || (bold !== pr.bold && !nastavljaRecenicu) || o.h !== pz.h
          || (sred !== pr.sred && !isteSredine && !(pr.retci.length > 1 && !pr.sred))
          || (stane && (!sred || pr.sred))
          || (!sred && !isteSredine && !viseca && o.x0 > g.L + 8 && pz.x0 < g.L + 4)
          || (x.p < 3 && ULOGA.test(cist) && cist.length < 90)
          || (x.p < 3 && VRSTA_RADA.test(cist))
          || (x.p < 3 && ((/^Sveučilište u \p{Lu}\p{Ll}+$/u.test(pz.t.trim()) && /^Fakultet\s/.test(cist)) || (/^Fakultet\s/.test(pz.t.trim()) && /^(?:Preddiplomski|Prijediplomski|Diplomski|Poslijediplomski)\s(?:\p{Ll}+\s)?studij/u.test(cist))))
          || (!sred && pr.retci.length > 1 && pz.x0 > g.L + 8 && o.x0 < pz.x0 - 8)
          || pocinjeStavku(cist, pr.retci)
          || (NATPIS.test(cist) && pz.x1 < g.R - 15) || (/^(?:Slika|Tablica|Grafikon|Izvor|Table|Figure)\s*(?:\d[\d.]*\s*[.:]|:)/.test(cist) && !/^[(]?(?:slik|tabl|graf)/i.test(pz.r[pz.r.length - 1].t))
          || (/^\d+(?:\.\d+)*\.?\s+\p{Lu}/u.test(cist) && (stane || o.x0 < pz.x0 - 4));
        // Naslov u vise redaka: isti izgled, obican razmak, drugi redak nema broj.
        if (sam && !toc && !pr.toc && x.p > 0 && bold === pr.bold && o.h === pz.h && Math.abs(o.s - pr.vel) < 0.6 && (bold || o.s > g.vel + 0.6) && o.y - pz.y <= granica && pr.retci.length < 4
          && dubina(pr.retci[0].t) > 0 && !dubina(cist) && !NATUKNICA.test(cist) && !NATPIS.test(cist) && (/^\p{Ll}/u.test(cist) || pz.x1 - pz.x0 > 0.6 * (g.R - g.L))) sam = false;
        if (formula || pr.formula) sam = !(formula && pr.formula && o.y - pz.y < 3 * g.korak);
        if (pr.visi && !stane && !sred && o.x0 > g.L - 2 && !pocinjeStavku(cist, pr.retci) && o.y - pz.y <= granica && bold === pr.bold) sam = false; // natuknica i njezin nastavak
      }
      if (LITERATURA.test(cist) && !toc) lit = true;
      else if (lit && (bold || o.s > g.vel + 0.6 || o.h > 0) && IZA_LITERATURE.test(cist)) lit = false;
      const naslovLit = LITERATURA.test(cist);
      if (lit && !naslovLit && pr && pz && !bold && !pr.bold && !LITERATURA.test(pr.retci[0].t)) {
        if (numerirana) sam = (BROJ_STAVKE.test(cist) && o.x0 < pr.retci[0].x0 + 8) || o.y - pz.y > 1.6 * g.korak;
        else if (visi) sam = (o.x0 < rubStavke + 6 && !(pz.x0 < rubStavke + 6 && g.obostrano && Math.abs(pz.x1 - g.R) < 1 && !ZAVRSENA.test(pz.t))) || o.y - pz.y > 1.6 * g.korak;
        else if (AUTOR_GODINA.test(cist) && /(?:[.!?)\]>/]|\d)$/.test(pz.t)) sam = true;
        // Popis propisa nema autora: novi propis pocinje iza broja Narodnih novina s tockom.
        else if (/^(?:Zakon|Pravilnik|Uredba|Odluka|Ustav|Direktiva|Kazneni zakon)\s/.test(cist) && /\d\.$/.test(pz.t)) sam = true;
      }
      // Je li popis numeriran odlucuje prva stavka; "20. studenog" usred stavke nije broj stavke.
      if (naslovLit) numerirana = null;
      // Podnaslov ("Knjige", "Propisi") ispred prve stavke o tome jos ne govori.
      else if (lit && numerirana === null && !(cist.length < 120 && !BROJ_STAVKE.test(cist) && iduci && BROJ_STAVKE.test(iduci.t.trim()))) numerirana = BROJ_STAVKE.test(cist);
      if (sam) {
        // Stavka sadrzaja u dva retka: prvi redak nema broj stranice.
        const zadnji = out[out.length - 1];
        pre = { retci: [o], toc, bold, sred, vel: o.s, p: x.p, nova, lit: lit && !naslovLit, formula, visi: NATUKNICA.test(cist), kraj: x.p };
        const nastavakStavke = toc && zonaSadrzaja && pr && zadnji === pr && !pr.toc && pz && pr.retci.length === 1 && o.y - pz.y < 1.3 * g.korak && !/^\d/.test(cist) && /^\d+(?:\.\d+)*\.?\s/.test(pr.retci[0].t);
        if (nastavakStavke && pr) { pr.retci.push(o); pr.toc = true; pre = pr; } else out.push(pre);
        nova = false;
      } else if (pr) { pr.retci.push(o); pr.bold = pr.bold && bold; }
      prvaNaStranici = false;
    });
    // Odlomak koji se prelama preko stranice.
    const granicaStr = out.findIndex((e) => ('vrsta' in e ? e.stranica : e.p) === x.p);
    const a = out[granicaStr - 1];
    const b = out[granicaStr];
    if (x.p > 1 && a && b && !('vrsta' in a) && !('vrsta' in b) && !a.toc && !b.toc && a.bold === b.bold && Math.abs(a.vel - b.vel) < 0.6 && !b.nova && a.kraj === x.p - 1) {
      const ta = a.retci[a.retci.length - 1];
      const tb = b.retci[0];
      const pun = g.R - ta.x1 < tb.r[0].x1 - tb.r[0].x0 + 0.3 * tb.s + 4;
      const uvucen = tb.x0 > g.L + 8;
      // Redak razvucen tocno do ruba nije zadnji u odlomku ni kad zavrsava tockom.
      const doRuba = g.obostrano && Math.abs(ta.x1 - g.R) < 0.6;
      if (pun && !pocinjeStavku(tb.t, a.retci) && !NATPIS.test(tb.t) && (a.lit ? uvucen || !ZAVRSENA.test(ta.t) || /^(?:https?:|www\.|doi:)/i.test(tb.t) : (!uvucen || a.visi) && (/^\p{Ll}/u.test(tb.t) || !ZAVRSENA.test(ta.t) || doRuba))) {
        a.retci.push(...b.retci);
        a.kraj = b.kraj;
        out.splice(granicaStr, 1);
      }
    }
    const zadnji = Math.max(0, ...x.retci.slice(-1).map((r) => r.y), ...x.tablice.map((t) => t.okvir.y1), ...x.slike.map((o) => o.y1));
    nova = x.p === 0 || g.H - zadnji > 0.3 * g.H;
  }
  const oznake = nadjiOznake(out, poStranici, g.fontovi);
  const elementi = out.map((e): Element => {
    if ('vrsta' in e && e.vrsta === 's') return e;
    if ('vrsta' in e) {
      const { stupci, spojevi, rubovi } = e.tablica;
      const odmak = Math.max(0, Math.min(...e.tablica.redovi.flatMap((r) => r.flatMap((c, k) => c.map((q) => q.x0 - stupci[k])))));
      const dijelovi = e.tablica.redovi.map((r, i) => r.map((c, k) => dijeloviCelije(c, stupci[k + (spojevi.find((q) => q.r === i && q.c === k)?.sirina ?? 1)] - stupci[k] - 2 * odmak, g)));
      return { vrsta: 't', stupci, spojevi, rubovi, zaglavlje: e.tablica.zaglavlje ?? 0, dijelovi, redovi: dijelovi.map((r) => r.map((c) => c.map((d) => d.t).join(''))), stranica: e.stranica };
    }
    const zadnja = e.retci[e.retci.length - 1];
    let dijelovi = uDijelove(spojiAdrese(e.retci, g.R), g, e.toc ? undefined : (w) => oznake.get(w));
    let stranicaStavke = '';
    if (e.toc) {
      const t = dijelovi.map((d) => d.t).join('');
      const m = /^(.*?[^\s.…_·])[\s.…_·]+(\d{1,4}|[ivxlc]{1,7}|[IVXLC]{1,7})$/.exec(t);
      if (m) { stranicaStavke = m[2]; dijelovi = [{ ...dijelovi[0], t: m[1].replace(/[\s.…_·]+$/, '') }]; }
    }
    const tekst = dijelovi.map((d) => d.t).join('');
    const unutarnji = e.retci.slice(0, -1);
    const pun = unutarnji.filter((r) => Math.abs(r.x1 - g.R) < 2.5).length;
    const puniRub = unutarnji.length >= 2 ? pun >= 0.6 * unutarnji.length : g.obostrano;
    return {
      vrsta: 'p', dijelovi, tekst, naslov: Math.max(...e.retci.map((r) => r.h)), sadrzaj: e.toc ? Math.min(4, dubina(tekst) || 1) : 0, stranicaStavke,
      poravnanje: e.sred && (e.retci.length === 1 || Math.abs((zadnja.x0 - g.L) - (g.R - zadnja.x1)) < 8) ? 'center' : puniRub && !e.toc ? 'both' : 'left',
      visecaUvlaka: e.lit && e.retci.length > 1 && e.retci[1].x0 > e.retci[0].x0 + 8, uStupcima: e.retci.some((r) => r.r.some((w, i) => i > 1 && w.x0 - r.r[i - 1].x1 > 2 * r.s)),
      novaStranica: e.nova, stranica: e.p, ...oznakaStavke(e, g),
    };
  }).filter((e) => e.vrsta !== 'p' || e.tekst.trim() || e.dijelovi.some((d) => d.fusnota !== undefined));
  return { elementi, razmaciFusnota: razmaci.filter((d) => d > 5 && d < 30) };
}

function oznakaStavke(e: Skupina, g: Geometrija): { oznaka?: Oznaka } {
  const { r } = e.retci[0];
  const [w, iza] = r;
  const cijela = iza && jeOznaka(w.t, iza.spojena);
  if (!cijela && (w.t.length < 2 || !jeOznaka(w.t[0], true))) return {};
  const praznine = r.slice(2).flatMap((q, i) => (q.spojena ? [] : [q.x0 - r[i + 1].x1])).sort((a, b) => a - b);
  const xt = cijela ? iza.x0 : w.x0 + (w.x1 - w.x0) / w.t.length;
  return { oznaka: {
    t: cijela ? w.t : w.t[0], x: w.x0 - g.L, xt: xt - g.L, praznina: cijela ? xt - w.x1 : 0, razmak: praznine[praznine.length >> 1] ?? 0, vel: e.vel, bold: g.fontovi[w.f].bold || w.rub, nastavak: e.retci.slice(1).map((r) => r.x0 - g.L),
  } };
}

/** Oznake fusnota u tekstu. Isti broj moze biti i eksponent, pa prednost ima broj iza rijeci ili interpunkcije. */
function nadjiOznake(out: readonly (Skupina | SirovaTablica | Slika)[], poStranici: readonly Map<string, number>[], fontovi: readonly Font[]): Map<Rijec, number> {
  const naj = new Map<number, { w: Rijec; ocjena: number }>();
  for (const e of out) {
    if ('vrsta' in e || e.toc) continue;
    let pret = '';
    // Odlomak preko prijeloma ima oznake i s iducih stranica.
    const stranice = poStranici.slice(e.p, e.kraj + 1);
    for (const r of e.retci) for (const w of r.r) {
      const t = w.t.replace(/[.,;]$/, '');
      const id = w.indeks && !fontovi[w.f].matematika ? stranice.map((m) => m.get(t)).find((q) => q !== undefined) : undefined;
      if (id !== undefined) {
        const ocjena = /\p{L}{3}["”“'’)\]]*[.,;:!?]*["”“'’)\]]*$|[.,;:!?)”“"]$/u.test(pret) ? 2 : 1;
        if (ocjena > (naj.get(id)?.ocjena ?? 0)) naj.set(id, { w, ocjena });
      }
      pret = w.t;
    }
  }
  return new Map([...naj].map(([id, { w }]) => [w, id]));
}

/** Podaci naslovnice stoje svaki u svojem odlomku. */
const ULOGA = /^(?:Student(?:i|ica|ice)?|Mentor(?:i|ica|ice)?|Komentor(?:i|ica)?|Kolegij|Predmet|Nositelj(?:ica)?|JMBAG|Autor(?:i|ica)?)\s*:/;
const VRSTA_RADA = /^(?:ZAVRŠNI|DIPLOMSKI|SEMINARSKI|DOKTORSKI|SPECIJALISTIČKI) RAD$|^(?:ESEJ|DISERTACIJA)$/;
const POGLAVLJE = /^(?:Poglavlje|Chapter|Dodatak|Appendix)\s+(\d+|[A-Z])\.?$/i;
const podebljanKratak = (o: Odlomak): boolean => o.tekst.length < 70 && !POGLAVLJE.test(o.tekst.trim()) && !dubina(o.tekst) && !ZNANI.test(o.tekst.trim()) && !NATPIS.test(o.tekst)
  && o.dijelovi.filter((d) => /\p{L}/u.test(d.t)).every((d) => d.bold) && /\p{L}/u.test(o.tekst);

/** Naslovi: razina iz strukture PDF-a, stavka sadrzaja ili izgled (podebljano, veci slog, broj). */
export function oznaciNaslove(elementi: Element[], vel: number): void {
  const odlomci = elementi.filter((e): e is Odlomak => e.vrsta === 'p');
  const stavke = new Map<string, number>();
  for (const o of odlomci) if (o.sadrzaj) stavke.set(kljuc(o.tekst), o.sadrzaj);
  const imaStrukturu = odlomci.filter((o) => o.naslov > 0 && !o.sadrzaj).length >= 3;
  const zadnjaStavka = odlomci.reduce((a, o, i) => (o.sadrzaj && i < odlomci.length / 2 ? i : a), -1);
  let tijelo = false;
  let zadnjePoglavlje = 0;
  let izaLiterature = false;
  const velicinaRazine = new Map<number, number>();
  odlomci.forEach((o, i) => {
    const t = o.tekst.trim();
    const izStrukture = o.naslov;
    o.naslov = 0;
    if (!tijelo && (POCETAK.test(t) || (stavke.size >= 3 && stavke.has(kljuc(t)) && !o.sadrzaj))) tijelo = true;
    if (o.sadrzaj || !t || t.length > 220) return;
    const slova = o.dijelovi.filter((d) => /\p{L}/u.test(d.t));
    const n = slova.reduce((a, d) => a + d.t.length, 0) || 1;
    const v = najcesce(slova, (d) => d.vel, (d) => d.t.length) ?? vel;
    const bold = slova.reduce((a, d) => a + (d.bold ? d.t.length : 0), 0) >= 0.8 * n;
    const m = dubina(t);
    const uSadrzaju = stavke.get(kljuc(t));
    if (izStrukture && (tijelo || uSadrzaju) && !NATPIS.test(t)) o.naslov = Math.min(6, izStrukture);
    else if (!tijelo || o.stranica === 0) return;
    else if (NATUKNICA.test(t) || NATPIS.test(t) || /^(?:Ključne riječi|Keywords|Mentor)/i.test(t) || !/\p{L}{3}/u.test(t) || /^\p{Ll}/u.test(t)) return;
    else if (uSadrzaju && (bold || v > vel + 0.6 || t.length < 150)) o.naslov = uSadrzaju;
    else {
      if (t.length > 160 || (/[.;,:]$/.test(t) && !ZNANI.test(t))) return;
      // "4. zastrasivanje" je stavka popisa, "170 Synchrotron" oznaka na slici, a niz brojeva redak tablice.
      if (/^(?:[\d.]+|[IVX]+\.)\s+\p{Ll}/u.test(t) || /^\d{3,}\s/.test(t) || (t.match(/\s\d+(?=\s)/g)?.length ?? 0) >= 3) return;
      // Podebljan uvod recenice nije naslov.
      if (!m && !ZNANI.test(t) && bold && !slova[slova.length - 1]?.bold) return;
      const velik = v > vel + 0.6;
      const verzal = t === t.toUpperCase() && t.length > 3;
      const poznat = ZNANI.test(t);
      // Uz sadrzaj koji ga ne navodi, "6. Kako biste ocijenili...?" u prilogu je pitanje iz ankete, ne poglavlje.
      if (m === 1 && stavke.size >= 3 && !poznat && (izaLiterature || /\?$/.test(t) || parseInt(t, 10) !== zadnjePoglavlje + 1)) return;
      // Niz krupnih redaka bez broja je ispis koda ili popis kratica.
      if (velik && !m && !poznat && [odlomci[i - 1], odlomci[i + 1]].some((q) => q && q.stranica === o.stranica && !q.sadrzaj && !dubina(q.tekst) && !ZNANI.test(q.tekst.trim()) && !stavke.has(kljuc(q.tekst)) && q.tekst.length < 160
        && Math.abs((najcesce(q.dijelovi, (d) => d.vel, (d) => d.t.length) ?? vel) - v) < 0.6)) return;
      // Kad PDF nosi strukturu, podebljan redak bez broja izvan nje nije naslov.
      const brojcan = m > 0 && (bold || velik || (m > 1 && o.poravnanje !== 'both' && /^\S+\s+\p{Lu}/u.test(t) && t.length < 110));
      if (!(brojcan || (poznat && (bold || velik || verzal || t.length < 25)) || velik || (bold && !imaStrukturu))) return;
      // Prije kraja sadrzaja (naslovnica, dokumentacijska kartica) naslov je samo poznati naziv.
      if (i < zadnjaStavka && !poznat) return;
      // Dug podebljan redak bez broja nije naslov kad sadrzaj postoji.
      if (!m && !poznat && !velik && stavke.size >= 5 && t.length > 90) return;
      // Niz kratkih podebljanih odlomaka je crtez ili tablica bez crta, ne niz naslova.
      if (!m && !poznat && (o.uStupcima || /^\p{Ll}/u.test(t))) return;
      if (!m && !poznat && [odlomci[i - 1], odlomci[i + 1]].some((q) => q && q.stranica === o.stranica && !q.naslov && !q.sadrzaj && podebljanKratak(q))) return;
      o.naslov = m ? Math.min(6, m) : poznat ? 1 : 0;
      if (!o.naslov) {
        // Bez broja: razina po najblizoj velicini vec vidjenih naslova, inace druga.
        const slicna = [...velicinaRazine].filter(([, q]) => Math.abs(q - v) < 0.6).map(([r]) => r);
        o.naslov = slicna.length && velik ? Math.max(...slicna) : velik && verzal ? 1 : 2;
      }
    }
    if (o.naslov) {
      if (!velicinaRazine.has(o.naslov)) velicinaRazine.set(o.naslov, v);
      if (m === 1) zadnjePoglavlje = parseInt(t, 10) || zadnjePoglavlje;
      if (LITERATURA.test(t)) izaLiterature = true;
      tijelo = true;
    }
  });
  spojiPoglavlja(elementi);
}

/** "Poglavlje 2" pa "Naslov" u idućem retku: jedan naslov s brojem, kako stoji i u sadrzaju. */
function spojiPoglavlja(elementi: Element[]): void {
  for (let i = 0; i + 1 < elementi.length; i++) {
    const a = elementi[i];
    const b = elementi[i + 1];
    if (a.vrsta !== 'p' || b.vrsta !== 'p' || a.sadrzaj || b.sadrzaj || a.stranica !== b.stranica || !b.naslov) continue;
    const m = POGLAVLJE.exec(a.tekst.trim());
    if (!m) continue;
    b.tekst = `${m[1]}. ${b.tekst}`;
    b.dijelovi = [{ ...b.dijelovi[0], t: `${m[1]}. ${b.dijelovi[0].t}` }, ...b.dijelovi.slice(1)];
    b.naslov = 1;
    b.novaStranica ||= a.novaStranica;
    elementi.splice(i, 1);
  }
}
