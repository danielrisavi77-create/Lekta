/**
 * Razlog zasto se umetanje obveznih dijelova ne nudi, u opisu nalaza "Dijelovi verificiranog profila".
 *
 * Kad nijedan dio nema sigurno mjesto, stavka popravka se uopce ne crta, pa njezina upozorenja nitko
 * ne vidi. Opis nalaza citaju i kartica i popis rucnih stavki. Bodovi, status i naslov se ne diraju.
 */
import { BEFORE_REFERENCES, MANY_INTROS, NO_PLACE, type RequiredSectionsStructure } from './required-sections-structure';

interface ReasonResult {
  checks?: ReadonlyArray<{ id?: string; detail?: string; issue?: { detail?: string } | null }>;
  details?: { requiredSectionsStructure?: RequiredSectionsStructure };
}

const REASONS: Record<string, string> = {
  [NO_PLACE]: 'u radu nije prepoznat naslov „Uvod” ni susjedni obvezni dio',
  [BEFORE_REFERENCES]: 'upute fakulteta traže položaj između zaključka i literature, a ondje nije prepoznat susjedni obvezni dio',
  [MANY_INTROS]: 'u radu je više naslova „Uvod”',
};
const OTHER_REASON = 'u radu nije pronađeno pouzdano mjesto';

/** Dopisuje razlog u nalaz (isti objekt je i u `issues`). Bez ponude u profilu ili uz ijedno mjesto ne mijenja nista. */
export function addMissingPlaceReason(result: ReasonResult, profile: { sectionInsertOffered?: boolean }): void {
  if (profile.sectionInsertOffered !== true) return;
  const check = result.checks?.find((c) => c.id === 'structure.sections.profile');
  const issue = check?.issue;
  // Popis dijelova stoji u detalju provjere; opis nalaza ga ne ponavlja.
  const listed = check?.detail;
  if (!issue || !listed) return;
  const missing = (result.details?.requiredSectionsStructure?.candidates ?? []).filter((c) => !c.present);
  if (missing.some((c) => c.insertionAnchor)) return;
  // Nalaz nabraja i dijelove koje popravak ne poznaje (npr. "uvod"); razlog vrijedi samo za svoje.
  const byReason = new Map<string, string[]>();
  for (const { label, warnings } of missing.filter((c) => listed.includes(c.label))) {
    const reason = warnings.map((w) => REASONS[w]).find(Boolean) ?? OTHER_REASON;
    byReason.set(reason, [...(byReason.get(reason) ?? []), `„${label}”`]);
  }
  if (!byReason.size) return;
  const text = [...byReason].map(([reason, labels]) => {
    const names = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} i ${labels[labels.length - 1]}` : labels[0];
    return `${labels.length > 1 ? 'Naslove' : 'Naslov'} ${names} popravak ne umeće: ${reason}, pa mjesto umetanja nije sigurno. Dodaj ${labels.length > 1 ? 'ih' : 'ga'} ručno.`;
  });
  issue.detail = [issue.detail, ...text].filter(Boolean).join(' ');
}
