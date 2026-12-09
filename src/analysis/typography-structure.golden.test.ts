/**
 * GOLDEN: sto tipografska analiza predlaze i sto zadani i potpuni odabir ucine s vidljivim tekstom,
 * scenarij po scenarij (`src/analysis/__golden__/typography-scenarios.json`). Promjena pravila mora
 * promijeniti zapis u istom commitu, pa je razlika vidljiva u pregledu. Regeneracija je opisana u
 * `tests/helpers/typography-golden.ts`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TYPOGRAPHY_GOLDEN_PATH, typographyGolden } from '../../tests/helpers/typography-golden';

describe('golden: tipografski prijedlozi i vidljivi tekst', () => {
  it('odgovara zapisanom zapisu', () => {
    const zapis = JSON.parse(readFileSync(TYPOGRAPHY_GOLDEN_PATH, 'utf8').replace(/\r\n/g, '\n'));
    expect(typographyGolden()).toEqual(zapis);
  });
});
