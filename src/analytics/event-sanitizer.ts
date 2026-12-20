/**
 * Jedini izvor istine za dodatne podatke prvostrane analitike.
 *
 * Event name, path, version i timestamp nisu dio ovog objekta; trackEvent/Edge ih nose zasebno.
 * Ovdje prolaze samo unaprijed poznati skalarni podaci koji ne sadrze studentski tekst, ime
 * datoteke, autora, e-mail, IP ili drugi osobni identifikator.
 */
import { isReportWorkType } from '../report/work-types.ts';

export const ANALYTICS_DATA_KEYS: ReadonlySet<string> = new Set([
  'package', 'profileId', 'workType', 'scoreBand', 'provider', 'source',
  'total', 'found', 'missing', 'flagged', 'checked',
  'profileStatus', 'pick', 'sizeBucket', 'category', 'issueCount', 'kind',
  'manual', 'count', 'score', 'demo', 'method', 'product', 'ruleId',
  'changes', 'stored', 'ms', 'auto', 'assisted', 'unknown', 'structureGaps',
  // T98: broj povucenih radova u provjeri postojanja izvora (`references_existence_checked`).
  'retracted',
] as const);

/**
 * A6: `profileId` je javni identifikator profila fakulteta (npr. `fpzg-diplomski`), ne osobni podatak;
 * `workType` je naplatna ili interna oznaka vrste rada. Oba imaju zatvoren oblik, pa slobodan tekst
 * ne moze proci kroz ta dva kljuca.
 */
const PROFILE_ID_SHAPE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const INTERNAL_WORK_TYPES: ReadonlySet<string> = new Set(['seminar', 'final', 'graduate', 'specialist', 'doctoral', 'article', 'project']);

export function isAnalyticsProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID_SHAPE.test(value);
}

function isAnalyticsWorkType(value: unknown): value is string {
  return typeof value === 'string' && (isReportWorkType(value) || INTERNAL_WORK_TYPES.has(value));
}

export function sanitizeAnalyticsEventData(input: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!ANALYTICS_DATA_KEYS.has(key)) continue;
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
    if (typeof value === 'string' && value.length > 200) continue;
    if (key === 'profileId' && !isAnalyticsProfileId(value)) continue;
    if (key === 'workType' && !isAnalyticsWorkType(value)) continue;
    out[key] = value;
  }
  return out;
}
