/**
 * Hrvatski slobodni oblici zapisa koje APA, Vancouver, IEEE i Chicago grane ne pokrivaju:
 *   "Prezime, I.: Naslov, Izdavac, Mjesto, 2015."   (dvotocka iza autora)
 *   "Ustanova, Naslov, <adresa>", "Naslov, <adresa>" (mrezni izvor)
 *
 * Konzervativno: ime osobe trazi inicijal ili oblik "Prezime, Ime", ustanova kljucnu rijec, a naslov
 * jasnu granicu. Kad granica nije sigurna, zapis je oznacen nesigurnim. Cist modul, bez DOM-a.
 */
import type { CitationInput } from '../tools/citation.ts';
import { makniOznaceno, maskaAdresa } from './zapis-datumi.ts';

type Polja = Partial<CitationInput>;

const INICIJALI = String.raw`\p{Lu}\p{Ll}?\.(?:[\s-]?\p{Lu}\p{Ll}?\.)*`;
const PREZIME = String.raw`(?:(?:van|von|de|der|den|del|di|da|du|la|le|el|al|bin|ibn)\s)*\p{Lu}[\p{L}'’]+(?:[-\s]\p{Lu}[\p{L}'’]+){0,2}`;
/** Redoslijed je bitan: "Prezime, I." mora se pokusati prije "Prezime I.". Zadnja skupina je "I. Prezime". */
const OSOBE: Array<{ re: RegExp; ime: (m: RegExpExecArray) => string }> = [
  { re: new RegExp(`(${PREZIME}),\\s?(${INICIJALI})`, 'uy'), ime: (m) => `${m[1]}, ${m[2]}` },
  { re: new RegExp(`(${PREZIME}),\\s?(\\p{Lu})(?=\\s?[:;])`, 'uy'), ime: (m) => `${m[1]}, ${m[2]}.` },
  { re: new RegExp(`(${PREZIME}),\\s?(\\p{Lu}\\p{Ll}+(?:[-\\s]\\p{Lu}\\p{Ll}+)?)(?=\\s?[:;]|\\s(?:i|te|and|&)\\s)`, 'uy'), ime: (m) => `${m[1]}, ${m[2]}` },
  { re: new RegExp(`(${PREZIME})\\s(${INICIJALI})`, 'uy'), ime: (m) => `${m[1]}, ${m[2]}` },
  { re: new RegExp(`(${INICIJALI})\\s?(${PREZIME})`, 'uy'), ime: (m) => `${m[2]}, ${m[1]}` },
];
const GRAD = /^(?:zagreb|split|rijeka|osijek|zadar|pula|dubrovnik|varaždin|šibenik|karlovac|sisak|slavonski brod|požega|čakovec|đakovo|vukovar|samobor|jastrebarsko|koprivnica|bjelovar|opatija|beograd|novi sad|sarajevo|mostar|ljubljana|maribor|podgorica|skopje|beč|wien|london|oxford|cambridge|new york|berlin|münchen|paris|pariz|rim|chicago|amsterdam|boston)$/iu;
/** "Zagreb, Split:" i "Tom I.:" imaju oblik osobe, ali to nisu. "London, J." jest osoba. */
const SVEZAK = /^(?:tom|svezak|knjiga|dio|rat|poglavlje)$/iu;
const VEZNIK = /\s?(?:[;,/&]\s?(?:(?:i|te|and|und|&)\s)?|\s(?:i|te|and|und)\s)\s?/uy;
const I_DRUGI = /,?\s?(?:(?:i|te)\s(?:sur\.|suradnici|dr\.)|et\sal\.?)/uy;
const UREDNIK = /,?\s?\((?:ur|prir|eds?)\.?\)/iuy;
const MAX_OSOBA = 12;

interface PopisOsoba {
  imena: string;
  /** Osobe su oznacene kao urednici. */
  urednici: boolean;
  /** Indeks u zapisu odmah iza popisa. */
  kraj: number;
}

