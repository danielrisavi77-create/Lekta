/**
 * Drugi krug dorade popravka (2026-12-09), nalazi pregleda PR-a #441:
 *   1. drugi prolaz punog lanca na `manual-toc.docx` nije bio no-op (`field-integrity-fixer` tek u
 *      drugom prolazu upisuje `w:updateFields` za TOC polje koje je umetnuo `toc-field-fixer`);
 *   2. `bibliography-repair-fixer` je zamjenjivao cijeli `w:spacing` i `w:ind` (gubio `w:line`, `w:left`);
 *   3. "u .pdf formatu" je postajalo "u.pdf formatu" kad Word razbije run iza tocke;
 *   4. prazni odlomci izmedju plutajucih okvira: brisanje i prored pomicali su okvire (vub).
 * Negativna kontrola: `tests/gate-mutations-repair-dorada2.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { applyFixers } from '../src/repair/apply-fixers';
import { bibliographyRepairFixer } from '../src/repair/bibliography-repair-fixer';
import { bibliographyAnchorFingerprint } from '../src/analysis/bibliography-structure';
import { croatianTypographyFixer } from '../src/repair/croatian-typography-fixer';
import { analyzeTypographyStructure } from '../src/analysis/typography-structure';
import { emptyParagraphFixer, lineSpacingFixer } from '../src/repair/fixers';
import {
  bibliographyMergeProblems, floatingLayoutProblems, fullChainSecondPassProblems, punctuationSpacingProblems, vubFloatingProblems,
} from './helpers/repair-dorada2';

describe('dorada popravka, drugi krug', () => {
  it('puni lanac na manual-toc.docx: drugi prolaz je no-op', async () => {
    expect(await fullChainSecondPassProblems(applyFixers as never)).toEqual([]);
  }, 120_000);

  it('bibliography-repair-fixer spaja atribute w:spacing i w:ind', () => {
    expect(bibliographyMergeProblems(bibliographyRepairFixer, bibliographyAnchorFingerprint)).toEqual([]);
  });

  it('razmak ispred tocke koja pocinje token ostaje (analiza i fixer)', () => {
    expect(punctuationSpacingProblems(analyzeTypographyStructure, croatianTypographyFixer)).toEqual([]);
  });

  it('plutajuci okviri: prazni odlomci izmedju njih se ne brisu i ne mijenjaju prored', () => {
    expect(floatingLayoutProblems({ emptyParagraph: emptyParagraphFixer, lineSpacing: lineSpacingFixer })).toEqual([]);
  });

  it('vub: odlomci od prvog plutajuceg okvira ostaju', async () => {
    expect(await vubFloatingProblems(applyFixers as never)).toEqual([]);
  }, 60_000);
});
