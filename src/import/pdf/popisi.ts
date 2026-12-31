/**
 * Natuknice i numerirane stavke kao pravi Wordovi popisi. Oznaka izlazi iz teksta samo kad ju je u PDF-u slozio
 * popis: znak natuknice, ili broj odvojen tabulatorom odnosno visecom uvlakom uz susjednu stavku s iducim brojem.
 * Broj koji Word ispise uvijek je jednak otisnutom, jer svaki prekid niza otvara nov popis s tim pocetkom.
 */
import type { Dio, Element } from './raspored';

/** Oznaka na pocetku odlomka i njezin polozaj, u tockama od lijevog ruba teksta. `razmak` je obican razmak u istom retku. */
export interface Oznaka { t: string; x: number; xt: number; praznina: number; razmak: number; vel: number; bold: boolean; nastavak: number[] }
export type OblikPopisa = 'bullet' | 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman';
export interface Popis { id: number; razina: number; oznaka: Oznaka }
/** `tekst` je Wordov predlozak oznake ("%" stoji na mjestu broja). */
export interface NizPopisa { id: number; razina: number; oblik: OblikPopisa; tekst: string; pocetak: number; bold: boolean }

const ZNAK = /^[•●○◦▪■□‣⁃➢✓]$/;
/** Crtica, "o" i zvjezdica su i obicni znakovi, pa sami nisu dokaz. */
const SLAB_ZNAK = /^(?:[-\u2013\u2014o*·])$/;
const BROJ = /^(\(?)(\d{1,3}|[a-z]|[A-Z]|[ivx]{2,5}|[IVX]{2,5})([.)]{1,2})$/;
/** Znak natuknice smije stajati tik uz rijec; crtica i broj tada pripadaju rijeci. */
export const jeOznaka = (t: string, spojena = false): boolean => ZNAK.test(t) || (!spojena && (SLAB_ZNAK.test(t) || BROJ.test(t)));

const RIMSKI = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
type Citanje = { oblik: OblikPopisa; n: number; tekst: string };
/** Sva citanja oznake: "i)" je i deveto slovo i rimski broj jedan. */
function citanja(t: string): Citanje[] {
  const m = BROJ.exec(t);
  if (!m) return [];
  const [, ispred, b, iza] = m;
  const tekst = `${ispred}%${iza}`;
  if (/^\d/.test(b)) return [{ oblik: 'decimal', n: Number(b), tekst }];
  const velika = b === b.toUpperCase();
  const out: Citanje[] = [];
  const rim = RIMSKI.indexOf(b.toLowerCase());
  if (rim > 0) out.push({ oblik: velika ? 'upperRoman' : 'lowerRoman', n: rim, tekst });
  if (b.length === 1) out.push({ oblik: velika ? 'upperLetter' : 'lowerLetter', n: b.toLowerCase().charCodeAt(0) - 96, tekst });
  return out;
}

/** Brise oznaku i bjelinu iza nje s pocetka odlomka. */
function bezOznake(dijelovi: Dio[], t: string): Dio[] {
  let ostalo = t.length;
  let gotovo = false;
  return dijelovi.map((d) => {
    if (gotovo || d.fusnota !== undefined) { gotovo = true; return d; }
    let i = 0;
    while (i < d.t.length && (ostalo > 0 || /\s/.test(d.t[i]))) { if (!/\s/.test(d.t[i])) ostalo--; i++; }
    if (i < d.t.length) gotovo = true;
    return { ...d, t: d.t.slice(i) };
  }).filter((d) => d.t || d.fusnota !== undefined);
}

type Odlomak = Extract<Element, { vrsta: 'p' }>;

