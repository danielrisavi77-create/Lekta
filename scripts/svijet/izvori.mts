/**
 * Citanje sluzbenih dokumenata drugih zemalja (discovery/svijet/potvrda/<zemlja>.json): snimka u
 * registru, tekst po stranicama ili odlomcima i trazenje doslovnog citata.
 *
 * Citat koji se u snimci ne nadje NIJE dokaz, pa ga generator ne boduje. Mjesto se nikad ne pogadja:
 * vraca se samo stranica (PDF) ili odlomak (Word) na kojem citat doista stoji.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOMParser } from '@xmldom/xmldom';
import { extractText, getDocumentProxy } from 'unpdf';
import { TABLICE_ZNAKOVA } from '../source-watch/read.mjs';
import { readHtml } from '../source-watch/html.mjs';
import { htmlText } from '../../src/programs/upisnik-evidence-snapshots';
import { readZip } from '../../src/repair/zip-codec';

export interface Pravilo { vrijednost: unknown; citat: string; mjesto?: string; preporuka?: boolean; citatPoVrsti?: Record<string, string> }
export interface Zapis {
  id: string; unos?: string; ustanova: string; jedinica: string; vrste: string[];
  opseg?: Record<string, unknown> | null;
  pravila: Record<string, Pravilo>;
  napomena?: string; dokumenti: string[];
  /** Vrijednosti su procitane sa slike stranice. */
  sken?: boolean;
}
export interface Potvrda { zemlja: string; provjereno: string; provjerio: string; zapisi: Zapis[] }
export interface Izvor {
  id: string; kind: string; title: string; url: string; publisher: string; fetchedAt: string;
  snapshotPath: string; snapshotHash: string; validityClass: string; lastChecked: string; note?: string;
  /** Otisak prijepisa skena koji su potvrdila dva neovisna citanja (`prijepis.mts`). */
  ocrTranscript?: { textHash: string; verifiedBy: string; verifiedAt: string };
  /** Sluzbeni dokument se ne cuva: ostaje na `url`, a ovdje su mu vrsta i sha256. `snapshotPath` je tada njegov tekst. */
  original?: { type: Vrsta; hash: string };
}

export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

export type Vrsta = 'pdf' | 'docx' | 'doc' | 'html';

/** Vrsta po prvim bajtovima: poslužitelji cesto salju krivi Content-Type ili stranicu greske. */
export function vrstaDokumenta(b: Uint8Array): Vrsta | null {
  const glava = Buffer.from(b.subarray(0, 1024));
  if (glava.includes('%PDF-')) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'docx';
  if (b[0] === 0xd0 && b[1] === 0xcf) return 'doc';
  // Prolazna stranica zastite od robota nije dokument.
  const html = Buffer.from(b.subarray(0, 4096)).toString('utf8');
  if (/<html[\s>]/i.test(html) && !/<title>\s*(One moment|Just a moment|Loader)/i.test(html)) return 'html';
  return null;
}

const WordExtractor = createRequire(import.meta.url)('word-extractor') as new () => { extract(b: Buffer): Promise<{ getBody(): string }> };

/** Uputa cesto stoji u harmonici koja je do klika sakrivena, a neki sustavi znakove kodiraju dvaput ("&amp;ntilde;"). */
const otvoreno = (html: string): string => html.replace(/&amp;(?=[a-z]{2,8};|#\d{2,5};)/gi, '&')
  .replace(/<details\b(?![^>]*\bopen\b)/gi, '<details open')
  .replace(/(<(?:div|section|article|ul|ol|li|p|dd|table|tbody|tr)\b[^>]*?)\s(?:hidden(?:="[^"]*")?|aria-hidden="true")(?=[\s>])/gi, '$1')
  .replace(/\b(?:display\s*:\s*none|visibility\s*:\s*hidden)/gi, 'color:inherit');

/** Tekst po cjelinama: stranice PDF-a, odnosno neprazni odlomci Worda (brojeni od 1). */
export async function cjeline(bytes: Uint8Array, vrsta: Vrsta): Promise<string[]> {
  if (vrsta === 'pdf') {
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes), { cMapUrl: TABLICE_ZNAKOVA }), { mergePages: false });
    return text;
  }
  if (vrsta === 'html') {
    const html = otvoreno(new TextDecoder().decode(bytes));
    // Lose sastavljena stranica rusi DOM parser; tada je cita citac pretrazivaca, koji ne gradi stablo.
    try { return htmlText(html).split(/\n+/).map((r) => r.trim()).filter(Boolean);
    } catch { return readHtml(html).blocks.map((b: { text: string }) => b.text); }
  }
  if (vrsta === 'doc') {
    return (await new WordExtractor().extract(Buffer.from(bytes))).getBody().split(/\r?\n/).filter((r) => r.trim());
  }
  const dio = (await readZip(bytes)).find((e) => e.name === 'word/document.xml');
  if (!dio) return [];
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(dio.data), 'text/xml');
  return Array.from(xml.getElementsByTagName('w:p'))
    .map((p) => Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent ?? '').join(''))
    .filter((r) => r.trim());
}

