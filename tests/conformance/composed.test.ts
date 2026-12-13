/**
 * Slozena (ziva) conformance matrica: uskladjen + neuskladjen sintetski docx nad profilom kakav
 * student STVARNO dobije, a ne nad sirovim profilom iz registra.
 *
 * Razlika nije kozmeticka: slaganje (src/profiles/compose-profile.ts) prolazi kroz olaksani
 * baseline, overlay katedre, mentorov override i scored/advisory demotiju. Sirova matrica dokazuje da engine
 * DETEKTIRA odstupanje, ali ne i da ce ga ocjena mjeriti.
 *
 * Dodatni uzorak: po jedan profil za svaki razlicit obrazac demotije + sve kombinacije
 * katedre i vrste rada + mentorov override. Puna matrica profil/vrsta rada bez dodatnih
 * postavki vrti se u run-shard.ts. Struktura slaganja (koje
 * dimenzije ostaju bodovane) pokrivena je BEZ analiza u tests/composed-profile.test.ts.
 */
import { describe, it } from 'vitest';
import { composedConformanceCases, expectComposedConformance } from '../helpers/conformance';

const cases = composedConformanceCases();

describe(`slozena conformance matrica (${cases.length} slucajeva)`, () => {
  for (const c of cases) {
    it(c.id, () => expectComposedConformance(c), 30000);
  }
});
