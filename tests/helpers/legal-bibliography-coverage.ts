import type { unmeasuredLegalBibliography } from '../../src/analysis/legal-bibliography-coverage';
import { LEGAL_FOOTNOTES, LEGAL_REFERENCES } from '../corpus/builder/legal-baseline';

type Coverage = typeof unmeasuredLegalBibliography;

export function legalBibliographyProblems(coverage: Coverage): string[] {
  const examples: [string, string, boolean][] = [
    ['knjiga', '1. ' + LEGAL_REFERENCES[1], true],
    ['članak', LEGAL_REFERENCES[0], true],
    ['propis', LEGAL_FOOTNOTES[1], true],
    ['presuda', LEGAL_FOOTNOTES[4], true],
    ['poveznica', 'Izvješće dostupno na: https://example.org/izvjesce', true],
    ['nepoznato', 'Anonimni izvor bez godine i izdavača', false],
    ['redni broj nije oznaka propisa', '[7] Zakon o radu, Narodne novine', false],
    ['samo naziv suda', 'Vrhovni sud Republike Hrvatske, odluka bez oznake', false],
    ['uputnica', 'Ibid., str. 17. i str. 42.', false],
    ['bez poveznice', 'Izvješće dostupno na: mrežnim stranicama', false],
  ];

  const problems: string[] = [];
  for (const [name, text, identifiable] of examples) {
    const gap = coverage([{ text: LEGAL_REFERENCES[0], p: 8 }, { text, p: 12 }]);
    if (identifiable ? gap !== null
      : gap?.id !== 'reference.completeness' || gap.status !== 'unmeasurable'
        || gap.max !== 0 || gap.earned !== 0 || gap.scored !== false
        || !gap.detail.includes('odlomak 12')) {
      problems.push(name);
    }
  }
  return problems;
}