/** Razmaci i vrsta navodnika ovise o citacu PDF-a; slova, brojke i zarezi se usporeduju doslovno. */
function zaUsporedbu(s: string): string {
  return s.normalize('NFKC').replace(/\u00ad/gu, '').replace(/[\u2010-\u2015]/gu, '-')
    .replace(/[\u2018\u2019\u201a\u201b\u02bc]/gu, "'").replace(/[\u201c-\u201f\u00ab\u00bb]/gu, '"')
    .replace(/\s+/gu, '').toLocaleLowerCase('hr');
}

/** Redni broj cjeline na kojoj citat stoji (ili pocinje, kad prelazi na sljedecu); 0 kad ga nema. */
export function nadiCitat(dijelovi: readonly string[], citat: string): number {
  const igla = zaUsporedbu(citat);
  if (igla.length < 8) return 0;
  const plast = dijelovi.map(zaUsporedbu);
  const cijeli = plast.findIndex((d) => d.includes(igla));
  if (cijeli >= 0) return cijeli + 1;
  // Citat preko granice (nabrajanje u Wordu, prijelom stranice): u nizu spojenih cjelina.
  const at = plast.join('').indexOf(igla);
  if (at < 0) return 0;
  let kraj = 0;
  return plast.findIndex((d) => (kraj += d.length) > at) + 1;
}

/** Podudarnost citata procitanog sa slike i strojnog OCR-a: najblizi odsjecak i udio razlicitih znakova. */
function najblizi(tekst: string, citat: string): { od: number; do: number; razlika: number } | null {
  // Usporeduju se znakovi bez razmaka, a polozaj se vraca u izvornom tekstu.
  const slova: string[] = [];
  const polozaj: number[] = [];
  for (let i = 0; i < tekst.length; i += 1) for (const z of zaUsporedbu(tekst[i])) { slova.push(z); polozaj.push(i); }
  const igla = [...zaUsporedbu(citat)];
  if (igla.length < 8 || !slova.length) return null;
  let cijena = slova.map(() => 0).concat(0);
  let pocetak = [...slova.keys(), slova.length];
  for (let r = 1; r <= igla.length; r += 1) {
    const nova = [r];
    const noviPocetak = [0];
    for (let k = 1; k <= slova.length; k += 1) {
      const zamjena = cijena[k - 1] + (igla[r - 1] === slova[k - 1] ? 0 : 1);
      const najmanja = Math.min(zamjena, cijena[k] + 1, nova[k - 1] + 1);
      nova.push(najmanja);
      noviPocetak.push(najmanja === zamjena ? pocetak[k - 1] : najmanja === cijena[k] + 1 ? pocetak[k] : noviPocetak[k - 1]);
    }
    cijena = nova;
    pocetak = noviPocetak;
  }
  let kraj = 1;
  for (let k = 1; k <= slova.length; k += 1) if (cijena[k] < cijena[kraj]) kraj = k;
  return { od: polozaj[Math.min(pocetak[kraj], slova.length - 1)], do: polozaj[kraj - 1] + 1, razlika: cijena[kraj] / igla.length };
}

