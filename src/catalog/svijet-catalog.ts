/**
 * Katalog ustanova izvan Hrvatske (`data/catalog/svijet-catalog.json`, pece `scripts/svijet/profili.mts`).
 *
 * Odvojen je od `ZAGREB_CATALOG` namjerno: `program-selection.json`, javne brojke i alati idu po
 * redoslijedu hrvatskog kataloga. Zemlja se cita iz podataka, pa nova zemlja ne trazi izmjenu koda.
 * Dinamicki uvoz (kao registar profila) drzi ga izvan pocetnog grafa ulaza `rad`.
 */
import type { CatalogInstitution, CatalogUnit } from '../profiles/profile-schema';
import { ZAGREB_CATALOG } from './catalog-loader';

export interface WorldInstitution extends CatalogInstitution {
  /** ISO 3166-1 alpha-2. */
  country: string;
  countryName: string;
  aliases?: string[];
}

const { default: raw } = await import('../../data/catalog/svijet-catalog.json');
export const WORLD_CATALOG = raw as unknown as WorldInstitution[];

export const HOME = { country: 'HR', countryName: 'Hrvatska' } as const;

/** Zemlje u izborniku: Hrvatska prva, ostale redom iz podataka. */
export const COUNTRIES: ReadonlyArray<{ country: string; countryName: string }> = [
  HOME,
  ...new Map(WORLD_CATALOG.map((i) => [i.country, { country: i.country, countryName: i.countryName }])).values(),
];

export function catalogFor(country: string | undefined): CatalogInstitution[] {
  return !country || country === HOME.country ? ZAGREB_CATALOG : WORLD_CATALOG.filter((i) => i.country === country);
}

export type UnitWithInstitution = CatalogUnit & { institutionId: string; institutionName: string };

export const unitsOf = (catalog: readonly CatalogInstitution[]): UnitWithInstitution[] =>
  catalog.flatMap((g) => g.units.map((u) => ({ ...u, institutionId: g.id, institutionName: g.name })));

/** Jedinice svih zemalja; za poveznicu, zapamcene postavke i sesiju, koje nose samo id. */
export const everyUnit = (): UnitWithInstitution[] => [...unitsOf(ZAGREB_CATALOG), ...unitsOf(WORLD_CATALOG)];

/** Zemlja kojoj ustanova pripada; nepoznat id ostaje u Hrvatskoj. */
export const countryOfInstitution = (id: string): string =>
  WORLD_CATALOG.find((i) => i.id === id)?.country ?? HOME.country;
