/**
 * SMIJE LI SE OCJENA PRIKAZATI KAO OCJENA.
 *
 * Profil razine dokaza E nema nijedno bodovano pravilo iz sluzbenog izvora, a motor mu svejedno
 * racuna broj iz opcih provjera. "100/100" bi ondje tvrdilo uskladjenost s fakultetom koju nitko nije
 * mjerio. Izracun i spremljeni podaci ostaju isti; ovaj modul odlucuje samo o PRIKAZU, i to na
 * jednom mjestu za rezultat, povijest i izvoz. Uvjet je razina dokaza, nikad popis fakulteta.
 */
import { formatOdredujeMentor, profileClaimFor } from './profile-claim';
import { eligibleDefinitionsFor, resolveDefinition, type RoutableProfile } from './work-selection';

export const NEMA_SLUZBENIH_PRAVILA = 'Nema službenih pravila za ocjenu';
/** Audiovizualni zavrsni: izvor za prateci tekst upucuje na mentora (odluka vlasnika 2026-12-24). */
export const PREMA_MENTORU = 'Oblikovanje prema uputama mentora';
/** Pravila odabranog profila nisu se ucitala, pa je motor racunao broj po opcim pravilima. */
export const OPCA_PROVJERA = 'Opća provjera, bez službene ocjene';

export function imaSluzbenaPravila(profileId: string | null | undefined): boolean {
  return profileClaimFor(profileId)?.claim !== 'E' && !formatOdredujeMentor(profileId);
}

/** Natpis umjesto ocjene za profil koji je ne prikazuje. */
export function natpisBezOcjene(profileId: string | null | undefined): string {
  return formatOdredujeMentor(profileId) ? PREMA_MENTORU : NEMA_SLUZBENIH_PRAVILA;
}

export function objasnjenjeBezOcjene(profileId: string | null | undefined): string {
  return formatOdredujeMentor(profileId)
    ? 'Format i opseg teksta uz audiovizualni rad određuje mentor, pa Lekta ne daje ocjenu. Nalazi su samo preporuka.'
    : 'Za ovaj profil nema bodovanih pravila iz službenog izvora, pa nalazi dolaze iz opće provjere.';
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

interface OcijenjenRezultat {
  score?: unknown;
  details?: { profileDefinitionId?: string | null; academicContext?: { predates?: boolean } } | null;
  settings?: { rulesUnavailable?: boolean } | null;
}

/** Rezultat analize po profilu koji nema nijedno bodovano pravilo iz sluzbenog izvora. */
export function bezSluzbenihPravila(r: OcijenjenRezultat | null | undefined): boolean {
  return !imaSluzbenaPravila(r?.details?.profileDefinitionId);
}

/** Ocjena rezultata za prikaz na stranici rezultata; `r.score` se ispisuje samo kroz ovo. */
export function ocjenaRezultata(r: OcijenjenRezultat | null | undefined): number | null {
  if (r?.details?.academicContext?.predates) return null;
  return ocjenaZaPrikaz(r?.score, r?.details?.profileDefinitionId);
}

/** Zasto broj ne smije napustiti stranicu rezultata (povijest, izvoz, dijeljenje); `null` kad smije. */
export function razlogBezOcjene(r: OcijenjenRezultat | null | undefined): string | null {
  if (r?.details?.academicContext?.predates) return 'Provjeri izdanje uputa za godinu rada';
  return r?.settings?.rulesUnavailable ? OPCA_PROVJERA : bezSluzbenihPravila(r) ? natpisBezOcjene(r?.details?.profileDefinitionId) : null;
}

/** Ocjena koja se dijeli, izvozi i usporeduje s ranijim provjerama. */
export function sluzbenaOcjena(r: OcijenjenRezultat | null | undefined): number | null {
  return razlogBezOcjene(r) ? null : ocjenaRezultata(r);
}

/**
 * Ocjena spremljenog zapisa povijesti. Zapis se ne mijenja; odabir bez profila nema sluzbenih pravila,
 * a `opcaProvjera` nosi provjera kojoj se pravila nisu ucitala. Stariji zapisi oznaku nemaju.
 */
export function ocjenaZapisa(
  registar: RoutableProfile[], x: { score?: unknown; opcaProvjera?: boolean; selectionIds?: Parameters<typeof profilIzOdabira>[1] },
): number | null {
  const id = profilIzOdabira(registar, x.selectionIds);
  return id === null || x.opcaProvjera ? null : ocjenaZaPrikaz(x.score, id);
}

/** Kopija za preuzimanje: broj koji sucelje ne pokazuje ne smije stajati ni u datoteci. Mijenja predani objekt. */
export function ocjenaZaIzvoz<T extends object>(kopija: T, r: OcijenjenRezultat): T {
  const razlog = razlogBezOcjene(r);
  return razlog ? Object.assign(kopija, { score: null, scoreLabel: razlog }) : kopija;
}

/** Oznaka prstena kad ocjene nema: profil je ne moze potkrijepiti ili ne boduje. */
export function metaBezOcjene(r: OcijenjenRezultat | null | undefined): { label: string; color: string; text: string } {
  if (r?.details?.academicContext?.predates) return {
    label: 'Orijentacijska provjera', color: 'var(--muted)',
    text: 'Datum na naslovnici prethodi odabranim uputama. Provjeri koje su upute vrijedile pri predaji.',
  };
  const id = r?.details?.profileDefinitionId;
  return bezSluzbenihPravila(r)
    ? { label: natpisBezOcjene(id), color: 'var(--muted)', text: objasnjenjeBezOcjene(id) }
    : { label: 'Nije bodovano', color: 'var(--muted)', text: 'Ovaj profil ne daje bodovnu ocjenu; prikazane provjere su informativne.' };
}
