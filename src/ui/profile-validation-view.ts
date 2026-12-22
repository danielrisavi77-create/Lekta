/**
 * STO STUDENT VIDI O PROVJERI PROFILA.
 *
 * `fieldValidation.scope`, `confirmed`, `observedDeviations`, `productDecision` i `validationNote`
 * su radne biljeske verifikatora ("PDF-ovi se ne commitaju", "CLAUDE.md", sha256, PID-ovi). Do
 * 2026-12-22 su se ispisivale doslovno na kartici "Profil i validacija" i u detaljima profila.
 *
 * Zato ovdje nema filtra po rijecima nego POPISA DOPUSTENOG: iz tih zapisa izlaze samo brojevi, a
 * recenice pise ovaj modul. Nova biljeska u podacima ne moze procuriti jer je nitko ne cita.
 */
import { escapeHtml } from '../utils/helpers';
import type { ValidationSample } from './profile-card';

interface FieldValidationLike { sample?: ValidationSample | null }

function brojRadova(sample: ValidationSample | null | undefined): number {
  return (sample?.docxAudits ?? 0) + (sample?.publicPdfAudits ?? 0);
}

/** Jedna recenica o radovima na kojima je alat isproban; nikad ne tvrdi da su oni izvor pravila. */
export function fieldValidationText(fv: FieldValidationLike | null | undefined): string {
  const n = brojRadova(fv?.sample);
  if (!n) return 'Za ovaj profil alat nije isproban na stvarnim javno dostupnim radovima.';
  const teen = n % 100 >= 11 && n % 100 <= 14;
  const radovi = !teen && n % 10 === 1 ? 'stvarnom radu' : !teen && n % 10 >= 2 && n % 10 <= 4 ? 'stvarna rada' : 'stvarnih radova';
  return `Rad alata isproban je na ${n} ${radovi}. Ti radovi služe provjeri alata; pravila dolaze isključivo iz službenih izvora.`;
}

const TUMACENJE = 'Rezultat tumači prema statusu profila i službenim izvorima. Posebna uputa mentora ima prednost.';

const kartica = (naslov: string, tijelo: string): string =>
  `<article class="validation-card"><h3>${escapeHtml(naslov)}</h3>${tijelo}</article>`;

export function fieldValidationCardsHtml(fv: FieldValidationLike | null | undefined): string {
  return kartica('Provjera na stvarnim radovima', `<p>${escapeHtml(fieldValidationText(fv))}</p>`)
    + kartica('Kako tumačiti rezultat', `<p>${escapeHtml(TUMACENJE)}</p>`);
}

/** Zapisi bez slobodnog teksta biljeski, za izvoz koji student preuzima. */
export function studentValidation<T extends FieldValidationLike>(fv: T | null | undefined): FieldValidationLike | null {
  return fv ? { sample: fv.sample ?? null } : null;
}
