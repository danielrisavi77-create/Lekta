import type { evaluateScopePages } from '../../src/scoring/evaluate/structure';
import type { StructureEvalMeasurements } from '../../src/scoring/evaluate/measurements';

/** Isti broj u Wordu nije dokaz opsega u karticama i ne smije mijenjati rezultat. */
export function textCardUnitProblems(run: typeof evaluateScopePages): string[] {
  const problems: string[] = [];
  const profile = { definitionId: 'adu-produkcija-diplomski', pageMin: 40, pageMax: 50 };
  const at = (storedPages: number) => run({ counts: { storedPages } } as StructureEvalMeasurements, profile);
  const [within] = at(45);
  const [outside] = at(200);
  if (within?.id !== 'scope.cards') problems.push('pogrešna jedinica');
  if (within?.max !== 0 || within?.earned !== 0 || within?.scored !== false) problems.push('neutemeljeni bodovi');
  if (within?.detail !== outside?.detail || outside?.issue) problems.push('ovisi o stranicama');
  return problems;
}
