/**
 * A6: profil i vrsta rada za dogadjaje toka (`paywall_viewed`, `checkout_started`, `repair_completed`).
 *
 * Vraca samo vrijednosti koje stvarno postoje: bez odabranog profila nema `profileId`, nepoznata
 * vrsta rada se izostavlja (nikad se ne pogadja zadana). `workType` je uvijek naplatna oznaka
 * (`ReportWorkType`), isti skup koji koristi cjenik. Sanitizer ih dodatno ogranicava po obliku.
 */
import { reportWorkTypeOrNull } from '../report/report-work-type';
import type { ReportWorkType } from '../report/work-types';
import { isAnalyticsProfileId } from './event-sanitizer';

export interface JourneyContext { profileId?: string; workType?: ReportWorkType }

export function journeyContext(profileId: unknown, workType: unknown): JourneyContext {
  const wt = reportWorkTypeOrNull(workType);
  return {
    ...(isAnalyticsProfileId(profileId) ? { profileId } : {}),
    ...(wt ? { workType: wt } : {}),
  };
}

export function journeyContextFor(
  result: { details?: { profileDefinitionId?: unknown } | null; settings?: { workType?: unknown } | null } | null | undefined,
): JourneyContext {
  return journeyContext(result?.details?.profileDefinitionId, result?.settings?.workType);
}
