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

/** Na jednostranim granicama napomena smije ovisiti samo o zadanom kraju raspona. */
export function pageRangeProblems(run: typeof evaluateScopePages): string[] {
  const problems: string[] = [];
  for (const [label, profile, pages] of [
    ['minimum', { pageMin: 50 }, 49],
    ['maksimum', { pageMax: 30 }, 31],
  ] as const) {
    const [check] = run({ counts: { storedPages: pages } } as StructureEvalMeasurements, profile);
    if (check?.id !== 'scope.pages' || check.issue?.severity !== 'info') problems.push(label);
    if (check?.scored || check?.max !== 0 || check?.earned !== 0) problems.push(label + ' nosi bodove');
  }
  return problems;
}
