import type { Check } from '../scoring/checks';
import { makeCheck } from '../scoring/checks';
import { requiresCitationChoice } from '../citations/choice-policy';

interface ChoiceContext {
  citationStyleExplicit?: boolean;
  profileDefinitionId?: string | null;
  citationChoiceProfileId?: string | null;
}

interface AnalysisProfile {
  citationChoiceProfileId?: string;
  citationMode?: string;
  accessDateFromProfile?: boolean;
}

const authorYear = new Set([
  'citation.recognized', 'citation.author-year.missing-reference', 'reference.uncited',
  'citation.punctuation', 'citation.author-year.suffix', 'citation.direct-quote-locator',
]);

/**
 * Primjenjuje se prije prikupljanja problema i zbrajanja bodova. Odabir stila
 * ne odlučuje o neovisnim zahtjevima poput broja izvora ili abecednog reda.
 * Profil bez potvrđenog stila i dalje pokazuje što je analizator prepoznao.
 */
export function applyCitationChoice(checks: Check[], profile: AnalysisProfile, settings: ChoiceContext): void {
  const id = profile.citationChoiceProfileId ?? settings.profileDefinitionId ?? settings.citationChoiceProfileId;
  if (!requiresCitationChoice(id) || settings.citationStyleExplicit === true) return;
  for (const check of checks) {
    if (!check.scored || !check.id) continue;
    const styleDependent = authorYear.has(check.id) || check.id.startsWith('legal.')
      || (check.id === 'reference.access-date' && !profile.accessDateFromProfile)
      || (check.id === 'reference.completeness' && profile.citationMode === 'legal-notes');
    if (!styleDependent) continue;
    // Pravni motor i glavni rezultat dijele iste provjere. Oba moraju prikazati
    // isti status, uključujući izvorni nalaz kao napomenu umjesto pogreške.
    Object.assign(check, makeCheck(check.category, check.title, 'informational', 0, 0,
      'Stil citiranja nije izričito odabran za ovaj rad. ' + check.detail, check.issue));
  }
}