/** OCR brojku cesto procita kao slicno slovo ("З0мм", "|,5"). Vrijedi samo kad znak stoji sam ili uz brojku i jedinicu. */
const SLICNO: Record<string, string> = { З: '3', з: '3', О: '0', о: '0', O: '0', o: '0', '|': '1', l: '1', I: '1' };
const BROJ_SA_SLICNIMA = /(?<!\p{L})[\dЗзОоOo|lI]+(?=\s?(?:[cсц][mм]|[mм]{2}|[eе][mм])(?!\p{L})|[^\p{L}]|$)/gu;
const brojke = (s: string): string => (s.replace(BROJ_SA_SLICNIMA, (m) => [...m].map((z) => SLICNO[z] ?? z).join('')).match(/\d+/g) ?? []).join(' ');
/** Koliko znakova smije biti razlicito; bez ijedne brojke u citatu trazi se veca podudarnost. */
const RAZLIKA = { sBrojkom: 0.2, bezBrojke: 0.1 };

/**
 * Prijepis skena bez covjeka (nalog vlasnika 27. 12. 2026.): citat je procitao agent sa slike, a tekst
 * neovisno OCR. Kad se slazu i brojke su iste, u prijepis ulazi agentovo citanje tog odsjecka. Inace `null`.
 */
export function uskladi(stranica: string, citat: string): string | null {
  const n = najblizi(stranica, citat);
  if (!n) return null;
  const odsjecak = stranica.slice(n.od, n.do);
  if (brojke(odsjecak) !== brojke(citat) || n.razlika > (brojke(citat) ? RAZLIKA.sBrojkom : RAZLIKA.bezBrojke)) return null;
  return `${stranica.slice(0, n.od)}${citat}${stranica.slice(n.do)}`;
}

const STRANICA = /^===== PAGE \d+\/\d+ =====\n/gm;
export const stranicePrijepisa = (tijelo: string): string[] => tijelo.split(STRANICA).slice(1);
export const putPrijepisa = (snapshotPath: string): string => snapshotPath.replace(/\.pdf$/i, '.snapshot-ocr.txt');

/** Tekst dokumenta umjesto datoteke: cjeline (stranice ili odlomci) dijeli znak za novu stranicu, pa mjesto citata ostaje isto. */
export const jeTekst = (snapshotPath: string): boolean => snapshotPath.endsWith('.txt');
const CJELINA = '\n\f\n';
export const slozenTekst = (dijelovi: readonly string[]): string => `${dijelovi.map((d) => d.replace(/\r\n?/g, '\n').replace(/[\0\f]/g, ' ')).join(CJELINA)}\n`;
export const cjelineTeksta = (tekst: string): string[] => tekst.replace(/\r\n/g, '\n').replace(/\n$/, '').split(CJELINA);