export function oznaciPopise(elementi: readonly Element[]): NizPopisa[] {
  interface Kandidat { o: Odlomak; i: number; z: Oznaka; c: Citanje | null; siguran: boolean }
  const kandidati: Kandidat[] = [];
  // Uvlaka od tocno 18 tocaka je Wordov tabulator popisa. "10. " u 12 tocaka siroko je isto toliko, pa praznina mora
  // biti veca od obicnog razmaka.
  const siguran = (z: Oznaka): boolean => z.praznina > Math.max(0.42 * z.vel, 1.35 * z.razmak) || (Math.abs(z.xt - z.x - 18) < 0.1 && z.praznina > 0.3 * z.vel)
    || (z.nastavak.length > 0 && z.nastavak.every((x) => Math.abs(x - z.xt) < 3));
  elementi.forEach((o, i) => {
    if (o.vrsta !== 'p' || !o.oznaka || o.sadrzaj) return;
    const z = o.oznaka;
    const s = siguran(z);
    if (BROJ.test(z.t) ? o.stranica > 0 && citanja(z.t).length > 0 : !o.naslov && (ZNAK.test(z.t) || s)) kandidati.push({ o, i, z, c: null, siguran: s && !o.naslov });
  });
  // Broj bez susjeda u nizu ("2. svibnja", jedina tocka) ostaje tekst. Dvoznamenkast broj uzak razmak dobiva i u
  // popisu, a kratka stavka moze nalikovati naslovu: oboje je stavka tek odmah iza sigurne stavke s prethodnim brojem.
  let brojcani = kandidati.filter((k) => BROJ.test(k.z.t));
  brojcani.forEach((k, j) => {
    const p = brojcani[j - 1];
    if (!k.siguran && p?.siguran && k.i - p.i === 1 && Math.abs(p.z.x - k.z.x) < 3 && Math.abs(p.z.xt - k.z.xt) < 1
      && citanja(k.z.t).some((c) => citanja(p.z.t).some((r) => r.oblik === c.oblik && r.tekst === c.tekst && r.n === c.n - 1))) k.siguran = true;
  });
  brojcani = brojcani.filter((k) => k.siguran);
  brojcani.forEach((k, j) => {
    const susjed = (c: Citanje, d: number): boolean => brojcani.slice(Math.max(0, j - 12), j + 13)
      .some((q) => q !== k && (q.i - k.i) * d > 0 && Math.abs(q.z.x - k.z.x) < 9 && citanja(q.z.t).some((r) => r.oblik === c.oblik && r.tekst === c.tekst && r.n === c.n + d));
    const u = citanja(k.z.t).filter((c) => susjed(c, 1) || susjed(c, -1));
    k.c = u[0] ?? null;
  });
  const stavke = kandidati.filter((k) => !BROJ.test(k.z.t) || k.c);
  for (const { o } of stavke) { o.naslov = 0; if (o.poravnanje === 'center') o.poravnanje = 'left'; }

  const nizovi: NizPopisa[] = [];
  const otvoreni = new Map<string, { niz: NizPopisa; iduci: number }>();
  for (let a = 0; a < stavke.length;) {
    let b = a;
    while (b + 1 < stavke.length && stavke[b + 1].i === stavke[b].i + 1) b++;
    // Razina je redni broj uvlake medju stavkama koje stoje zajedno.
    const uvlake: number[] = [];
    for (const x of stavke.slice(a, b + 1).map((k) => k.z.x).sort((p, q) => p - q)) if (!uvlake.length || x - uvlake[uvlake.length - 1] > 9) uvlake.push(x);
    for (const { o, z, c } of stavke.slice(a, b + 1)) {
      const razina = Math.min(8, Math.max(0, uvlake.filter((x) => x <= z.x + 1).length - 1));
      const kljuc = c ? `${c.oblik}|${c.tekst}|${razina}|${Math.round(z.x / 9)}` : `${z.t}|${razina}`;
      let t = otvoreni.get(kljuc);
      if (!t || (c && t.iduci !== c.n)) {
        t = { niz: { id: nizovi.length + 1, razina, oblik: c?.oblik ?? 'bullet', tekst: c?.tekst ?? z.t, pocetak: c?.n ?? 1, bold: z.bold }, iduci: c?.n ?? 0 };
        nizovi.push(t.niz);
        otvoreni.set(kljuc, t);
      }
      t.iduci++;
      o.popis = { id: t.niz.id, razina, oznaka: z };
      o.dijelovi = bezOznake(o.dijelovi, z.t);
      o.tekst = o.dijelovi.map((d) => d.t).join('');
    }
    a = b + 1;
  }
  return nizovi;
}
