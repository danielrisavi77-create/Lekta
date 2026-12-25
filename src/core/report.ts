// Izvjestaj jezgre: sva podrucja, redom kojim ih sucelje prikazuje. Cist; cita jednu snimku dokumenta.
// Od navoda i literature (`references`) ovdje je samo zakljucak; ostalo ovisi o Lektinim citatnim vratima (L1, zaseban korak).
import { checkAnnouncements } from './announcements.ts';
import { checkConclusion } from './conclusion.ts';
import { checkConsistency } from './consistency.ts';
import { checkContents } from './contents.ts';
import { checkElements } from './elements.ts';
import { checkHeadings } from './headings.ts';
import { checkScope } from './scope.ts';
import { checkSections } from './sections.ts';
import type { CoreDoc, CoreReport, CoreRules } from './types.ts';

export function runCore(doc: CoreDoc, rules: CoreRules): CoreReport {
  const findings = [
    ...checkHeadings(doc, rules.maxHeadingLevel),
    ...checkSections(doc, rules.requiredSections),
    ...checkScope(doc, rules.wordMin, rules.wordMax),
    ...checkContents(doc),
    ...checkElements(doc, { unreferenced: rules.unreferencedElements, numbering: rules.elementNumbering }),
    ...checkConsistency(doc),
    ...(rules.announcements === false ? [] : checkAnnouncements(doc)),
    ...(rules.conclusionSources === false ? [] : checkConclusion(doc)),
  ];
  return { findings, deviations: findings.filter((f) => f.status === 'deviation').length };
}