/** Popis osoba s POCETKA zapisa, ili null kad zapis ne pocinje sigurnim imenom osobe. */
function osobeNaPocetku(s: string): PopisOsoba | null {
  const imena: string[] = [];
  const na = (re: RegExp, at: number) => { re.lastIndex = at; return re.exec(s); };
  let kraj = 0;
  let at = 0;
  while (imena.length < MAX_OSOBA) {
    let m: RegExpExecArray | null = null;
    for (const o of OSOBE) if ((m = na(o.re, at))) { imena.push(o.ime(m)); break; }
    if (!m) break;
    if (SVEZAK.test(m[1]) || (GRAD.test(m[1]) && /\p{Ll}$/u.test(m[2]))) { imena.pop(); break; }
    kraj = at + m[0].length;
    const v = na(VEZNIK, kraj);
    if (!v) break;
    at = kraj + v[0].length;
  }
  if (!imena.length) return null;
  const drugi = na(I_DRUGI, kraj);
  if (drugi) kraj += drugi[0].length;
  const ur = na(UREDNIK, kraj);
  if (ur) kraj += ur[0].length;
  return { imena: imena.join('; '), urednici: !!ur, kraj };
}

/** "Prezime, I.[; Prezime2, I.]: Naslov": osobe i tekst iza dvotocke, inace null. */
export function autorDvotocka(s: string): { osobe: PopisOsoba; ostatak: string } | null {
  const osobe = osobeNaPocetku(s);
  if (!osobe) return null;
  const m = /^\s?:\s?(?=[\p{L}\d„“”"»«])(?=.*\p{L}{2})/u.exec(s.slice(osobe.kraj));
  return m ? { osobe, ostatak: s.slice(osobe.kraj + m[0].length) } : null;
}

const NAVOD = /^[„“”"»«]\s?([^„“”"»«]{3,}?)[\s.,]*[“”"»«]/u;
/** Naslov u bilo kojim navodnicima na pocetku teksta prevodi u ravne navodnike (oblik koji cita IEEE grana). */
export const ravniNavodnici = (s: string): string => s.replace(NAVOD, '"$1"');

const IZDAVAC = /naklad|izdava[čc]|knjig|\bpress\b|verlag|publish|fakultet|sveu[čc]ili[šs]t|veleu[čc]ili[šs]t|narodne novine|d\.\s?o\.\s?o/iu;
const KOORDINATA = /^(?:(?:str|br|god|vol|sv|knj|izd|pp?|no|ur)(?:\.|\s?\d)|(?:u|in)\s?:|(?:dostupno|preuzeto)(?!\p{L})|(?:neobjavljen\p{L}*\s)?(?:zavr[sš]ni|diplomski|doktorsk[ia]|magistarski|specijalisti[cč]ki)\s(?:rad|disertacij))/iu;
const UZ_GODINU = String.raw`(?:\d{1,2}\.\s?(?:\d{1,2}\.|\p{Ll}+)\s?)?(?:19|20)\d{2}[a-z]?`;
/** Samo godina odvojena zarezom, zagradom ili tockom; gola godina na kraju ("Primjer 1991.") dio je naslova. */
const GODINA_NA_KRAJU = new RegExp(String.raw`(?:[,;(]\s*|\.\s+)${UZ_GODINU}\.?\)?[.,;]?$`, 'u');

/** Godina u polozaju godine izdanja (iza zareza, u zagradi, iza tocke), ne godina iz recenice. */
const GODINA_IZDANJA = new RegExp(
  String.raw`(?:^|[,(;\]]\s*|\.\s+|\s(?=\S+\s*$))(?:\d{1,2}\.\s?(?:\d{1,2}\.|\p{Ll}+)\s?)?((?:19|20)\d{2})[a-z]?(?:\.?\s?(?:godin[ae]|god\.?|g\.)(?=\s*(?:$|[,;.)])))?(?!\.?\s*(?:godin|god\b|g\.|[-–]))(?=\s*$|\.?\)|\s*[,;[(]|\s*\.\s*(?:$|[,;[(\p{Lu}]))`, 'gu');

/** Godina ranijeg izdanja ("1989 (1905)", "(1. izdanje 1987.)", "Prvo izdanje: 1987.") nije godina ovog izdanja. */
const RANIJE_IZDANJE = [
  /(?<=(?:19|20)\d{2}[a-z]?\.?,?\s?)[([](?:19|20)\d{2}\.?[)\]]/g,
  /\([^()]*(?:izdanj|izd\.|pretisak|pretiskan|izvorn|original|reprint|objavljen|first\s(?:ed|publ))[^()]*\)/giu,
  /(?<!\p{L})(?:prvo|prvotno|1\.|izvorno|originalno)\s(?:izdanje|izd\.|objavljeno|izvorno)?\s?:?\s?(?:iz\s)?(?:19|20)\d{2}/giu,
  /(?<!\p{L})(?:pretisak|reprint|izvornik)\p{L}*\s?:?\s?(?:iz(?:danja)?\s(?:iz\s)?)?(?:19|20)\d{2}/giu,
];

const bezRanijih = (s: string): string => RANIJE_IZDANJE.reduce((t, re) => t.replace(re, ' '), s);

function godinaIzdanja(sirovo: string): string {
  const tekst = bezRanijih(sirovo);
  const mjesta = [...tekst.matchAll(GODINA_IZDANJA)];
  if (mjesta.length) return mjesta[mjesta.length - 1][1];
  // Nema polozaja, ali je u ostatku zapisa samo jedna godina ("br. 2/2015").
  const sve = new Set([...tekst.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d|\.?\s*(?:godin|god\b|g\.|[-–]))/g)].map((m) => m[1]));
  return sve.size === 1 ? [...sve][0] : '';
}

