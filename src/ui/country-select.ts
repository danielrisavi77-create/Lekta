/**
 * ODABIR ZEMLJE nad popisom ustanova. Hrvatska je zadana i njezin se popis ne mijenja; ustanova
 * druge zemlje (poveznica, zapamcene postavke, prepoznavanje iz rada) sama postavlja svoju zemlju.
 */
import { COUNTRIES, HOME, catalogFor, countryOfInstitution, everyUnit } from '../catalog/svijet-catalog';
import type { CatalogInstitution } from '../profiles/profile-schema';
import { escapeHtml } from '../utils/helpers';

const field = (doc: Document): HTMLSelectElement | null => doc.querySelector('#countrySelect');

export function initCountrySelect(doc: Document, changed: () => void): void {
  const el = field(doc);
  if (!el) return;
  el.innerHTML = COUNTRIES.map((c) => `<option value="${escapeHtml(c.country)}">${escapeHtml(c.countryName)}</option>`).join('');
  el.value = HOME.country;
  el.addEventListener('change', changed);
}

/** Ustanove odabrane zemlje. */
export const currentCatalog = (doc: Document): CatalogInstitution[] => catalogFor(field(doc)?.value);

/** Ustanova jedinice u bilo kojoj zemlji, ili prazno. */
export const institutionOfUnit = (unitId: string | undefined): string =>
  everyUnit().find((u) => u.id === unitId)?.institutionId ?? '';

/** Postavlja zemlju ustanove; `true` kad popis ustanova treba iscrtati ponovno. */
export function followInstitution(doc: Document, institutionId: string): boolean {
  const el = field(doc);
  const wanted = countryOfInstitution(institutionId);
  if (!el || el.value === wanted) return false;
  el.value = wanted;
  return true;
}

/** Zemlja i grad za izvjestaj. Grad se vodi samo za Hrvatsku, kao i do sada. */
export function selectedPlace(doc: Document): { country: string; city: string | null } {
  const code = field(doc)?.value || HOME.country;
  const country = COUNTRIES.find((c) => c.country === code)?.countryName ?? HOME.countryName;
  return { country, city: code === HOME.country ? 'Zagreb' : null };
}
