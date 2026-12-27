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
import { readZip } from '../../src/repair/zip-codec';

export interface Pravilo { vrijednost: unknown; citat: string; mjesto?: string; preporuka?: boolean; citatPoVrsti?: Record<string, string> }
export interface Zapis {
  id: string; zapis?: string; ustanova: string; jedinica: string; vrste: string[];
  opseg?: Record<string, unknown> | null;
  pravila: Record<string, Pravilo>;
  napomena?: string; dokumenti: string[];
}
export interface Potvrda { zemlja: string; provjereno: string; provjerio: string; zapisi: Zapis[] }
export interface Izvor {
  id: string; kind: string; title: string; url: string; publisher: string; fetchedAt: string;
  snapshotPath: string; snapshotHash: string; validityClass: string; lastChecked: string; note?: string;
}

export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

export type Vrsta = 'pdf' | 'docx' | 'doc';

/** Vrsta po prvim bajtovima: poslužitelji cesto salju krivi Content-Type ili stranicu greske. */
export function vrstaDokumenta(b: Uint8Array): Vrsta | null {
  const glava = Buffer.from(b.subarray(0, 1024));
  if (glava.includes('%PDF-')) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'docx';
  if (b[0] === 0xd0 && b[1] === 0xcf) return 'doc';
  return null;
}

const WordExtractor = createRequire(import.meta.url)('word-extractor') as new () => { extract(b: Buffer): Promise<{ getBody(): string }> };

/** Tekst po cjelinama: stranice PDF-a, odnosno neprazni odlomci Worda (brojeni od 1). */
export async function cjeline(bytes: Uint8Array, vrsta: Vrsta): Promise<string[]> {
  if (vrsta === 'pdf') {
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: false });
    return text;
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
export function zaUsporedbu(s: string): string {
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

export function mjesto(vrsta: Vrsta, broj: number): string {
  return vrsta === 'pdf' ? `str. ${broj}` : `odlomak ${broj}`;
}

const KORIJENI: Record<string, RegExp> = {
  'seminarski': /seminarsk|семинарск/g,
  'završni': /zavr[šs]?n|завршн|bachelor|\bbsc\b|\bbs\b/g,
  'diplomski': /(?<!post)(?<!poslije)diplomsk|дипломск/g,
  'magistarski': /magist|master|магист|мастер|\bmsc\b|\bma\b|\bii ciklus/g,
  'doktorski': /doktor|disert|доктор|дисерт|\bphd\b|dissert/g,
};
/** Toliko spomena u tekstu znaci da dokument vrstu rada ureduje, a ne da je samo spominje. */
const UREDJUJE = 10;

/**
 * Odnosi li se dokument na tu vrstu rada: vrsta stoji u imenu datoteke ili je tekst sustavno spominje.
 * Citat iz upute za seminar ne dokazuje pravilo za doktorat, ni kad je ista vrijednost popisana za oba.
 */
export function pokrivaVrstu(vrsta: string, url: string, dijelovi: readonly string[]): boolean {
  const ime = decodeURIComponent(url).split('/').slice(-2).join(' ').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ');
  const tekst = dijelovi.join(' ').toLowerCase();
  const spomeni = Object.entries(KORIJENI).map(([v, re]) => ({ v, uImenu: (ime.match(re) ?? []).length > 0, n: (tekst.match(re) ?? []).length }));
  const uredjuje = spomeni.filter((s) => s.uImenu || s.n >= UREDJUJE);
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
export function snimka(root: string, izvor: Pick<Izvor, 'snapshotPath'>): Promise<{ dijelovi: string[]; vrsta: Vrsta | null; hash: string }> {
  const put = join(root, izvor.snapshotPath);
  let posao = procitano.get(put);
  if (!posao) {
    posao = (async () => {
      const bytes = new Uint8Array(readFileSync(put));
      const vrsta = vrstaDokumenta(bytes);
      return { dijelovi: vrsta ? await cjeline(bytes, vrsta) : [], vrsta, hash: sha256(bytes) };
    })();
    procitano.set(put, posao);
  }
  return posao;
}
