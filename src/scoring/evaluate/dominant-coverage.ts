/**
 * Prag pokrivenosti dominantne vrijednosti (font, velicina, prored tijela i fusnota).
 *
 * Zatecen kvar (izmjeren 2026-11-29): `modeWeighted` racuna udio dominante samo nad tekstom kojemu
 * je vrijednost ZAPISANA. Jedan oblikovan run medju neoblikovanim tekstom bio je "100 posto
 * izmjerenog", pa je dominantni font dobivao 8/8 iako o vecini rada nije procitano nista. Isto je
 * vrijedilo za velicinu i prored, i za uskladjenu dominantu koja pokriva tek manjinu teksta.
 *
 * Dva praga, oba 50 posto, oba izvedena iz znacenja rijeci "dominantan", ne iz korpusa:
 * - POKRIVENOST (izmjereno / sav tekst koji se mjeri): ispod polovice izmjereni dio ne
 *   predstavlja rad, pa vrijednost nije izmjerena ni u jednom smjeru.
 * - UDIO (dominanta / izmjereno): uskladjena vrijednost koja ne pokriva VISE od polovice
 *   izmjerenog teksta nije dokaz uskladjenosti, jer vecina teksta nosi nesto drugo. Kriva
 *   dominanta i dalje pada: ako je najcesca vrijednost kriva, vecina izmjerenog teksta nije
 *   uskladjena, sto je izmjereni prekrsaj.
 *
 * Bez importa: dijeli se s Deno Edge okruzenjem kao i measurements.ts.
 */

/** Najmanji udio teksta kojemu je vrijednost zapisana da bi dominanta predstavljala rad. */
const MIN_DOMINANT_COVERAGE = 0.5;
/** Udio izmjerenog teksta koji uskladjena dominanta mora PREMASITI da bi bila dokaz prolaza. */
const MIN_DOMINANT_SHARE = 0.5;

/** Rezultat modeWeighted, prosiren pokrivenoscu. */
export interface CoverageMode {
  value: unknown;
  share: number;
  /** Sam udio od 50 % ne razlikuje dvije jednake težine od raspodjele 50/25/25. */
  tied?: boolean;
  total?: number;
  /** izmjereno / mjerljivo; nedostaje kod starijih proizvodaca mjerenja (vidi dominantGap). */
  coverage?: number;
}

/** Dodaj pokrivenost: `total` je tezina teksta sa zapisanom vrijednoscu, `eligible` tezina svega mjerljivog teksta. */
export function withCoverage<T extends { total?: number }>(mode: T, eligible: number): T & { coverage: number } {
  const total = Number(mode.total) || 0;
  return { ...mode, coverage: eligible > 0 ? Math.min(1, total / eligible) : 0 };
}

export type DominantGap = 'low-coverage' | 'no-majority';

/**
 * Zasto dominanta NIJE dokaz (null kad jest). Nedostajuca `coverage` znaci proizvodaca koji je ne
 * racuna (npr. Deno smoke mjerenja); tretira se kao puna, jer je tada jedini izvor istine postojeci
 * `share`, a ponasanje ostaje kao prije praga.
 */
export function dominantGap(mode: CoverageMode, compliant: boolean): DominantGap | null {
  const coverage = typeof mode.coverage === 'number' ? mode.coverage : 1;
  if (coverage < MIN_DOMINANT_COVERAGE) return 'low-coverage';
  // Pri izjednačenju se ni prolaz ni pad ne mogu temeljiti na redoslijedu zapisa.
  if (mode.tied === true) return 'no-majority';
  if (compliant && !(mode.share > MIN_DOMINANT_SHARE)) return 'no-majority';
  return null;
}

const pct = (x: number): number => Math.round(x * 100);

/** Obrazlozenje nemjerljive provjere; `label` je dimenzija ("font"), `shown` dominanta za prikaz. */
export function dominantGapDetail(gap: DominantGap, label: string, mode: CoverageMode, shown: string): string {
  if (gap === 'low-coverage') {
    return `Vrijednost (${label}) zapisana je za samo ${pct(mode.coverage ?? 0)}% teksta koji se mjeri (potrebno najmanje ${pct(MIN_DOMINANT_COVERAGE)}%), pa izmjereni dio ne predstavlja rad.`;
  }
  if (mode.tied === true) return `Dvije vrijednosti (${label}) pokrivaju po 50% izmjerenog teksta pa nijedna ne prevladava.`;
  return `Najzastupljenija vrijednost (${label}: ${shown}) pokriva samo ${pct(mode.share)}% izmjerenog teksta, a za potvrdu mora pokriti više od ${pct(MIN_DOMINANT_SHARE)}%.`;
}
