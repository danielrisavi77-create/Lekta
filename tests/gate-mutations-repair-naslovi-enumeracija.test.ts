// @vitest-environment node
/**
 * MUTACIJA (B7): enumeracija odlomaka u popravku opet se razilazi s analizom. Kopija izvora zivi u
 * privremenom direktoriju; mutant mora dati TOCAN popis problema nad stvarnim putem analiza,
 * zahtjev, `applyFixers`.
 */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { ENUMERATION_CASES, headingEnumerationProblems } from './helpers/heading-enumeration';

const APPLY = 'src/repair/apply-fixers.ts';
const ENUMERATION = 'src/repair/paragraph-enumeration.ts';

type Mutations = Partial<Record<string, (src: string) => string>>;
const problems = (mutations: Mutations) =>
  withMutants([APPLY, ENUMERATION].map((relative) => ({ relative, mutate: mutations[relative] })), async (m) => {
    const out: string[] = [];
    for (const scenario of ENUMERATION_CASES) out.push(...await headingEnumerationProblems(m.applyFixers, scenario));
    return out;
  });
/** Tri posljedice izostalog popravka, istim redom kao u pomocniku. */
const missed = (...names: string[]) => names.flatMap((name) => [
  `${name}: naslovi nisu popravljeni (stale-anchor)`,
  `${name}: stil naslova nose []`,
  `${name}: ponovna analiza opet nudi iste naslove`,
]);

const COMBINED = 'naslovnica u tablici, okvir, content control i prazni odlomci';

describe('mutacija: zajednicka enumeracija odlomaka', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await problems({})).toEqual([]);
  }, 60_000);

  it('brojanje udvojenog okvira (`mc:Fallback`) opet gasi sve naslove', async () => {
    expect(await problems({ [ENUMERATION]: (s) => once(s, "return b.parent?.hasChoice === true;", 'return false;') }))
      .toEqual(missed('okvir s VML zamjenom', COMBINED, 'okvir izmedju dva naslova'));
  }, 60_000);

  it('potiskivanje jedine VML zamjene (bez mc:Choice) gasi naslove iza nje', async () => {
    expect(await problems({ [ENUMERATION]: (s) => once(s, "return b.parent?.hasChoice === true;", 'return true;') }))
      .toEqual(missed('VML zamjena bez mc:Choice'));
  }, 60_000);

  it('tekst odlomka bez dijela iza okvira obara naslov koji sidri okvir', async () => {
    expect(await problems({ [ENUMERATION]: (s) => once(s, '      all[index].own.push(documentXml.slice(consumed, after));\n', '') }))
      .toEqual(missed(...ENUMERATION_CASES.map((c) => c.name)));
  }, 60_000);

  it('bez prevodjenja indeksa provjera sidra prolazi, a stil zavrsi na krivom odlomku', async () => {
    const out = await problems({ [APPLY]: (s) => once(s, 'paragraphIndex: paragraphs[target.paragraphIndex - 1].rawIndex }', 'paragraphIndex: target.paragraphIndex }') });
    expect(out.filter((p) => p.includes('stil naslova nose')).map((p) => p.split(':')[0]))
      .toEqual(['okvir s VML zamjenom', COMBINED, 'okvir izmedju dva naslova']);
  }, 60_000);
});
