// @vitest-environment node
/** MUTACIJA (B7): obvezni dio opet zavrsava na krivom mjestu uz tekstualni okvir. Mutant mora dati TOCAN popis. */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { anchorProblems, BOX_CASES, LEGACY_CASES, legacyProblems } from './helpers/required-section-box';

const APPLY = 'src/repair/apply-fixers.ts';
const FIXER = 'src/repair/required-section-fixer.ts';
const legacy = (mutate?: (src: string) => string) =>
  withMutants([{ relative: APPLY }, { relative: 'src/repair/fixers.ts' }, { relative: FIXER, mutate }], async (m) => {
    const out: string[] = [];
    for (const scenario of LEGACY_CASES) out.push(...await legacyProblems(m.applyFixers, scenario));
    return out;
  });
const analysis = (mutate?: (src: string) => string, seen?: string) =>
  withMutants([{ relative: 'src/analysis/required-sections-structure.ts', mutate }], (m) => anchorProblems(m.analyzeRequiredSectionsStructure, seen));
const inserted = (name: string) => [`${name}: umetnuto na staro mjesto`, `${name}: razlog nije javljen`];

describe('mutacija: sidro obveznog dijela u popravku', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await legacy()).toEqual([]);
    expect(await analysis()).toEqual([]);
  }, 60_000);

  it('otisak bez provjere jedinstvenosti prihvaca istovjetnog blizanca', async () => {
    expect(await legacy((s) => once(s, 'candidate.fingerprint === range.fingerprint).length === 1', 'candidate.fingerprint === range.fingerprint).length >= 1')))
      .toEqual(inserted('sidro na odlomku s istovjetnim blizancem'));
  }, 60_000);

  it('otisak praznog odlomka opet potvrdjuje krivi indeks', async () => {
    expect(await legacy((s) => once(once(s, "ownText !== '' && ", ''), 'candidate.fingerprint === range.fingerprint).length === 1', 'true).length > 0')))
      .toEqual([...inserted('sidro na praznom odlomku s blizancem'), ...inserted('sidro na odlomku s istovjetnim blizancem')]);
  }, 60_000);

  it('analiza koja opet broji i udvojene odlomke gubi uvod iza okvira', async () => {
    expect(await analysis((s) => once(s, 'byIndex.set(i + 1, {', 'byIndex.set(paragraph.rawIndex, {'))).toEqual([
      'okvir ispred zahvale: sidro "undefined"',
      'okvir u tablici i content controlu: sidro "undefined"',
    ]);
  });

  it('bez usporedbe s tekstom analize sidro potvrdjuje samo sebe', async () => {
    expect(await analysis((s) => once(s, ' || anchorText !== normalizeAnchorText(paragraph.text)', ''), 'Uvod'))
      .toEqual(BOX_CASES.map((c) => `${c.name}: sidro "naslovnica izmisljenog rada"`));
  });

  it('bez zabrane zamjenskog mjesta uvod u content controlu dobiva proizvoljno sidro', async () => {
    expect(await analysis((s) => once(once(once(s, 'if (named.length) return named.map(', 'const hit = named.map('), 'find((anchor) => anchor);', 'find((anchor) => anchor); if (hit) return hit;'), 'const last = atEnd ? ', 'const last = true ? '))).toEqual([
      'uvod u content controlu iza okvira: sidro "literatura"',
      'uvod samo u okviru: sidro "literatura"',
    ]);
  });
});
