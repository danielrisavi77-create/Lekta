// @vitest-environment node
/** MUTACIJA (B7): fixer koji opet broji i udvojeni zapis okvira mora pasti, svaki sa svojim popisom. */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { boxFixerProblems, FIXER_CASES, relinkProblems } from './helpers/box-fixers';

const ENUMERATION = 'src/repair/paragraph-enumeration.ts';
const BOXES = ['okvir s jednim odlomkom', 'okvir s dva odlomka', 'okvir u content controlu'];
const problems = (name: string, mutations: Record<string, (src: string) => string>) =>
  withMutants(['src/repair/apply-fixers.ts', 'src/repair/fixers.ts', `src/repair/${name}.ts`, ENUMERATION].map((relative) => ({ relative, mutate: mutations[relative] })),
    (m) => boxFixerProblems(m.applyFixers, FIXER_CASES.find((c) => c.name === name)!));
const CAPTION = 'element-caption-fixer';
const rawCount = (s: string) => once(s, 'return b.parent?.hasChoice === true;', 'return false;');

describe('mutacija: brojanje odlomaka u fixerima', () => {
  it.each(FIXER_CASES)('$name: nemutirana kopija je cista', async ({ name }) => {
    expect(await problems(name, {})).toEqual([]);
  }, 60_000);

  it.each([
    ['bibliography-repair-fixer', 'stale-anchor', 'stale-anchor'],
    ['citation-bibliography-sync-fixer', 'invalid-params', 'unsupported-structure'],
    ['legal-footnote-repair-fixer', 'invalid-params', 'invalid-params'],
  ])('%s: brojanje udvojenog okvira gasi popravak', async (name, reason, inControl) => {
    expect(await problems(name, { [ENUMERATION]: rawCount })).toEqual(BOXES.map((prefix, i) => `${name}, ${prefix}: nije primijenjeno (${i === 2 ? inControl : reason})`));
  }, 60_000);

  // Natpisi se vezu na dijete tijela, pa se i dalje primjenjuju; izostaju samo upute, i to uz razlog.
  it('element-caption-fixer: brojanje udvojenog okvira ne upisuje polje na krivo mjesto', async () => {
    expect(await problems(CAPTION, { [ENUMERATION]: rawCount })).toEqual(BOXES.map((prefix) => `${CAPTION}, ${prefix}: popravak nije isti kao bez okvira`));
  }, 60_000);

  it('uputa bez provjere raspona zavrsi usred rijeci drugog odlomka', async () => {
    const out = await problems(CAPTION, {
      [ENUMERATION]: rawCount,
      [`src/repair/${CAPTION}.ts`]: (s) => once(s, 'if (![...text.matchAll(', 'if (false && ![...text.matchAll('),
    });
    expect(out).toContain(`${CAPTION}, okvir s jednim odlomkom: popravak nije isti kao bez okvira`);
    expect(out).toContain(`${CAPTION}, okvir s jednim odlomkom: polje nije na broju`);
  }, 60_000);

  it('uputa koja je vec polje ne umata se ponovno', async () => {
    expect(await relinkProblems((await import('../src/repair/apply-fixers')).applyFixers)).toEqual([]);
    expect(await withMutants(['src/repair/apply-fixers.ts', 'src/repair/fixers.ts', `src/repair/${CAPTION}.ts`].map((relative) => ({
      relative, ...(relative.includes(CAPTION) ? { mutate: (s: string) => once(s, 'if (insideLink(paragraph, run.index)) return paragraph;', '') } : {}),
    })), (m) => relinkProblems(m.applyFixers))).toEqual(['uputa je umotana dvaput']);
  }, 60_000);
});