interface Naslov { naslov: string; iza: string; siguran: boolean }
type Recenica = (s: string) => [string, string];

const ocisti = (s: string) => s.replace(/^[\s.,;:]+|[\s.,;:]+$/g, '').trim();

/**
 * Naslov s pocetka teksta: u navodnicima, do godine u zagradi, do kraja recenice ili do prvog zareza iza
 * kojeg ide velikim slovom pisan dio (izdavac, casopis, mjesto). Nastavak malim slovom ostaje u naslovu.
 */
function izdvojiNaslov(tekst: string, recenica: Recenica): Naslov {
  const nista: Naslov = { naslov: '', iza: tekst, siguran: false };
  const q = NAVOD.exec(tekst);
  if (q) return { naslov: q[1].trim(), iza: tekst.slice(q[0].length), siguran: true };
  if (/^[„“”"»«]/u.test(tekst)) return nista;

  const zagrada = /\s\((?:19|20)\d{2}[a-z]?\.?\)/.exec(tekst);
  let [glava, nastavak] = recenica(tekst);
  // Nastavak malim slovom ili crticom nije nova recenica ("Primjer 1990. godine", "1918. - 2008.", "Čekaj... što").
  for (let i = 0; i < 5 && /^(?:\p{Ll}|[-–])/u.test(nastavak) && !KOORDINATA.test(nastavak); i++) {
    const od = tekst.length - nastavak.length;
    const [dalje, ostatak] = recenica(nastavak);
    glava = tekst.slice(0, od + dalje.length);
    nastavak = ostatak;
  }
  if (zagrada && zagrada.index < glava.length) glava = tekst.slice(0, zagrada.index);
  const dijelovi = glava.split(/,\s+/);
  let uzeto = 1;
  while (uzeto < dijelovi.length && /^\p{Ll}/u.test(dijelovi[uzeto]) && !KOORDINATA.test(dijelovi[uzeto])) uzeto++;
  const dalje = dijelovi.slice(uzeto);
  // Cijela recenica je naslov samo kad iza nje ima jos teksta, a u njoj nema izdavaca, godine ni koordinata.
  const cijela = !dalje.length
    || (!!nastavak && !dalje.some((d) => IZDAVAC.test(d) || GRAD.test(ocisti(d)) || KOORDINATA.test(d) || /\d/.test(d)));
  const sirovi = cijela ? glava : dijelovi.slice(0, uzeto).join(', ');
  const naslov = ocisti(sirovi.replace(GODINA_NA_KRAJU, ''));
  const prvi = ocisti((dalje[0] ?? '').replace(/\s+(?:19|20)\d{2}\D*$/, ''));
  // Jedna rijec ispred nabrajanja ("Rat, Mir, Pravo") nije siguran naslov ako iza ne slijedi izdavac, mjesto ili godina.
  if (!cijela && !/\s/.test(naslov) && prvi && !IZDAVAC.test(prvi) && !GRAD.test(prvi) && !/^\d/.test(prvi)) return nista;
  if (GRAD.test(naslov) || !/\p{L}{2}/u.test(naslov) || KOORDINATA.test(naslov)) return nista;
  return { naslov, iza: tekst.slice(tekst.indexOf(naslov) + naslov.length), siguran: cijela || dalje.length <= 3 };
}

/** Izdavac i mjesto iz ostatka zapisa, samo kad je mjesto poznat grad ili pise "Mjesto: Izdavac". */
function izdavacIMjesto(iza: string, f: Polja): void {
  if (/(?:^|[\s,.])(?:u|in)\s?:|\((?:ur|eds?)\.?\)/iu.test(iza)) return; // poglavlje: ostatak pripada zborniku
  const par = /^[\s.,]*(\p{Lu}[^:,.\d]{1,40}):\s([^,;:\d]{2,80}?)[,;.]?\s*(?:(?:19|20)\d{2}|$)/u.exec(iza);
  if (par) { f.place = par[1].trim(); f.publisher = ocisti(par[2]); return; }
  const m = /(?:19|20)\d{2}/.exec(iza);
  const dijelovi = (m ? iza.slice(0, m.index) : iza).split(/,\s+|\.\s+/).map(ocisti).filter(Boolean);
  if (!dijelovi.length || dijelovi.length > 2 || dijelovi.some((d) => /\d/.test(d) || KOORDINATA.test(d) || !/^\p{Lu}/u.test(d))) return;
  const gradovi = dijelovi.filter((d) => GRAD.test(d));
  const ostali = dijelovi.filter((d) => !GRAD.test(d));
  if (gradovi.length === 1) { f.place = gradovi[0]; if (ostali.length === 1) f.publisher = ostali[0]; }
  else if (dijelovi.length === 1 && IZDAVAC.test(dijelovi[0])) f.publisher = dijelovi[0];
}

/** Zapis iza "Autor:"; upisuje naslov, godinu, izdavaca i mjesto. Vraca je li podjela sigurna. */
export function parsirajIzaDvotocke(ostatak: string, f: Polja, recenica: Recenica): boolean {
  const adresa = ostatak.search(/https?:\/\/|www\.|\bdoi:/i);
  const tijelo = bezOznaka(adresa >= 0 ? ostatak.slice(0, adresa) : ostatak);
  const n = izdvojiNaslov(tijelo, recenica);
  if (n.naslov) { f.title = n.naslov; izdavacIMjesto(n.iza, f); }
  else f.title = ocisti(tijelo.replace(GODINA_NA_KRAJU, '')); // granica nije sigurna: nista se ne gubi
  const str = /(?<!\p{L})(?:str|pp?)\.\s?(\d+\s?[-–]\s?\d+)/iu.exec(n.iza);
  if (str) f.pages = str[1].replace(/\s+/g, '');
  const godina = godinaIzdanja(`${n.iza} ${adresa >= 0 ? maskaAdresa(ostatak.slice(adresa)) : ''}`.trim());
  if (godina) f.year = godina;
  return n.siguran;
}

/** Oznake uz adresu koje ne nose podatak: "[Internet]", "[online]", "Dostupno na:". */
function bezOznaka(s: string): string {
  return makniOznaceno(s.replace(/\[\s?(?:internet|online|mrežno|mrežni izvor)\s?\]/giu, '\u0001')
    .replace(/(?<!\p{L})(?:(?:dostupno|raspoloživo|preuzeto|available|retrieved)(?:\s(?:na|sa?|at|from))?(?:\s(?:adresi|stranici|linku|poveznici))?|url|link|poveznica|izvor)\s?:?\s*<?\s*$/iu, ' ')
    .replace(/\s+([.,;])/g, '$1'));
}

const USTANOVA = /^(?:\p{Lu}[\p{L}-]*\s){0,3}(?:zavod|ministarstvo|agencija|vlada|ured|sveučilište|veleučilište|fakultet|komora|komisija|banka|udruga|akademija|savez|parlament|sabor|vijeće|županija|općina|organizacija|(?:centar|institut|fond)\sza|ministry|commission|agency|university|institute|office|bank|council|organi[sz]ation)(?!\p{L})/iu;
const PUNO_IME = new RegExp(`^(${PREZIME}),\\s\\p{Lu}\\p{Ll}+(?:[-\\s]\\p{Lu}\\p{Ll}+)?(?=\\.\\s)`, 'u');
/** "Horvat A, Marić IB, skupina. Naslov": barem dvije jedinice, inicijali bez tocke, popis zavrsava tockom. */
const VANCOUVER_POPIS = new RegExp(`^(?:${PREZIME}\\s\\p{Lu}{1,3},\\s?){1,40}[^.,]{2,60}(?=\\.\\s)`, 'u');
const VANCOUVER_IME = new RegExp(`^(${PREZIME})\\s(\\p{Lu}{1,3})$`, 'u');
const BEZ_GODINE = /^\s?\((?:b\.\s?[dg]\.|n\.\s?d\.|s\.\s?a\.|bez\s(?:godine|datuma))\)[.,:]?\s*/iu;

/** Autor ustanova s pocetka tijela i tekst iza nje, ili null. */
function ustanovaNaPocetku(tijelo: string): { ime: string; dvotocka: boolean; ostatak: string } | null {
  const m = /^([^,.:;()„“”"»«|]{3,90}?)(?:\s\(\p{Lu}{2,10}\))?(\s?[,.:|]\s+|\s[–-]\s|\s(?=\())/u.exec(tijelo);
  if (!m || !USTANOVA.test(m[1])) return null;
  const ostatak = tijelo.slice(m[0].length).replace(BEZ_GODINE, '').replace(/^([^,]+),\s+/, (cijelo, dio: string) => (GRAD.test(dio) ? '' : cijelo));
  return /^[\p{Lu}\d„“”"»«]/u.test(ostatak) && /\p{L}{2}/u.test(ostatak) ? { ime: m[1].trim(), dvotocka: m[2].includes(':'), ostatak } : null;
}

/**
 * Mrezni izvor (tekst je vec bez datuma pristupa). Vraca `null` kad zapis pripada APA grani, inace je li
 * podjela sigurna. Kad nije, pozivatelj prednost daje
 * cistom paru iz APA grane. Adresu i DOI upisuje pozivatelj.
 */
export function parsirajMrezni(s: string, f: Polja, recenica: Recenica): boolean | null {
  const adresa = /https?:\/\/[^\s,;<>]+|www\.[^\s,;<>]+/i.exec(s);
  if (!adresa || /doi\.org\//i.test(adresa[0])) return null;
  if (/narodne\snovine|(?<!\p{L})nn(?!\p{L})/iu.test(s) && /\d+\/\d+/.test(maskaAdresa(s))) return null; // propis ima svoju granu
  const tijelo = bezOznaka(s.slice(0, adresa.index).replace(/[\s(<[]+$/, ' '));
  // Puno ime ("Prezime, Ime. Naslov") ovdje je sigurno tek kad iza njega stoji tocka.
  const puno = PUNO_IME.exec(tijelo);
  const vanc = VANCOUVER_POPIS.exec(tijelo);
  const imena = vanc ? { imena: vanc[0].split(/,\s?/).map((x) => x.replace(VANCOUVER_IME, (_m, prezime: string, i: string) => `${prezime}, ${[...i].join('. ')}.`)).join('; '), kraj: vanc[0].length }
    : osobeNaPocetku(tijelo) ?? (puno && !GRAD.test(puno[1]) ? { imena: puno[0], kraj: puno[0].length } : null);

  // "Autor (2019). Naslov. <adresa>", "Prezime, I. 2019. Naslov. <adresa>" i "Ustanova, 2019, Naslov" cita APA grana.
  const g = /(?<!\d)(?:19|20)\d{2}(?!\d)/.exec(tijelo);
  if (g) {
    const ispred = tijelo.slice(0, g.index);
    const naslovIza = /\p{L}{2}/u.test(tijelo.slice(g.index + 4).replace(/^[a-z](?!\p{L})/u, ''));
    if (naslovIza && /\($/.test(ispred) && !/[:„“”"»«[\]]/u.test(ispred)) return null;
    if (naslovIza && imena && !/\p{L}/u.test(tijelo.slice(imena.kraj, g.index))) return null;
    if (naslovIza && /^[^.,:;„“”"»«[\]]+[.,]\s$/u.test(ispred)) return null;
  }

  const iza = maskaAdresa(s.slice(adresa.index));
  const upisi = (autor: string, n: Naslov): boolean => {
    if (autor) f.authors = autor;
    if (n.naslov) f.title = n.naslov;
    const godina = godinaIzdanja(`${n.iza} ${iza}`.trim());
    if (godina) f.year = godina;
    return !!autor && !!n.naslov && n.siguran;
  };

  if (imena) {
    // Ime koje popis nije progutao znaci da popis nije potpun; tada ne vrijedi ni podjela.
    const m = /^\s?[.,:]?\s*(?!(?:&|[^,.]{2,40},)\s*\p{Lu}[^,.]{0,2}\.)(?=[\p{Lu}\d„“”"»«])/u.exec(tijelo.slice(imena.kraj));
    if (m) return upisi(imena.imena, izdvojiNaslov(tijelo.slice(imena.kraj + m[0].length), recenica));
  }
  // Samo osobe i godina: ime nije naslov.
  if (imena && !/\p{L}{2}/u.test(tijelo.slice(imena.kraj))) return upisi(imena.imena, { naslov: '', iza: tijelo.slice(imena.kraj), siguran: false });
  const ust = ustanovaNaPocetku(tijelo);
  if (ust) return upisi(ust.ime, izdvojiNaslov(ust.ostatak, recenica));

  // "Autor, „Naslov“": tekst ispred navodnika je autor.
  const navod = /^(?:([^„“”"»«\d]{2,90}?)[,.:]\s?)?(?=[„“”"»«])/u.exec(tijelo);
  if (navod) return upisi((navod[1] ?? '').trim(), izdvojiNaslov(tijelo.slice(navod[0].length), recenica));

  // "Portal: Naslov (2019). Portal": ponovljeni naziv iza godine dokazuje da je prvi dio autor.
  const pon = /^([^:,.]{3,80}):\s+(.+?)\s\((?:19|20)\d{2}\.?\)\.?\s*(.*)$/u.exec(tijelo);
  if (pon && pon[3].startsWith(pon[1])) return upisi(pon[1].trim(), izdvojiNaslov(tijelo.slice(tijelo.indexOf(':') + 1).trim(), recenica));

  const jezgra = ocisti(tijelo.replace(GODINA_NA_KRAJU, ''));
  // Autor i naslov se ne razlucuju ("Portal, Naslov", "Naslov: podnaslov"): cijeli tekst je nesiguran naslov.
  upisi('', { naslov: jezgra, iza: tijelo.slice(tijelo.indexOf(jezgra) + jezgra.length), siguran: false });
  // Godina unutar nerazlucenog teksta vrijedi samo iza zareza, tocke sa zarezom ili u zagradi ("Primjer 1991." je naslov).
  if (!f.year) {
    const y = [...bezRanijih(tijelo).matchAll(GODINA_IZDANJA)].filter((m) => /^[,;(]/.test(m[0])).pop();
    if (y) f.year = y[1];
  }
  return false;
}
