/**
 * ISHOD KOJI STIGNE NAKON STO JE ISTI RAD PONOVNO ANALIZIRAN.
 *
 * Otkljucavanje i serverski popravak traju, a korisnik smije u medjuvremenu ponovno analizirati rad. Ishod
 * pripada datoteci, ne objektu rezultata: isti rad ga dobiva na novom rezultatu, drugi rad nikad.
 */

import { OZNAKA } from './repair-empty';

/** Isti objekt, ili ponovno ucitana datoteka jednakog imena, vremena izmjene i sadrzaja. */
async function samePaper(a: File | null, b: File | null): Promise<boolean> {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.name !== b.name || a.size !== b.size || a.lastModified !== b.lastModified) return false;
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map((s) => new Uint8Array(s));
  return x.length === y.length && x.every((bajt, i) => bajt === y[i]);
}

export interface UnlockableResult {
  settings?: unknown;
  score?: unknown;
  checks?: unknown;
  fullReport?: unknown;
  fullReportSlotId?: string | null;
}

let otkljucan: { file: File | null; izvor: UnlockableResult } | null = null;

/** Izvjestaj je otkljucan za `izvor`, ali se `izvor` vise ne prikazuje. */
export function holdUnlockedReport(izvor: UnlockableResult, file: File | null): void {
  otkljucan = { file, izvor };
}

/**
 * Preda cekajuci izvjestaj novom rezultatu istoga rada i vrati poruku za korisnika. Izvjestaj opisuje
 * provjere iz kojih je nastao, pa vrijedi samo uz jednake postavke i jednake provjere. Prazna poruka znaci
 * da za taj rad nista ne ceka.
 */
export async function takeUnlockedReport(novi: UnlockableResult, file: File | null): Promise<string> {
  const ceka = otkljucan;
  if (!ceka || !await samePaper(ceka.file, file) || otkljucan !== ceka) return '';
  otkljucan = null;
  const otisak = (r: UnlockableResult) => JSON.stringify([r.settings, r.score, r.checks]);
  if (otisak(ceka.izvor) !== otisak(novi)) return 'Izvještaj je otključan, klikni ponovno.';
  novi.fullReport = ceka.izvor.fullReport;
  novi.fullReportSlotId = ceka.izvor.fullReportSlotId;
  return 'Puni izvještaj je otključan.';
}

/**
 * `unknown`: veza je pukla nakon slanja, pa popravak mozda jos traje. `checked`: korisnik je nakon toga
 * pregledao "Moji popravci". `replaced`: uz rezultat vec stoji novi panel, pa stari vise nista ne radi.
 */
export type SentRepairStatus = 'running' | 'delivered' | 'failed' | 'unknown' | 'checked' | 'replaced';

/** Panel ciji je popravak poslan. Zivi dok korisnik ne vidi ishod, i kad se rezultat ispod njega zamijeni. */
export interface SentRepair<TItem, THandle> {
  file: File;
  wrap: HTMLElement;
  items: TItem[];
  textItems: TItem[];
  handle: THandle;
  /** Rezultat iz kojeg je panel nastao: po njegovim postavkama ide svako slanje. */
  origin: { settings?: unknown };
  /** Rezultat uz koji panel trenutno stoji. */
  result: { settings?: unknown };
  status: SentRepairStatus;
}
type AnyRepair = SentRepair<unknown, unknown>;

const poslani = new Set<AnyRepair>();
const istePostavke = (a: { settings?: unknown }, b: { settings?: unknown }): boolean => JSON.stringify(a.settings) === JSON.stringify(b.settings);

/** Uz panel stoji rezultat po drugim postavkama, pa iz njega vise nista ne smije na posluzitelj. */
export function repairSuperseded(popravak: AnyRepair): boolean {
  return !istePostavke(popravak.origin, popravak.result);
}

export function holdSentRepair(popravak: AnyRepair): void {
  popravak.status = 'running';
  poslani.add(popravak);
}

/**
 * `seen`: ishod je ispisan u panel koji korisnik gleda, pa ga sljedeca analiza ne mora vracati. Nepoznat ishod
 * se vraca uvijek, jer bi novi panel istog rada mogao pokrenuti drugi popravak dok prvi jos traje.
 */
export function settleSentRepair(popravak: AnyRepair, status: SentRepairStatus, seen: boolean): void {
  popravak.status = status;
  if (seen && status !== 'unknown') poslani.delete(popravak);
}

/** Ustupi mjesto novom panelu pri sljedecoj gradnji. `false`: novi panel vec postoji. */
export function releaseSentRepair(popravak: AnyRepair): boolean {
  if (popravak.status === 'replaced') return false;
  if (popravak.status === 'unknown') popravak.status = 'checked';
  poslani.add(popravak);
  return true;
}

export async function sentRepairFor<TItem, THandle>(file: File | null): Promise<SentRepair<TItem, THandle> | null> {
  for (const p of poslani) if (await samePaper(p.file, file)) return p as SentRepair<TItem, THandle>;
  return null;
}

/**
 * Vrati panel uz novi rezultat istoga rada, umjesto novog koji bi isti popravak nudio ispocetka. `false`: popravak
 * nije uspio, a postavke su druge, pa treba novi panel (`replaceSentRepair`).
 */
export function showSentRepair(popravak: AnyRepair, mount: HTMLElement, result: { settings?: unknown }, file: File): boolean {
  const { status } = popravak;
  if ((status === 'failed' || status === 'checked') && !istePostavke(popravak.origin, result)) return false;
  popravak.result = result;
  popravak.file = file;
  if (status === 'delivered' || status === 'failed') poslani.delete(popravak);
  if (!popravak.wrap.querySelector('[data-repair-earlier]')) {
    const p = mount.ownerDocument.createElement('p');
    p.dataset.repairEarlier = '';
    p.textContent = 'Popravak je poslan prije ponovne provjere, po tadašnjim postavkama. Rezultat je u ovom panelu. Za novi popravak ponovno analiziraj rad kad ovaj završi.';
    popravak.wrap.prepend(p);
  }
  mount.replaceChildren(popravak.wrap);
  return true;
}

/** Novi panel je izgraden: iznad njega ostaje poruka starog, bez gumba koji bi slali po starim postavkama. */
export function replaceSentRepair(popravak: AnyRepair, mount: HTMLElement): void {
  const provjeren = popravak.status === 'checked';
  popravak.status = 'replaced';
  poslani.delete(popravak);
  const okvir = mount.ownerDocument.createElement('div');
  okvir.dataset.repairFailed = '';
  okvir.setAttribute(OZNAKA, ''); // poruka nije ponuda popravka
  okvir.className = 'lekta-repair-panel__summary';
  okvir.setAttribute('role', 'alert');
  if (provjeren) {
    okvir.innerHTML = '<p><strong>Ishod prijašnjeg popravka nije potvrđen.</strong> Ako je dovršen, kopija je u Moji popravci.</p>';
  } else {
    okvir.innerHTML = '<p><strong>Popravak po prijašnjim postavkama nije isporučen.</strong></p>';
    const poruka = popravak.wrap.querySelector('.lekta-repair-panel__summary')?.cloneNode(true) as HTMLElement | undefined;
    poruka?.querySelectorAll('button').forEach((b) => b.remove());
    poruka?.querySelectorAll('p,div').forEach((el) => { if (!el.textContent?.trim()) el.remove(); });
    if (poruka) okvir.append(...poruka.childNodes);
  }
  okvir.insertAdjacentHTML('beforeend', '<p>Panel ispod vrijedi za nove postavke.</p>');
  mount.prepend(okvir);
}
