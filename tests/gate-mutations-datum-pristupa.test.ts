// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accessDateCandidates, hasAccessDate } from '../src/citations/access-date';
import { accessDateProblems, candidateProblems } from './helpers/access-date';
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
      .toEqual(['oznaka', 'predložak', 'sama-godina', 'prijestupna', 'nepostojeći-dan', 'nepoznat-mjesec', 'višak-znamenki', 'objava-prije', 'objava-poslije', 'samo-url', 'druga-rečenica', 'fsb-krivi-dan', 'fsb-iz-naslova', 'fsb-nova-rečenica']);
  });

  it('otkriva čitanje datuma iz URL-a i gubitak položaja poveznice', async () => {
    expect(await mutated('.replace(ADDRESS,', '.replace(/NE_POSTOJI/g,'))
      .toEqual(['hr-pristup', 'hr-preuzeto', 'en-url', 'oznaka-u-url', 'fsb', 'geof', 'geof-zarez']);
  });

  it('otkriva izostanak provjere stvarnog broja dana u mjesecu', async () => {
    expect(await mutated('new Date(Date.UTC(year, month, 0)).getUTCDate()', '31'))
      .toEqual(['prijestupna', 'nepostojeći-dan', 'fsb-krivi-dan', 'geof-krivi-dan']);
  });

  it('otkriva prenošenje neoznačenog datuma GEOF-a drugom profilu', async () => {
    expect(await mutated('if (!geof) return false;', 'if (false) return false;'))
      .toEqual(['isti-oblik-bez-profila', 'geof-opći']);
  });

  it('otkriva vraćanje izuzetih DOI zapisa u nazivnik', async () => {
    expect(candidateProblems(accessDateCandidates)).toEqual([]);
    const faults = await withMutants([{ relative, mutate: src => once(src, 'urls.filter(r => !IS_DOI_REF.test(r.text))', 'urls') }],
      mod => candidateProblems(mod.accessDateCandidates));
    expect(faults).toEqual(['samo-doi', 'doi-i-url']);
  });
});
