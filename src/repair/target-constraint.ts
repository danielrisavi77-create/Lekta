/**
 * Ciljana vrijednost popravka kad pravilo NIJE jedna tocna vrijednost.
 *
 * Zasto postoji: do 2026-11-29 je popravak iz svakog pravila uzimao PRVU vrijednost (`size[0]`,
 * `font[0]`) i propisane margine upisivao kao tocne. Posljedica: rad od 14 pt pod pravilom
 * "10 do 12 pt" dobivao je 10 pt umjesto 12, rad od 11 pt pod "12 ili 11 pt" (fesb) dizao se na
 * 12 iako ga analiza prihvaca, a lijeva margina od 3,5 cm pod "najmanje 2,5 cm" (forenzika)
 * spustala se na 2,5.
 *
 * Pravilo je jedno za sve dimenzije i jednako analizi:
 *  - vrijednost koju pravilo prihvaca ne dira se (`null`);
 *  - vrijednost izvan raspona ide na NAJBLIZU granicu (14 -> 12, 9 -> 10);
 *  - kod minimuma se dize samo ako je ispod, kod maksimuma spusta samo ako je iznad;
 *  - tocno pravilo ostaje tocno.
 *
 * Bez ovisnosti, da se moze uvesti i u Deno Edge funkciju.
 */

export type TargetConstraint =
  | { kind: 'exact'; value: number }
  /** Diskretan skup dopustenih vrijednosti, redoslijed iz profila (nije nuzno sortiran). */
  | { kind: 'set'; values: readonly number[] }
  | { kind: 'min'; value: number }
  | { kind: 'max'; value: number }
  | { kind: 'range'; min: number; max: number };

/**
 * Nova vrijednost za `current`, ili `null` kad je `current` vec prihvatljiv i ne smije se dirati.
 *
 * `tolerance` je ista usporedba kao `near(a, b, t)` u analizi (`|a - b| <= t`), pa vrijednost koju
 * analiza prihvaca popravak ne mijenja.
 *
 * Kod skupa se bira najbliza vrijednost po udaljenosti; kod jednake udaljenosti pobjeduje ona koja je
 * u profilu navedena PRVA, jer je to vrijednost koju je popravak i dosad nudio.
 */
export function resolveTarget(current: number, constraint: TargetConstraint, tolerance = 0): number | null {
  const within = (a: number, b: number) => Math.abs(a - b) <= tolerance;
  switch (constraint.kind) {
    case 'exact':
      return within(current, constraint.value) ? null : constraint.value;
    case 'set': {
      const values = constraint.values.filter((v) => Number.isFinite(v));
      if (!values.length) return null;
      if (values.some((v) => within(current, v))) return null;
      let best = values[0];
      for (const v of values) if (Math.abs(current - v) < Math.abs(current - best)) best = v;
      return best;
    }
    case 'min':
      return current >= constraint.value - tolerance ? null : constraint.value;
    case 'max':
      return current <= constraint.value + tolerance ? null : constraint.value;
    case 'range': {
      const lo = Math.min(constraint.min, constraint.max);
      const hi = Math.max(constraint.min, constraint.max);
      if (current < lo - tolerance) return lo;
      if (current > hi + tolerance) return hi;
      return null;
    }
  }
}
