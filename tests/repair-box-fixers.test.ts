// @vitest-environment node
/**
 * B7: popravci koji odlomak nalaze po indeksu analize brojali su i udvojeni zapis tekstualnog okvira
 * (`mc:Fallback`), pa je okvir ispred cilja gasio cijeli popravak ili ga slao na krivi odlomak.
 */
import { describe, expect, it } from 'vitest';
import { applyFixers } from '../src/repair/apply-fixers';
import { boxFixerProblems, FIXER_CASES } from './helpers/box-fixers';

describe('B7: popravak uz tekstualni okvir jednak je popravku bez njega', () => {
  it.each(FIXER_CASES)('$name', async (scenario) => {
    expect(await boxFixerProblems(applyFixers, scenario)).toEqual([]);
  }, 60_000);
});
