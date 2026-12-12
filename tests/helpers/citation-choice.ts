import type { applyCitationChoice } from '../../src/analysis/citation-choice';
import { makeCheck } from '../../src/scoring/checks';

/** Ugovor nad izvršenom odlukom prije zbrajanja. Svi primjeri imaju mjerljiv ulaz. */
export function citationChoiceProblems(apply: typeof applyCitationChoice) {
  const cases = [
    ['nedostaje tvrdnja', 'fmtu-zavrsni', 'Prepoznate citatnice', false, false, false],
    ['preporuka', 'efzg-zavrsni', 'Literatura → citirano', false, false, false],
    ['potvrđeno', 'efzg-zavrsni', 'Literatura → citirano', true, false, true],
    ['neovisan zahtjev', 'agr-diplomski', 'Datumi pristupa mrežnim izvorima', false, true, true],
    ['pretpostavljeni datum', 'efzg-zavrsni', 'Datumi pristupa mrežnim izvorima', false, false, false],
    ['pravni stil', 'pravri-zavrsni', 'Slijed Ibid.', false, false, false],
    ['zasebno pravilo', 'efzg-zavrsni', 'Minimalan broj izvora profila', false, false, true],
    ['verificirani stil', 'fpzg-politologija-diplomski', 'Prepoznate citatnice', false, false, true],
  ] as const;
  const problems: string[] = [];
  for (const [label, id, title, explicit, independent, scored] of cases) {
    const c = makeCheck('citations', title, 'warn', 1, 3, 'Primjer', { severity: 'warning', title, detail: 'Provjera' });
    apply([c], { accessDateFromProfile: independent, citationChoiceProfileId: id }, { citationStyleExplicit: explicit });
    if (c.scored !== scored || c.earned !== (scored ? 1 : 0) || c.max !== (scored ? 3 : 0)
      || c.status !== (scored ? 'warn' : 'informational') || c.issue?.severity !== (scored ? 'warning' : 'info')) {
      problems.push(label);
    }
  }
  return problems;
}
