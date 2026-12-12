/** Zamjena za jedinicu bez ijednog programa u katalogu. */
export const FALLBACK_PROGRAM = 'Opći profil ustanove';

export function programNames(unit: { programs?: string[] }): string[] {
  return unit.programs?.length ? unit.programs : [FALLBACK_PROGRAM];
}
