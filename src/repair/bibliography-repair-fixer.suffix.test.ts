/**
 * Sufiksi a/b/c u `bibliography-repair-fixer` (audit placenog popravka, 2026-12-09).
 *
 * GOLDEN biljezi vidljivi tekst odlomaka (spojeni `<w:t>`, ne sirovi XML) nakon primjene. Prije
 * popravka (commit 81bae0cf) bilo je: S1 "2020a" na jedinom zapisu, S2 "2021a/b" uz citat
 * "(Antic, 2021)" bez slova, S3 "Rat 1991a" (godina iz naslova), S4 "2019a" i "2019c", S5 "2011a"
 * bez "2011b". Ocekivano stanje i druga primjena su u `tests/helpers/repair-bibliography-suffix.ts`.
 */
import { describe, expect, it } from 'vitest';
import { bibliographyRepairFixer } from './bibliography-repair-fixer';
import { SUFFIX_SCENARIOS, bibliographySuffixProblems, runSuffixScenario } from '../../tests/helpers/repair-bibliography-suffix';

describe('bibliography-repair-fixer: sufiksi a/b/c', () => {
  it('GOLDEN: svaki scenarij daje ocekivani tekst, a druga primjena ne mijenja dokument', () => {
    expect(bibliographySuffixProblems(bibliographyRepairFixer)).toEqual([]);
  });

  it('uskraceni sufiks se kaze u changelogu', () => {
    const s1 = SUFFIX_SCENARIOS.find((s) => s.name.startsWith('S1'))!;
    expect(runSuffixScenario(bibliographyRepairFixer, s1).first.afterLabel).toBe(
      'bibliografija usklađena prema potvrđenom planu; oznaka a/b nije dodana uz 2 zapisa (citat u tekstu, jedan zapis iste godine ili složen zapis)',
    );
  });
});
