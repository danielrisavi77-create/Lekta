// @vitest-environment node
/** MUTACIJA (B7): fixer koji opet broji i udvojeni zapis okvira mora pasti, svaki sa svojim popisom. */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { boxFixerProblems, FIXER_CASES } from './helpers/box-fixers';

const ENUMERATION = 'src/repair/paragraph-enumeration.ts';
const BOXES = ['okvir s jednim odlomkom', 'okvir s dva odlomka', 'okvir u content controlu'];
const problems = (name: string, mutations: Record<string, (src: string) => string>) =>
  withMutants(['src/repair/apply-fixers.ts', 'src/repair/fixers.ts', `src/repair/${name}.ts`, ENUMERATION].map((relative) => ({ relative, mutate: mutations[relative] })),
    (m) => boxFixerProblems(m.applyFixers, FIXER_CASES.find((c) => c.name === name)!));
const rawCount = (s: string) => once(s, 'return b.parent?.hasChoice === true;', 'return false;');

describe('mutacija: brojanje odlomaka u fixerima', () => {
  it.each(FIXER_CASES)('$name: nemutirana kopija je cista', async ({ name }) => {
    expect(await problems(name, {})).toEqual([]);
  }, 60_000);

  it.each([
    ['bibliography-repair-fixer', 'stale-anchor'],
  ])('%s: brojanje udvojenog okvira gasi popravak', async (name, reason) => {
    expect(await problems(name, { [ENUMERATION]: rawCount })).toEqual(BOXES.map((prefix) => `${name}, ${prefix}: nije primijenjeno (${reason})`));
  }, 60_000);
});
