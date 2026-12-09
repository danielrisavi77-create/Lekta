/**
 * Tablica parova (prije, poslije) za provjeru vidljivog teksta u real-corpus harnessu. Helper
 * prima samu provjeru izvana, pa mutacija u `tests/gate-mutations-repair-tipografija.test.ts`
 * vrti istu tablicu s mutiranom kopijom `visible-text-contract.ts`.
 */
import { docXml, para } from './typography-contract';
import type { VisibleTextContractInput } from './visible-text-contract';

export type VisibleTextCheck = (input: VisibleTextContractInput) => string[];

interface Scenario {
  name: string;
  before: string;
  after: string;
  categories: string[];
  changed?: string[];
  /** Treba li provjera prijaviti krsenje. */
  violation: boolean;
}

const TYPO = 'croatian-typography-fixer';

export const VISIBLE_TEXT_SCENARIOS: Scenario[] = [
  { name: 'decimalni zarez razbijen', before: 'Porasla je za 1,5 posto.', after: 'Porasla je za 1, 5 posto.', categories: ['missing-space-after-punctuation'], violation: true },
  { name: 'Vancouver razbijen', before: 'Lijec Vjesn. 2019;24(2):100-5.', after: 'Lijec Vjesn. 2019; 24(2):100-5.', categories: ['missing-space-after-punctuation'], violation: true },
  { name: 'kratica razbijena', before: 'Tvrtka Primjer d.o.o. posluje.', after: 'Tvrtka Primjer d. o. o. posluje.', categories: ['missing-space-after-punctuation'], violation: true },
  { name: 'domena razbijena', before: 'Stranica Cancer-Pain.org nudi podatke.', after: 'Stranica Cancer-Pain. org nudi podatke.', categories: ['missing-space-after-punctuation'], violation: true },
  { name: 'nastavak slijepljen', before: 'Spremi u .doc ili .pdf formatu.', after: 'Spremi u.doc ili.pdf formatu.', categories: ['punctuation-spacing'], violation: true },
  { name: 'trotocka bez odabira kategorije', before: 'Nastavlja se dalje...', after: 'Nastavlja se dalje…', categories: ['multiple-spaces'], violation: true },
  { name: 'dodan razmak iza zareza', before: 'Ovo je tekst,bez razmaka.', after: 'Ovo je tekst, bez razmaka.', categories: ['missing-space-after-punctuation'], violation: false },
  { name: 'dodan razmak iza tocke', before: 'Kraj rečenice.Sljedeća rečenica.', after: 'Kraj rečenice. Sljedeća rečenica.', categories: ['missing-space-after-punctuation'], violation: false },
  { name: 'decimalna tocka u zarez uz odabir', before: 'Porasla je za 1.5 posto.', after: 'Porasla je za 1,5 posto.', categories: ['decimal-comma'], violation: false },
  { name: 'trotocka uz odabir', before: 'Nastavlja se dalje...', after: 'Nastavlja se dalje…', categories: ['ellipsis'], violation: false },
  { name: 'velika slova naslova uz tipografiju', before: 'Uvod u rad', after: 'UVOD U RAD', categories: ['multiple-spaces'], changed: [TYPO, 'heading-case-fixer'], violation: false },
  { name: 'bez tipografije i bibliografije', before: 'Uvod u rad', after: 'Nesto drugo', categories: [], changed: ['font-fixer'], violation: false },
];

/** Problemi provjere nad tablicom: propusteno krsenje ili lazno prijavljeno. */
export function visibleTextScenarioProblems(check: VisibleTextCheck): string[] {
  const problems: string[] = [];
  for (const scenario of VISIBLE_TEXT_SCENARIOS) {
    const found = check({
      beforeXml: docXml([para(scenario.before)]),
      afterXml: docXml([para(scenario.after)]),
      changedFixerIds: scenario.changed ?? [TYPO],
      typographyCategories: scenario.categories,
    });
    if (scenario.violation && found.length === 0) problems.push(`${scenario.name}: krsenje nije prijavljeno`);
    if (!scenario.violation && found.length > 0) problems.push(`${scenario.name}: lazno krsenje ${JSON.stringify(found)}`);
  }
  return problems;
}