/** Prijepis skena vrijedi samo uz otisak iste snimke i otisak vlastitog teksta iz registra. */
function potvrdenPrijepis(root: string, izvor: Pick<Izvor, 'snapshotPath' | 'ocrTranscript'>, hash: string): string[] | null {
  const put = join(root, putPrijepisa(izvor.snapshotPath));
  if (!izvor.ocrTranscript || !existsSync(put)) return null;
  const [prvi, drugi, ...ostalo] = readFileSync(put, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const tijelo = ostalo.join('\n');
  const otisak = sha256(tijelo);
  if (prvi !== `# snapshotHash: ${hash}` || drugi !== `# ocrTextHash: ${otisak}` || otisak !== izvor.ocrTranscript.textHash) throw new Error(`prijepis ne odgovara snimci ili registru: ${izvor.snapshotPath}`);
  return stranicePrijepisa(tijelo);
}

export function mjesto(vrsta: Vrsta, broj: number): string {
  return vrsta === 'pdf' ? `str. ${broj}` : `odlomak ${broj}`;
}

const KORIJENI: Record<string, RegExp> = {
  'seminarski': /seminarsk|семинарск/g,
  'završni': /zavr[šs]?n|завршн|завршен|zaklju[čc]n\w* (?:del|nalog)|bachelor|\bbsc\b|\bbs\b/g,
  'diplomski': /(?<!post)(?<!poslije)diplomsk|дипломск/g,
  'magistarski': /magist|master|магист|мастер|\bmsc\b|\bma\b|\bii ciklus/g,
  'specijalistički': /speci?j?alisti[čc]k|strokovn\p{L}* izpopolnjevanj|специјалистичк/gu,
  'doktorski': /doktor|disert|доктор|дисерт|\bphd\b|dissert/g,
};
/**
 * Rijeci koje u jednoj zemlji znace drugo: "dissertation" je u Indiji i Portugalu rad na magisteriju, a drugdje doktorat.
 * Zemlja koje ovdje nema cita se po zajednickim korijenima.
 */
const NJEMACKI: Record<string, RegExp> = {
  'seminarski': /seminararbeit|hausarbeit|studienarbeit|projektarbeit|proseminar|term paper|seminar paper|seminar thesis|(?:wissenschaftlich|schriftlich)[a-z]* arbeit/g,
  // "Abschlussarbeit" i "thesis" obuhvacaju prvostupnicki i magistarski rad, a "wissenschaftliche Arbeit" i seminarski.
  'završni': /bachelor|(?:abschluss|qualifikations|diplom|zulassungs)-?arbeit|(?:wissenschaftlich|schriftlich)[a-z]* arbeit|thes[ie]s\b/g,
  'magistarski': /master|magister|staatsexamen|staatspr[uü]fung|wissenschaftliche hausarbeit|(?:abschluss|qualifikations|diplom|zulassungs)-?arbeit|(?:wissenschaftlich|schriftlich)[a-z]* arbeit|thes[ie]s\b/g,
  'doktorski': /dissertation|doktor|promotion|\bph\.? ?d\b|doctoral/g,
};
const PO_ZEMLJI: Record<string, Record<string, RegExp>> = {
  fr: {
    'seminarski': /travaux? (?:de séminaire|universitaire|écrit)|documents? universitaire|mini-mémoire|term paper/g,
    'završni': /licence|bachelor|mémoire|documents? universitaire/g,
    'magistarski': /master|maîtrise|mémoire|\bthèses?\b|diplôme d.état|capstone|documents? universitaire/g,
    'doktorski': /doctora|\bthèses?\b|\bph\.? ?d\b/g,
  },
  es: {
    'seminarski': /trabajos? de curso|trabajo académico|treball de curs/g,
    'završni': /fin(?:al)? de (?:grado|carrera|grao|estudios)|\bgrados?\b|\btrabajos? fin\b|\btfg\b|treballs? (?:de )?fi(?:nal)? de grau|traballos? (?:de )?fin de grao|bachelor/g,
    'magistarski': /m[áàa]ster|\btfm\b|mestrado|m[áa]xister/g,
    'doktorski': /tesis|tesi doctoral|doctora|doutora/g,
  },
  it: {
    'seminarski': /tesin[ae]|elaborat[io] scritt|relazion[ei] scritt|\bscritt[oi]\b/g,
    'završni': /prov[ae] final|elaborat[oi]|\bscritt[oi]\b|triennal|\btesi\b|laurea|bachelor/g,
    'magistarski': /magistral|\bscritt[oi]\b|specialistic|specializzazione|\btesi\b|laurea|licenza|\bmaster\b/g,
    'doktorski': /dottorat|\btesi\b|ph\.? ?d\b/g,
  },
  de: NJEMACKI,
  at: NJEMACKI,
  ch: {
    'seminarski': /seminararbeit|hausarbeit|proseminar|travaux? (?:de séminaire|écrit)|lavoro di seminario|term paper|seminar paper|seminar thesis|(?:wissenschaftlich|schriftlich)[a-z]* arbeit/g,
    'završni': /bachelor|(?:abschluss|qualifikations|diplom)-?arbeit|(?:wissenschaftlich|schriftlich)[a-z]* arbeit|thes[ie]s\b|travaux? de (?:bachelor|dipl[oô]me)|mémoire|lavoro di (?:bachelor|diploma)/g,
    'magistarski': /master|maîtrise|(?:abschluss|qualifikations|diplom)-?arbeit|(?:wissenschaftlich|schriftlich)[a-z]* arbeit|thes[ie]s\b|mémoire|lavoro di master/g,
    'doktorski': /dissertation|doktor|promotion|doctorat|\bthèses?\b|dottorat|\bph\.? ?d\b|doctoral/g,
  },
  hu: {
    'seminarski': /szemin[aá]riumi|[eé]vfolyamdolgozat|h[aá]zi ?dolgozat|term paper|seminar paper/g,
    // "Szakdolgozat" je zavrsni rad prvostupnickog studija, a na nedijeljenom studiju i magistarskog.
    'završni': /szakdolgozat|z[aá]r[oó]dolgozat|alapk[eé]pz|bachelor|\bba\b|\bbsc\b|\bthes[ie]s\b/g,
    'diplomski': /diploma(?:munk|terv|dolgozat)|mesterk[eé]pz|szakdolgozat|master|\bma\b|\bmsc\b|\bthes[ie]s\b/g,
    'specijalistički': /szakir[aá]ny[uú]|szakdolgozat/g,
    'doktorski': /doktori|doctoral|disszert[aá]ci|[eé]rtekez[eé]s|\bph\.? ?d\b|dissertation/g,
  },
  in: {
    'seminarski': /seminar|term paper/g,
    'završni': /bachelor|undergraduate|\bug\b|\bb\.? ?(?:tech|sc|a|com|e|arch|b\.?a)\b|\bballb\b|\bbsw|dissert|project (?:report|work)/g,
    'magistarski': /master|post ?-?graduate|\bpg\b|\bm\.? ?(?:tech|phil|sc|scn|a|com|e|pharm(?:acy)?|b\.?a|d|s|pt)\b|\bpgdm\b|dissert|thesis/g,
    'doktorski': /\bph\.? ?d\b|doctor|thesis/g,
  },
  jp: {
    'seminarski': /期末レポート|term paper|seminar paper/g,
    'završni': /卒業(?:論文|研究|制作)|卒論|学士|bachelor|undergraduate/g,
    'magistarski': /修士|学位論文|博士前期|課題研究|master/g,
    'doktorski': /博士(?!前期)|学位論文|doctor(?!s )/g,
  },
  pt: {
    'seminarski': /trabalhos? (?:acad[eé]mic|escrit|curricular)|semin[aá]ri/g,
    'završni': /licenciatura|monografia|trabalhos? (?:acad[eé]mic|de fim|final)/g,
    'magistarski': /mestrado|mestre|disserta|master|trabalhos? acad[eé]mic/g,
    'doktorski': /doutor|\bph\.? ?d\b|\bteses?\b/g,
  },
};
/** Kratice studija u imenu srpskih dokumenata: osnovne, master i specijalisticke studije. */
const KRATICE: Record<string, RegExp> = { 'završni': /\boas\b/, 'magistarski': /\bmas\b/, 'specijalistički': /\bsas\b/ };
/** Skupni slovenski nazivi u imenu dokumenta: vrijedi za svaku od tih vrsta koju tekst i spominje. */
const SKUPNI: [RegExp, (v: string) => boolean][] = [
  [/pisn\p{L}* (?:izdel|nalog|del)/u, () => true],
  [/zaklju[čc]n\p{L}* (?:pisn\p{L}* )?(?:izdel|del|nalog)/u, (v) => v !== 'seminarski' && v !== 'doktorski'],
];
/** "Zavrsni rad na (osnovnim i) master studijama": dokument o zavrsnom radu ureduje i master. */
const ZAVRSNI_NA_MASTERU = /(?:завршн|zavr[šs]n)\p{L}* (?:рад|rad)\p{L}* (?:на|na) (?:\p{L}+ (?:и|i) )?(?:мастер|master|магист|magist)/u;
/** Prepoznaju li se u dokumentima zemlje vrste rada njezinim rijecima. */
export const imaVrste = (zemlja: string): boolean => zemlja in PO_ZEMLJI || ['ba', 'rs', 'me', 'si', 'mk'].includes(zemlja);
/** "Szakdolgozat/diplomamunka", "szakdolgozat (vagy) diplomaterv": madarski propis koji oba rada navodi zajedno ureduje i zavrsni i diplomski. */
const ZAJEDNO_HU = /szakdolgozat\p{L}*(?:\s*[/,]\s*|\s+(?:\(?vagy\)?|és)\s+)diploma(?:munk|terv|dolgozat)/u;
/** Toliko spomena u tekstu znaci da dokument vrstu rada ureduje, a ne da je samo spominje. */
const UREDJUJE = 10;

/**
 * Odnosi li se dokument na tu vrstu rada: vrsta stoji u imenu datoteke ili je tekst sustavno spominje.
 * Citat iz upute za seminar ne dokazuje pravilo za doktorat, ni kad je ista vrijednost popisana za oba.
 */
export function pokrivaVrstu(vrsta: string, url: string, dijelovi: readonly string[], zemlja = ''): boolean {
  const ime = decodeURIComponent(url).split('/').slice(-2).join(' ').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ');
  const tekst = dijelovi.join(' ').toLowerCase();
  const spomeni = Object.entries(PO_ZEMLJI[zemlja] ?? KORIJENI).map(([v, re]) => ({ v, uImenu: (ime.match(re) ?? []).length > 0 || Boolean(KRATICE[v]?.test(ime)), n: (tekst.match(re) ?? []).length }));
  const skupno = (v: string): boolean => SKUPNI.some(([re, vrijedi]) => re.test(ime) && vrijedi(v));
  const uredjuje = spomeni.filter((s) => s.uImenu || s.n >= UREDJUJE || (s.n > 0 && skupno(s.v))
    || (s.v === 'magistarski' && ZAVRSNI_NA_MASTERU.test(tekst))
    || (zemlja === 'hu' && (s.v === 'završni' || s.v === 'diplomski') && ZAJEDNO_HU.test(tekst)));
  // Kratka uputa bez vrste u imenu odnosi se na onu koju jedinu ili najcesce spominje.
  const najvise = Math.max(...spomeni.map((s) => s.n));
  // Uputa koja ne imenuje nijednu vrstu ("Uputstvo za pisanje rada") vrijedi za sve radove.
  if (!uredjuje.length && najvise === 0) return true;
  return (uredjuje.length ? uredjuje : spomeni.filter((s) => s.n > 0 && s.n === najvise)).some((s) => s.v === vrsta);
}

/** Ispravak potvrde nakon citanja citata u kontekstu (discovery/svijet/ispravci/<zemlja>.json). */
export interface Ispravak { id: string; pravilo: string; citat: string; preporuka?: boolean; vrijednost?: unknown; noviCitat?: string; citatPoVrsti?: Record<string, string>; razlog: string }

/** Primijeni ispravke; vraca one ciji citat u potvrdi vise ne postoji. */
export function ispravi(potvrda: Potvrda, ispravci: readonly Ispravak[]): Ispravak[] {
  return ispravci.filter((i) => {
    let nadjen = false;
    for (const z of potvrda.zapisi) {
      const p = z.id === i.id ? z.pravila[i.pravilo] : undefined;
      if (!p || p.citat !== i.citat) continue;
      nadjen = true;
      if (i.preporuka) p.preporuka = true;
      if (i.vrijednost !== undefined) p.vrijednost = i.vrijednost;
      if (i.citatPoVrsti) p.citatPoVrsti = i.citatPoVrsti;
      if (i.noviCitat) p.citat = i.noviCitat;
    }
    return !nadjen;
  });
}

/** Potvrda s primijenjenim ispravcima. */
export function ucitajPotvrdu(root: string, zemlja: string): { potvrda: Potvrda; zastarjeli: Ispravak[] } {
  const potvrda = JSON.parse(readFileSync(join(root, `discovery/svijet/potvrda/${zemlja}.json`), 'utf8')) as Potvrda;
  const put = join(root, `discovery/svijet/ispravci/${zemlja}.json`);
  const ispravci = existsSync(put) ? (JSON.parse(readFileSync(put, 'utf8')) as { ispravci: Ispravak[] }).ispravci : [];
  return { potvrda, zastarjeli: ispravi(potvrda, ispravci) };
}

const procitano = new Map<string, Promise<{ dijelovi: string[]; vrsta: Vrsta | null; hash: string }>>();

/** Tekst registrirane snimke; `hash` je sha256 stvarne datoteke, ne prepisan iz registra. */
export function snimka(root: string, izvor: Pick<Izvor, 'snapshotPath' | 'ocrTranscript' | 'original'>): Promise<{ dijelovi: string[]; vrsta: Vrsta | null; hash: string }> {
  const put = join(root, izvor.snapshotPath);
  let posao = procitano.get(put);
  if (!posao) {
    posao = (async () => {
      const bytes = new Uint8Array(readFileSync(put));
      if (jeTekst(put)) {
        const tekst = new TextDecoder().decode(bytes);
        return { dijelovi: cjelineTeksta(tekst), vrsta: izvor.original?.type ?? null, hash: sha256(tekst.replace(/\r\n/g, '\n')) };
      }
      const vrsta = vrstaDokumenta(bytes);
      const hash = sha256(bytes);
      return { dijelovi: potvrdenPrijepis(root, izvor, hash) ?? (vrsta ? await cjeline(bytes, vrsta) : []), vrsta, hash };
    })();
    procitano.set(put, posao);
  }
  return posao;
}
