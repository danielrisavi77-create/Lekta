// @vitest-environment node
/** Mutacije nad `numericCoverage`: brojcani citati ne smiju bodovati pogadanjem ni sakriti stvarnu rupu. */
import { describe, expect, it } from 'vitest';
import { numericCoverage } from '../src/scoring/evaluate/citation-numeric';
import { once, withMutants } from './helpers/source-mutant';

const relative = 'src/scoring/evaluate/citation-numeric.ts';
const zapisi = (...brojevi: number[]) => brojevi.map((n, i) => ({ text: `[${n}] A. Kovač, Primjer, 2010.`, p: 10 + i }));
const tekst = (text: string) => [{ text }];

function problemi(f: typeof numericCoverage): string[] {
  const p: string[] = [];
  const ocjena = (t: string, brojevi: number[], autorGodina = 0) => f(tekst(t), [], zapisi(...brojevi), autorGodina)?.checks.map((c) => `${c.status} ${c.earned}/${c.max}`).join(', ') ?? 'null';
  if (ocjena('Prvo [1], drugo [2].', [1, 2]) !== 'unmeasurable 0/0, pass 10/10, pass 7/7') p.push('uredan rad');
  if (ocjena('Prvo [1], drugo [9].', [1, 2]) !== 'unmeasurable 0/0, fail 8/10, warn 6/7') p.push('broj bez zapisa');
  if (ocjena('Prvo [1], drugo [2].', [1, 5]) !== 'unmeasurable 0/0, unmeasurable 0/0, unmeasurable 0/0') p.push('nepouzdan popis');
  if (ocjena('Prvo [1], drugo [2].', [1, 2], 12) !== 'null') p.push('autor-godina rad');
  if (ocjena('Raspon [1, 45] i kod a[7], zatim [1] i [2].', [1, 2]) !== 'unmeasurable 0/0, pass 10/10, pass 7/7') p.push('stranica ili kod');
  return p;
}
const mutant = (from: string, to: string) => withMutants([{ relative, mutate: (s) => once(s, from, to) }], (m) => problemi(m.numericCoverage));

describe('gate-mutations: brojčane citatnice', () => {
  it('stvarna funkcija je čista', () => expect(problemi(numericCoverage)).toEqual([]));
  it('otkriva gubitak stvarne rupe', async () => {
    expect(await mutant('c.siguran && c.broj > refs.length', 'false')).toEqual(['broj bez zapisa']);
  });
  it('otkriva bodovanje nesigurnog broja', async () => {
    expect(await mutant('c.siguran && c.broj > refs.length', 'c.broj > refs.length')).toEqual(['stranica ili kod']);
  });
  it('otkriva preuzimanje autor-godina rada', async () => {
    expect(await mutant('|| citati.length <= authorYearCount', '')).toEqual(['autor-godina rad']);
  });
  it('otkriva bodovanje nepouzdanog popisa', async () => {
    expect(await mutant('brojevi, uTekstu } = referenceNumbers(refs, paragraphs)', 'brojevi, uTekstu } = { brojevi: refs.map((_r, i) => i + 1), uTekstu: referenceNumbers(refs, paragraphs).uTekstu }')).toEqual(['nepouzdan popis']);
  });
});
