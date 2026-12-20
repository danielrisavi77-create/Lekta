import { isReportWorkType, type ReportWorkType } from './pricing';

const REPORT_WORK_TYPE: Record<string, ReportWorkType> = {
  seminar: 'seminarski', final: 'zavrsni', graduate: 'diplomski', specialist: 'specijalisticki',
  doctoral: 'doktorski', article: 'zavrsni', project: 'zavrsni',
};

/** Poznata vrsta rada (naplatna ili interna oznaka) ili `null`; nikad zadana vrijednost. */
export function reportWorkTypeOrNull(workType: unknown): ReportWorkType | null {
  if (typeof workType !== 'string') return null;
  if (isReportWorkType(workType)) return workType;
  return Object.prototype.hasOwnProperty.call(REPORT_WORK_TYPE, workType) ? REPORT_WORK_TYPE[workType] : null;
}

export function toReportWorkType(workType: string): ReportWorkType {
  return reportWorkTypeOrNull(workType) ?? 'zavrsni';
}
