/** Broj uz imenicu u tekstu nalaza. Bez DOM-a i ovisnosti o sucelju (Deno Edge). */
// Eksplicitne .ts ekstenzije: modul ulazi u Deno graf preko src/scoring/evaluate.
import { pluralHr } from '../ui/results/plural-hr.ts';

/** `[jedan, dva do cetiri, pet i vise]`, vidi `pluralHr`. */
type Oblici = readonly [string, string, string];

export { pluralHr as oblik };

/** Broj i pripadni oblik ("1 izvor", "2 izvora", "21 izvor"). */
export function broj(n: number, oblici: Oblici): string {
  return `${n} ${pluralHr(n, oblici)}`;
}
