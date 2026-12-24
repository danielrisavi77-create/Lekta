/**
 * Broj ključnih riječi prema profilu. Granica koju izvor ne propisuje ne ograničava: profil smije
 * imati samo najmanji ili samo najveći broj. Bez uvoza (Deno Edge).
 */
type Bound = number | null | undefined;

/** `null` znači da redak s ključnim riječima nije prepoznat. */
export const withinKeywordBounds = (count: number | null | undefined, min: Bound, max: Bound): boolean =>
  count != null && (!min || count >= min) && (!max || count <= max);

/** Zapis za nalaz; poziva se samo kad je propisana barem jedna granica. */
export const keywordBoundsLabel = (min: Bound, max: Bound): string => {
  if (min && max) return min === max ? `${min}` : `${min} do ${max}`;
  return min ? `najmanje ${min}` : `do ${max}`;
};
