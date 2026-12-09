/**
 * Sufiksi a/b/c u `bibliography-repair-fixer`: golden scenarija iz audita placenog popravka.
 *
 * GOLDEN biljezi vidljivi tekst odlomaka (spojeni `<w:t>`, ne sirovi XML) nakon primjene, kako se
 * fixer ponasao PRIJE popravka. Scenariji i ocekivano ispravno stanje su u
 * `tests/helpers/repair-bibliography-suffix.ts`.
 */
import { describe, expect, it } from 'vitest';
import { bibliographyRepairFixer } from './bibliography-repair-fixer';
import { SUFFIX_SCENARIOS, runSuffixScenario } from '../../tests/helpers/repair-bibliography-suffix';

describe('bibliography-repair-fixer: golden sufiksa a/b/c', () => {
  it('GOLDEN: zateceno ponasanje prije popravka (2026-12-09)', () => {
    expect(SUFFIX_SCENARIOS.map((s) => [s.name, runSuffixScenario(bibliographyRepairFixer, s).texts])).toEqual([
      ['S1 duplikat uklonjen, ostaje jedan zapis', ['Uvod (Antić, 2020).', 'Literatura', 'Antić, A. (2020a). Naslov.']],
      ['S2 dva zapisa, citat u tekstu', ['Kako navodi (Antić, 2021), tako je.', 'Literatura', 'Antić, A. (2021a). Prvi naslov.', 'Antić, A. (2021b). Drugi naslov.']],
      ['S3 godina iz naslova ispred godine izdanja, bez citata', ['Uvod bez citata.', 'Literatura', 'Antić, Ana. Rat 1991a. Zagreb: Školska knjiga, 2021.', 'Antić, Ana. Mir. Zagreb: Školska knjiga, 2021b.']],
      ['S4 tri zapisa, srednji je duplikat, bez citata', ['Uvod bez citata.', 'Literatura', 'Babić, B. (2019a). Alfa.', 'Babić, B. (2019c). Beta.']],
      ['S5 jedan clan grupe ima dva <w:t>, bez citata', ['Uvod bez citata.', 'Literatura', 'Bagić, Dragan (2011a) Prvi naslov. Zagreb: FPZG.', 'Bagić, Dragan (2011) Drugi naslov. Zagreb: FPZG.']],
      ['S6 dva zapisa, citat s drugom godinom istog autora', ['Kako navodi (Antić, 2018), tako je.', 'Literatura', 'Antić, A. (2021a). Prvi naslov.', 'Antić, A. (2021b). Drugi naslov.']],
    ]);
  });
});
