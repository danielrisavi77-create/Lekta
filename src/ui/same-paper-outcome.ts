/**
 * ISHOD KOJI STIGNE NAKON STO JE ISTI RAD PONOVNO ANALIZIRAN.
 *
 * Otkljucavanje i serverski popravak traju, a korisnik smije u medjuvremenu ponovno analizirati rad. Ishod
 * pripada datoteci, ne objektu rezultata: isti rad ga dobiva na novom rezultatu, drugi rad nikad.
 */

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

/** Panel ciji je popravak poslan. Zivi dok korisnik ne vidi ishod, i kad se rezultat ispod njega zamijeni. */
export interface SentRepair<TItem, THandle> {
  file: File;
  wrap: HTMLElement;
  items: TItem[];
  textItems: TItem[];
  handle: THandle;
  /** Rezultat uz koji panel trenutno stoji. */
  result: unknown;
  /** Popravak je gotov, a korisnik ishod jos nije vidio. */
  done: boolean;
}

const poslani = new Set<SentRepair<unknown, unknown>>();

export function holdSentRepair(popravak: SentRepair<unknown, unknown>): void {
  popravak.done = false;
  poslani.add(popravak);
}

/** `seen`: ishod je ispisan u panel koji korisnik gleda, pa ga sljedeca analiza ne mora vracati. */
export function settleSentRepair(popravak: SentRepair<unknown, unknown>, seen: boolean): void {
  popravak.done = true;
  if (seen) poslani.delete(popravak);
}

export async function sentRepairFor<TItem, THandle>(file: File | null): Promise<SentRepair<TItem, THandle> | null> {
  for (const p of poslani) if (await samePaper(p.file, file)) return p as SentRepair<TItem, THandle>;
  return null;
}

/** Vrati panel uz novi rezultat istoga rada, umjesto novog koji bi isti popravak nudio ispocetka. */
export function showSentRepair(popravak: SentRepair<unknown, unknown>, mount: HTMLElement, result: unknown, file: File): void {
  popravak.result = result;
  popravak.file = file;
  if (popravak.done) poslani.delete(popravak);
  if (!popravak.wrap.querySelector('[data-repair-earlier]')) {
    const p = mount.ownerDocument.createElement('p');
    p.dataset.repairEarlier = '';
    p.textContent = 'Popravak je poslan prije ponovne provjere, po tadašnjim postavkama. Rezultat je u ovom panelu. Za novi popravak ponovno analiziraj rad kad ovaj završi.';
    popravak.wrap.prepend(p);
  }
  mount.replaceChildren(popravak.wrap);
}
