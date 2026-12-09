/**
 * Naplatne vrste rada na SERVERSKOJ strani (Monetizacija V1, M2 i M3).
 *
 * `specijalisticki` je od migracije 0207 prodajna vrsta rada (slot_specijalisticki,
 * pass_specijalisticki). Od M3 (odluka vlasnika 2026-12-09) nudi ga i klijent: izbornik vrste rada i
 * cjenik u `src/report/pricing.ts` (prozor i cijena isti kao products u 0207). Serverski skup je zato
 * DOSLOVNO klijentski `WORK_TYPE_ORDER`; ovaj modul ostaje kao serverski ulaz (generate-report,
 * repair-docx, create-checkout, entitlement-access) da potrosaci ne ovise o klijentskim natpisima.
 * Ovdje nema ni cijene ni prozora: server ih cita iz products (price_eur, slot_window_days), a pravo
 * nosi vlastiti snapshot prozora (entitlements.slot_window_days).
 */
import { WORK_TYPE_ORDER, isReportWorkType, type ReportWorkType } from './pricing.ts';
import { TIER_RANK, unambiguousMismatch, type WorkTypeSignals } from './work-type-estimate.ts';

/** Vrsta rada koju server prodaje i trosi. Od M3 isto sto i klijentski `ReportWorkType`. */
export type BillableWorkType = ReportWorkType;

/** Redoslijed razine (rastuca cijena), isti kao work_type CHECK u 0207. */
export const BILLABLE_WORK_TYPES: readonly BillableWorkType[] = WORK_TYPE_ORDER;

export function isBillableWorkType(value: unknown): value is BillableWorkType {
  return isReportWorkType(value);
}

export interface BillableMismatch {
  block: boolean;
  suggestedWorkType?: BillableWorkType;
}

/**
 * Serverska blokada jeftinije vrste rada (WS-2), ukljucujuci specijalisticki.
 *
 * ODJELJAK 18 (bez fallbacka specijalisticki -> diplomski): naslovnica specijalistickog rada
 * (`specialist`) se u `work-type-estimate.ts` mapira na `specijalisticki`, pa se svaka NIZA vrsta
 * (seminarski, zavrsni, diplomski) blokira i predlaze se `specijalisticki`, i na kupnji
 * (create-checkout) i na popravku (repair-docx). Do M3 je to stajalo iza prekidaca
 * SPECIALIST_TIER_ENABLED; prekidac je uklonjen kad je klijent poceo nuditi specijalisticki.
 *
 * Specijalisticki nema sidro opsega u odluci (opseg mu je isti kao diplomskom), pa ga po nacelu
 * fail-open blokira SAMO nedvosmislen signal: naslovnica doktorskog rada. Korisnik koji svjesno
 * potvrdi nizu vrstu (`confirmedMismatch`) prolazi; tu odluku donosi pozivatelj.
 */
export function billableMismatch(
  selected: BillableWorkType,
  signals: WorkTypeSignals,
  suggest: (signals: WorkTypeSignals) => ReportWorkType,
): BillableMismatch {
  // Izricito, neovisno o ubacenom `suggest`: prijedlog za specijalisticku naslovnicu je uvijek
  // specijalisticki, pa ni pozivatelj s drugom procjenom ne vraca fallback na diplomski.
  if (signals.titleMarker === 'specialist' && TIER_RANK[selected] < TIER_RANK.specijalisticki) {
    return { block: true, suggestedWorkType: 'specijalisticki' };
  }
  return unambiguousMismatch(selected, signals) ? { block: true, suggestedWorkType: suggest(signals) } : { block: false };
}
