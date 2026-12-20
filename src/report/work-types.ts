/**
 * Naplatne vrste rada i provjera pripadnosti, bez cjenika (L2, DAN-1628).
 *
 * Analiza (report/work-type-estimate.ts, i preko nje Edge funkcija repair-docx) treba samo popis vrsta i
 * provjeru, ne iznose, prozore slota ni natpise. Odvojeno od pricing.ts da ugradbeni potrosac (Ductura) uzme
 * analizu bez cjenika i naplate, umjesto da pricing.ts zamjenjuje zakrpom. pricing.ts ponovno izvozi oba
 * simbola, pa se postojeci uvozi ne mijenjaju.
 */

/** Naplatne vrste rada (cjenovni tierovi). Razliciti od profilskih WorkType oznaka. */
export type ReportWorkType = 'seminarski' | 'zavrsni' | 'diplomski' | 'specijalisticki' | 'doktorski';

const REPORT_WORK_TYPES: Readonly<Record<ReportWorkType, true>> = {
  seminarski: true,
  zavrsni: true,
  diplomski: true,
  specijalisticki: true,
  doktorski: true,
};

export function isReportWorkType(value: unknown): value is ReportWorkType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(REPORT_WORK_TYPES, value);
}
