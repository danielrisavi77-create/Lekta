/**
 * Scenariji za tri popravka "ocjena ne boduje neizmjereno" (2026-11-29). Vraca popis problema
 * (prazan = cisto) nad IZVRSENIM ponasanjem cistih funkcija; mutacije u
 * tests/gate-mutations-scoring.test.ts mijenjaju izvor tih funkcija i traze tocan popis.
 */
import type { Check } from '../../src/scoring/checks';
import type { CoverageMode, DominantGap } from '../../src/scoring/evaluate/dominant-coverage';
import type { FootnoteDominants, FootnoteRuleFields } from '../../src/scoring/evaluate/footnote-format';

export interface ScoringGuards {
  evaluateFootnoteFormat: (d: FootnoteDominants, footnoteCount: number, profile: FootnoteRuleFields) => Check | null;
  unmeasuredCitedToReferences: (n: number) => Check | null;
  unmeasuredReferencesToCited: (n: number) => Check | null;
  unmeasuredReferenceCompleteness: (n: number) => Check | null;
  accessDateNotScored: (required: boolean, n: number) => Check | null;
  dominantGap: (mode: CoverageMode, compliant: boolean) => DominantGap | null;
}

const EMPTY: CoverageMode = { value: null, share: 0, total: 0, coverage: 0 };
const full = (value: unknown): CoverageMode => ({ value, share: 1, total: 100, coverage: 1 });

export function scoringUnmeasuredProblems(g: ScoringGuards): string[] {
  const p: string[] = [];
  // Kvar 1: nepravni profil s verificiranim pravilom za fusnote.
  const nonLegal: FootnoteRuleFields = { footnoteFont: ['Times New Roman'], footnoteSize: 10 };
  const none = g.evaluateFootnoteFormat({ font: EMPTY, size: EMPTY, spacing: EMPTY, align: EMPTY }, 0, nonLegal);
  if (none?.status !== 'unmeasurable') p.push('F1: rad bez fusnota nije nemjerljiv');
  const bad = g.evaluateFootnoteFormat({ font: full('Comic Sans MS'), size: full('14'), spacing: full('2'), align: full('left') }, 3, nonLegal);
  if (bad?.status !== 'warn' || !(bad.max > 0)) p.push('F2: krive fusnote nepravnog profila ne obaraju provjeru');
  const partial = g.evaluateFootnoteFormat({ font: EMPTY, size: full('10'), spacing: EMPTY, align: full('both') }, 3, { footnoteSize: [10], footnoteSpacing: 1, legalFootnoteProfile: true });
  if (partial?.max !== 3 || partial?.earned !== 3) p.push('F3: neizmjerena dimenzija fusnota nosi bodove');
  // Kvar 2: prazan skup citatnica, zapisa ili URL-ova.
  if (g.unmeasuredCitedToReferences(0)?.status !== 'unmeasurable' || g.unmeasuredCitedToReferences(2) !== null) p.push('C1: citirano bez citatnica');
  if (g.unmeasuredReferencesToCited(0)?.status !== 'unmeasurable' || g.unmeasuredReferencesToCited(2) !== null) p.push('C2: literatura bez autor-godina zapisa');
  if (g.unmeasuredReferenceCompleteness(0)?.status !== 'unmeasurable' || g.unmeasuredReferenceCompleteness(2) !== null) p.push('C3: potpunost bez zapisa');
  if (g.accessDateNotScored(true, 0)?.status !== 'unmeasurable' || g.accessDateNotScored(true, 2) !== null || g.accessDateNotScored(false, 0)?.status !== 'informational') p.push('C4: datum pristupa bez URL-a');
  // Kvar 3: pokrivenost i vecina dominante.
  if (g.dominantGap({ value: 'Times New Roman', share: 1, total: 10, coverage: 0.2 }, true) !== 'low-coverage') p.push('D1: mala pokrivenost prolazi');
  if (g.dominantGap({ value: 'Times New Roman', share: 0.4, total: 100, coverage: 1 }, true) !== 'no-majority') p.push('D2: uskladjena manjina prolazi');
  if (g.dominantGap({ value: 'Arial', share: 0.4, total: 100, coverage: 1 }, false) !== null || g.dominantGap(full('Times New Roman'), true) !== null) p.push('D3: izmjerena dominanta postaje nemjerljiva');
  return p;
}
