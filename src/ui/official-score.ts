/**
 * SMIJE LI SE OCJENA PRIKAZATI KAO OCJENA.
 *
 * Profil razine dokaza E nema nijedno bodovano pravilo iz sluzbenog izvora, a motor mu svejedno
 * racuna broj iz opcih provjera. "100/100" bi ondje tvrdilo uskladjenost s fakultetom koju nitko nije
 * mjerio. Izracun i spremljeni podaci ostaju isti; ovaj modul odlucuje samo o PRIKAZU, i to na
 * jednom mjestu za rezultat, povijest i izvoz. Uvjet je razina dokaza, nikad popis fakulteta.
 */
import { profileClaimFor } from './profile-claim';
import { eligibleDefinitionsFor, resolveDefinition, type RoutableProfile } from './work-selection';

export const NEMA_SLUZBENIH_PRAVILA = 'Nema službenih pravila za ocjenu';

export function imaSluzbenaPravila(profileId: string | null | undefined): boolean {
  return profileClaimFor(profileId)?.claim !== 'E';
}

/** Ocjena za prikaz: broj, ili `null` kad je nema ili je profil ne moze potkrijepiti. */
export function ocjenaZaPrikaz(score: unknown, profileId: string | null | undefined): number | null {
  return typeof score === 'number' && Number.isFinite(score) && imaSluzbenaPravila(profileId) ? score : null;
}

/** Natpis statusa profila: djelomican profil bez ijednog sluzbenog pravila ne nosi "Službene tehničke provjere". */
export function natpisStatusa(label: string, statusKey: string, profileId: string | null | undefined): string {
  return statusKey === 'partial' && !imaSluzbenaPravila(profileId) ? 'Opća tehnička provjera' : label;
}

/** Profil zapisa povijesti iz spremljenog odabira (zapis nema id profila), ISTIM pravilom kao intake. */
export function profilIzOdabira(
  registar: RoutableProfile[],
  ids: { unit?: string; program?: string; workType?: string; variant?: string } | null | undefined,
): string | null {
  if (!ids?.unit || !ids.program || !ids.workType) return null;
  return resolveDefinition(eligibleDefinitionsFor(registar, ids.unit, ids.program, ids.workType), ids.variant ?? 'default')?.id ?? null;
}
