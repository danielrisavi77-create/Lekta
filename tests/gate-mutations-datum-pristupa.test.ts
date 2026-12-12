// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hasAccessDate } from '../src/citations/access-date';
import { accessDateProblems } from './helpers/access-date';
import { once, withMutants } from './helpers/source-mutant';

const relative = 'src/citations/access-date.ts';

function mutated(from: string, to: string) {
  return withMutants([{ relative, mutate: src => once(src, from, to) }],
    mod => accessDateProblems(mod.hasAccessDate));
}

describe('DAN-1617: prepoznavanje datuma pristupa', () => {
  it('prepoznaje različite oblike datuma, izdvaja nevaljane i nevezane datume', () => {
    expect(accessDateProblems(hasAccessDate)).toEqual([]);
  });

  it('otkriva povratak na provjeru same oznake', async () => {
    expect(await mutated('if (startsWithDate(candidate)) return true;', 'return true;'))
      .toEqual(['oznaka', 'predložak', 'sama-godina', 'prijestupna', 'nepostojeći-dan', 'nepoznat-mjesec', 'višak-znamenki', 'objava-prije', 'objava-poslije', 'samo-url', 'druga-rečenica']);
  });

  it('otkriva čitanje datuma iz URL-a i gubitak položaja poveznice', async () => {
    expect(await mutated('.replace(ADDRESS,', '.replace(/NE_POSTOJI/g,'))
      .toEqual(['hr-pristup', 'hr-preuzeto', 'en-url', 'oznaka-u-url']);
  });

  it('otkriva izostanak provjere stvarnog broja dana u mjesecu', async () => {
    expect(await mutated('new Date(Date.UTC(year, month, 0)).getUTCDate()', '31'))
      .toEqual(['prijestupna', 'nepostojeći-dan']);
  });
});
