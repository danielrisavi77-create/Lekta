import type { ThesisProfile } from './profile-schema';
import { FIXER_IDS } from '../repair/apply-fixers';
import { ACADEMIC_YEAR_RE } from './academic-year';
import { isRequiredSectionKind, SECTION_PLACES } from '../analysis/required-sections-structure';

export interface ProfileValidationError {
  profileId: string;
  message: string;
}

/**
 * Strukturna validacija profila. Faza 2: provjera unitId u katalogu, programa,
 * vrsta rada, citatnih stilova i HTTPS izvora (vidi QA konzolu u src/main.ts).
 * Zasad minimalna provjera identiteta.
 */
export function validateProfiles(profiles: ThesisProfile[]): ProfileValidationError[] {
  const errors: ProfileValidationError[] = [];
  const seen = new Set<string>();
  for (const profile of profiles) {
    if (!profile.id) {
      errors.push({ profileId: '(bez id-a)', message: 'Profil nema id.' });
      continue;
    }
    if (seen.has(profile.id)) {
      errors.push({ profileId: profile.id, message: 'Duplikat id-a profila.' });
    }
    seen.add(profile.id);

    // Repair Engine (REPAIR_ENGINE.md sekcija 3): autoFixable:true je dopusteno SAMO na
    // ljudski verificiranom pravilu (status 'verified') i uz postavljen fixerId. Time
    // nijedno neverificirano ili nemapirano pravilo ne moze pisati u korisnikov docx.
    for (const entry of profile.ruleEntries ?? []) {
      // academicYear (opcionalni override): format "2025./2026." i uzastopne godine,
      // inace bi se u UI-ju prikazala besmislena godina verifikacije.
      if (entry.academicYear != null) {
        const m = ACADEMIC_YEAR_RE.test(entry.academicYear);
        const years = entry.academicYear.match(/^(\d{4})\.\/(\d{4})\.$/);
        if (!m || !years || Number(years[2]) !== Number(years[1]) + 1) {
          errors.push({
            profileId: profile.id,
            message: `Pravilo ${entry.ruleId}: academicYear "${entry.academicYear}" nije oblika "2025./2026." s uzastopnim godinama.`,
          });
        }
      }
      // Nepoznat dio ili mjesto bi se tiho citao kao "ispred uvoda", pa bi umetanje otislo na krivu stranu.
      const place = entry.checkId === 'required-section-rules' ? (entry.value as { place?: unknown } | null | undefined)?.place : undefined;
      if (place !== undefined) {
        const rows = place && typeof place === 'object' && !Array.isArray(place) ? Object.entries(place) : [];
        const bad = rows.filter(([kind, where]) => !isRequiredSectionKind(kind) || !(SECTION_PLACES as readonly unknown[]).includes(where));
        if (!rows.length || bad.length) {
          errors.push({
            profileId: profile.id,
            message: `Pravilo ${entry.ruleId}: place mora po poznatom dijelu reci ${SECTION_PLACES.join(' ili ')} (neispravno: ${JSON.stringify(bad.length ? Object.fromEntries(bad) : place)}).`,
          });
        }
      }
      if (entry.autoFixable !== true) continue;
      if (!entry.fixerId) {
        errors.push({
          profileId: profile.id,
          message: `Pravilo ${entry.ruleId}: autoFixable:true bez fixerId-a.`,
        });
      } else if (!(FIXER_IDS as readonly string[]).includes(entry.fixerId)) {
        // Tipfeler u fixerId-u bi u runtimeu tiho preskocio placeni popravak.
        errors.push({
          profileId: profile.id,
          message: `Pravilo ${entry.ruleId}: nepoznat fixerId "${entry.fixerId}" (poznati: ${FIXER_IDS.join(', ')}).`,
        });
      }
      if (entry.status !== 'verified') {
        errors.push({
          profileId: profile.id,
          message: `Pravilo ${entry.ruleId}: autoFixable:true na pravilu koje nije status:"verified" (trenutno: ${entry.status ?? 'bez statusa'}).`,
        });
      }
    }
    // recommendedFixerId (neobavezni "preporuceno" popravak za nebodovano pravilo): isti
    // fixerId-tipfeler rizik kao autoFixable, plus zabrana kombiniranja s autoFixable (dvostruko).
    for (const entry of profile.ruleEntries ?? []) {
      if (!entry.recommendedFixerId) continue;
      if (!(FIXER_IDS as readonly string[]).includes(entry.recommendedFixerId)) {
        errors.push({
          profileId: profile.id,
          message: `Pravilo ${entry.ruleId}: nepoznat recommendedFixerId "${entry.recommendedFixerId}" (poznati: ${FIXER_IDS.join(', ')}).`,
        });
      }
      if (entry.autoFixable === true) {
        errors.push({
          profileId: profile.id,
          message: `Pravilo ${entry.ruleId}: recommendedFixerId i autoFixable:true na istom zapisu (odaberi jedno).`,
        });
      }
    }
  }
  return errors;
}
