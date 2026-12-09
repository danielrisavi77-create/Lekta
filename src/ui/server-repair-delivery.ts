/**
 * Serverski put popravka: izvjestaj o preskocenom i isporuka popravljenog dokumenta.
 *
 * Izdvojeno iz app.ts da se ugovor moze dokazati izvrsavanjem, ne citanjem izvora:
 *  - T69: serverski put mora prikazati namjerno preskocene akcije (skippedActions) i namjerno
 *    uklonjene dijelove paketa (removedPackageParts), isto kao lokalni izvjestaj.
 *  - Isporuka: gumb za preuzimanje smije se pojaviti tek kad je ponovna analiza i provjera
 *    regresija gotova (src/repair/CLAUDE.md, "detectPassRegressions ide prije preporuke za
 *    preuzimanje"). Kad provjera ne uspije, sucelje to kaze i nudi oba dokumenta bez preporuke;
 *    dokument se nikad ne zarobljava.
 */
import { classifyRepairReport, nothingAppliedHeadline } from './repair-panel';

export interface ServerRepairReportInput {
  changelog: { ruleId: string; afterLabel: string }[];
  skipped: string[];
  skippedReasons?: Record<string, string>;
  skippedActions?: Record<string, string[]>;
  removedPackageParts?: string[];
}

/**
 * Retci izvjestaja ispod naslova "Popravljeno na serveru": vec uskladjeno, nije moguce, namjerno
 * nije provedeno i uklonjeni dijelovi paketa. Prazan string kad nema nicega za reci.
 */
export function serverRepairReportHtml(
  out: ServerRepairReportInput,
  labelOf: (ruleId: string) => string,
  esc: (value: string) => string,
): string {
  const { alreadyOk, cannotFix, skippedNotes } = classifyServerReport(out, labelOf);
  const parts: string[] = [];
  if (alreadyOk.length) parts.push(`<p>Već usklađeno, nije trebalo mijenjati: ${alreadyOk.map(esc).join(', ')}.</p>`);
  if (cannotFix.length) parts.push(`<p>Nije primijenjeno: ${cannotFix.map(esc).join(', ')}.</p>`);
  if (skippedNotes.length) parts.push(`<p data-repair-skipped-actions>Nije provedeno: ${skippedNotes.map(esc).join('; ')}.</p>`);
  const removed = out.removedPackageParts ?? [];
  if (removed.length) {
    parts.push(`<p class="muted" data-repair-removed-parts>Uklonjeni prazni ili nereferencirani dijelovi paketa: ${removed.map(esc).join(', ')}.</p>`);
  }
  return parts.join('');
}

/**
 * Sazetak serverskog odgovora bez izmjena (changelog prazan). Naslov je isti kao na lokalnom putu
 * (nothingAppliedHeadline): uz namjerno preskocenu akciju ne smije tvrditi da izmjene nisu bile
 * potrebne (T69, T65 krug 3).
 */
export function serverNoChangeSummaryHtml(
  out: ServerRepairReportInput,
  labelOf: (ruleId: string) => string,
  esc: (value: string) => string,
): string {
  const { alreadyOk, cannotFix, skippedNotes } = classifyServerReport(out, labelOf);
  return `<strong>${esc(nothingAppliedHeadline(alreadyOk, cannotFix, skippedNotes))}</strong>${serverRepairReportHtml(out, labelOf, esc)}`;
}

function classifyServerReport(out: ServerRepairReportInput, labelOf: (ruleId: string) => string) {
  return classifyRepairReport(
    {
      // classifyRepairReport iz changeloga cita samo ruleId i afterLabel (skippedActionNotes);
      // serverski zapis nema fixerId, pa se tip suzava ovdje.
      changelog: out.changelog.map((c) => ({ ruleId: c.ruleId, afterLabel: c.afterLabel, beforeLabel: '' })) as never,
      skipped: out.skipped,
      // Razlozi su na zici stringovi; classifyRepairReport gleda samo 'already-ok'.
      skippedReasons: (out.skippedReasons ?? {}) as never,
      ...(out.skippedActions ? { skippedActions: out.skippedActions } : {}),
    },
    labelOf,
  );
}

/** Ishod ponovne analize popravljenog dokumenta, onako kako odlucuje o isporuci. */
export type ServerDeliveryVerdict =
  | { kind: 'verified'; regressions: number }
  | { kind: 'unverified' };

/**
 * HTML isporuke popravljenog dokumenta, NAKON provjere.
 *
 * - provjereno bez regresije: popravljeni je glavna ponuda,
 * - provjereno s regresijom: izvorni je glavna ponuda (gumb nosi blok regresije), popravljeni ostaje
 *   sporedan izbor,
 * - provjera nije uspjela: posteno stanje, oba dokumenta ravnopravno, bez preporuke.
 */
export function serverRepairDeliveryHtml(verdict: ServerDeliveryVerdict): string {
  if (verdict.kind === 'unverified') {
    return '<div data-repair-unverified><p><strong>Provjeru popravljenog dokumenta nije bilo moguće dovršiti.</strong> '
      + 'Zato ne možemo potvrditi da popravak nije srušio neku provjeru koja je prije prolazila. '
      + 'Prije predaje otvori popravljeni dokument i pregledaj ga.</p>'
      + '<p><button type="button" class="btn btn-secondary" data-repair-download>Preuzmi popravljeni dokument</button> '
      + '<button type="button" class="btn btn-secondary" data-repair-original>Preuzmi izvorni dokument</button></p></div>';
  }
  if (verdict.regressions > 0) {
    return '<p><button type="button" class="btn btn-secondary btn-sm" data-repair-download>Ipak preuzmi popravljeni dokument</button></p>';
  }
  return '<p><button type="button" class="btn btn-primary" data-repair-download>Preuzmi popravljeni dokument</button></p>';
}

/** Mjesto isporuke u prvom sazetku: gumb se pojavljuje tek nakon provjere (renderServerRepairDelivery). */
export const SERVER_DELIVERY_PENDING_HTML = '<div data-repair-delivery><p class="muted">Preuzimanje će biti ponuđeno čim provjera popravljenog dokumenta završi.</p></div>';

/** ruleId -> citljiva oznaka stavke (RE-31); sirovi slug kad stavke nema. */
export function labelLookup(items: readonly { ruleId?: string; label?: string }[]): (ruleId: string) => string {
  return (ruleId) => items.find((i) => i.ruleId === ruleId)?.label || ruleId;
}

/**
 * Isporuka NAKON provjere: upise gumbe prema presudi u mjesto iz SERVER_DELIVERY_PENDING_HTML i
 * ozici ih. Gumbi za izvornik (i oni iz bloka regresije) zicu se ovdje, nakon zadnjeg innerHTML
 * pisanja, inace bi se handler izgubio.
 */
export function renderServerRepairDelivery(
  summary: HTMLElement,
  verdict: ServerDeliveryVerdict,
  download: { fixed: () => void; original: () => void },
): void {
  const box = summary.querySelector<HTMLElement>('[data-repair-delivery]');
  if (box) {
    box.innerHTML = serverRepairDeliveryHtml(verdict);
    const fixed = box.querySelector<HTMLButtonElement>('[data-repair-download]');
    if (fixed) fixed.onclick = download.fixed;
  }
  for (const btn of Array.from(summary.querySelectorAll<HTMLButtonElement>('[data-repair-original]'))) btn.onclick = download.original;
}
