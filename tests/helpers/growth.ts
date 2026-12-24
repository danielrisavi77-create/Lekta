/**
 * Raste li trajanje linearno. Apsolutna granica u sekundama ovisi o stroju (CI je 2026-12-24 pao s 5063 ms
 * uz granicu 5000), a omjer ne: cetiri puta veci ulaz linearnom kodu traje oko 4 puta dulje, kvadratnom 16.
 */
const FACTOR = 4;
const MAX_RATIO = 10;
/** Ispod ovoga omjer mjeri sum rasporedivaca, a ne kod. */
const NOISE_MS = 250;

/** Vraca `null` kad je rast linearan, inace opis. `run` prima velicinu i vraca trajanje mjerenog dijela u ms. */
export function superlinear(run: (size: number) => number, size: number): string | null {
  run(size);
  const best = (n: number) => Math.min(run(n), run(n));
  const small = best(size);
  const large = best(size * FACTOR);
  if (large <= Math.max(NOISE_MS, small * MAX_RATIO)) return null;
  return `${size}: ${Math.round(small)} ms, ${size * FACTOR}: ${Math.round(large)} ms`;
}
