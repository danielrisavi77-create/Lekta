/**
 * Ugovor vidljivog teksta tipografskog cistaca nad tablicom scenarija (tests/helpers/typography-contract.ts):
 * zasticeni oblici ostaju, znakove mijenja samo izricit odabir, drugi prolaz nakon ponovne analize
 * je no-op i za zadani odabir i za odabir svega.
 */
import { describe, expect, it } from 'vitest';
import { analyzeTypographyStructure } from '../src/analysis/typography-structure';
import { croatianTypographyFixer } from '../src/repair/croatian-typography-fixer';
import { croatianTypographyRepairableItem } from '../src/ui/repair-items';
import { TYPOGRAPHY_SCENARIOS, typographyContractProblems, type TypographyContractDeps } from './helpers/typography-contract';

const deps: TypographyContractDeps = { analyzeTypographyStructure, croatianTypographyFixer, croatianTypographyRepairableItem };

describe('ugovor vidljivog teksta: hrvatski tipografski cistac', () => {
  it('cisti baseline nad cijelom tablicom', () => {
    expect(typographyContractProblems(deps)).toEqual([]);
  });

  it('negativna kontrola: ocekivanje koje bi dopustilo razbijen decimalni zarez obara ugovor', () => {
    const decimal = TYPOGRAPHY_SCENARIOS.find((scenario) => scenario.name === 'decimalni zarez')!;
    expect(typographyContractProblems(deps, [{ ...decimal, sve: ['Vrijednost je porasla za 1, 5 posto.'] }])).toEqual([
      'decimalni zarez (sve): ocekivano ["Vrijednost je porasla za 1, 5 posto."], dobiveno ["Vrijednost je porasla za 1,5 posto."]',
    ]);
  });
});
