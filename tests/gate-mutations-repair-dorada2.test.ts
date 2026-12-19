// @vitest-environment node
/**
 * MUTACIJE: drugi krug dorade popravka (2026-12-09, nalazi pregleda PR-a #441). Svaki gard je nad
 * popravkom: idempotencija punog lanca, atributi `w:spacing` i `w:ind` zapisa literature, vidljivi
 * tekst ("u .pdf formatu") i zona plutajucih okvira. Kopije izvora zive u privremenom direktoriju
 * (`tests/helpers/source-mutant.ts`); svaki mutant mora dati TOCAN popis problema.
 */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import {
  bibliographyMergeProblems, floatingLayoutProblems, fullChainSecondPassProblems, punctuationSpacingProblems,
} from './helpers/repair-dorada2';
import { bibliographyAnchorFingerprint } from '../src/analysis/bibliography-structure';
import { analyzeTypographyStructure } from '../src/analysis/typography-structure';
import { croatianTypographyFixer } from '../src/repair/croatian-typography-fixer';

const APPLY = 'src/repair/apply-fixers.ts';
const FIXERS = 'src/repair/fixers.ts';
const BIBLIOGRAPHY = 'src/repair/bibliography-repair-fixer.ts';
const TYPO_ANALYSIS = 'src/analysis/typography-structure.ts';
/** DAN-1654: tekstualni detektori (i brana desnog konteksta) zive u jezgri; analiza ih uvozi. */
const TYPO_CORE = 'src/core/typography.ts';
const TYPO_FIXER = 'src/repair/croatian-typography-fixer.ts';
const CLEANUP = 'src/repair/paragraph-cleanup.ts';
const RUN_LEVEL = 'src/repair/run-level.ts';
const FREEZE = 'src/repair/fixed-box-guard.ts';
const ZONE = 'src/repair/floating-layout-zone.ts';

const TOC_SETTINGS = "  const nextSettings = settings === undefined ? null : withUpdateFieldsOnOpen(settings);";
const EXISTING = "  const existing = directChildOpeningTag(pPr, local) ?? '';";
const DROP = '    .filter(([name]) => !drop.includes(name));';
const FOLLOWING = 'if (/^[\\p{L}\\p{N}]/u.test(text.slice(end) + following)) continue;';
const GUARD = '    return !paragraph || !joinsFollowingToken(paragraph.xml, operation);';
const CLEANUP_ZONE = '    ...floatingLayoutRanges(documentXml),\n';
const RUN_LEVEL_SKIP = '    if (insideFloatingLayout(offset, floating)) return paragraph; // zona plutajucih okvira: preskoci\n';
const FREEZE_ZONE = '    if (insideFloatingLayout(n.start, floating)) out.push({ p: n, ownOnly: nested });\n    else if (';
const VML_ABSOLUTE = '  return /<v:[A-Za-z]+\\b[^>]*\\bstyle\\s*=\\s*"[^"]*\\bposition\\s*:\\s*absolute/i.test(paragraph);';

const chain = (mutate: (src: string) => string) =>
  withMutants([{ relative: APPLY }, { relative: FIXERS, mutate }], (m) => fullChainSecondPassProblems(m.applyFixers));
const bibliography = (mutate: (src: string) => string) =>
  withMutants([{ relative: BIBLIOGRAPHY, mutate }], (m) => bibliographyMergeProblems(m.bibliographyRepairFixer, bibliographyAnchorFingerprint));
const typographyAnalysis = (mutate: (src: string) => string) =>
  withMutants([{ relative: TYPO_ANALYSIS }, { relative: TYPO_CORE, mutate }], (m) => punctuationSpacingProblems(m.analyzeTypographyStructure, croatianTypographyFixer));
const typographyFixer = (mutate: (src: string) => string) =>
  withMutants([{ relative: TYPO_FIXER, mutate }], (m) => punctuationSpacingProblems(analyzeTypographyStructure, m.croatianTypographyFixer));
/** Fixeri i sva tri potrosaca zone, s mutacijom u jednoj od datoteka. */
const floating = (target: string, mutate: (src: string) => string) =>
  withMutants([FIXERS, CLEANUP, RUN_LEVEL, FREEZE, ZONE].map((relative) => ({ relative, ...(relative === target ? { mutate } : {}) })),
    (m) => floatingLayoutProblems({ emptyParagraph: m.emptyParagraphFixer, lineSpacing: m.lineSpacingFixer }));

describe('mutacija: idempotencija punog lanca (toc-field-fixer i w:updateFields)', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await chain((s) => s)).toEqual([]);
  }, 120_000);

  it('bez w:updateFields uz umetnuto TOC polje drugi prolaz opet mijenja dokument', async () => {
    expect(await chain((s) => once(s, TOC_SETTINGS, '  const nextSettings: string | null = null;'))).toEqual([
      'manual-toc.docx: drugi prolaz mijenja: field-integrity-fixer',
    ]);
  }, 120_000);
});

describe('mutacija: bibliography-repair-fixer spaja atribute', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await bibliography((s) => s)).toEqual([]);
  }, 60_000);

  it('bez postojeceg elementa nestaju w:line, w:left i w:start', async () => {
    expect(await bibliography((s) => once(s, EXISTING, "  const existing = '';"))).toEqual([
      'prored i lijeva uvlaka ostaju uz visecu uvlaku i razmak: w:spacing <w:spacing w:after="120"/>',
      'prored i lijeva uvlaka ostaju uz visecu uvlaku i razmak: w:ind <w:ind w:hanging="709"/>',
      'atributi koji nadjacavaju trazenu vrijednost se uklanjaju: w:spacing <w:spacing w:before="0"/>',
      'atributi koji nadjacavaju trazenu vrijednost se uklanjaju: w:ind <w:ind w:hanging="567"/>',
    ]);
  }, 60_000);

  it('bez uklanjanja nadjacavajucih atributa ostaju w:firstLine, w:hangingChars i w:beforeLines', async () => {
    expect(await bibliography((s) => once(s, DROP, '    .filter(() => true);'))).toEqual([
      'prored i lijeva uvlaka ostaju uz visecu uvlaku i razmak: w:ind <w:ind w:left="709" w:firstLine="0" w:hanging="709"/>',
      'atributi koji nadjacavaju trazenu vrijednost se uklanjaju: w:spacing <w:spacing w:beforeLines="50" w:before="0" w:beforeAutospacing="1" w:line="360" w:lineRule="auto"/>',
      'atributi koji nadjacavaju trazenu vrijednost se uklanjaju: w:ind <w:ind w:start="567" w:hangingChars="200" w:hanging="567"/>',
    ]);
  }, 60_000);
});

describe('mutacija: razmak ispred interpunkcije koja pocinje token', () => {
  it('nemutirane kopije su ciste (isti baseline)', async () => {
    expect(await typographyAnalysis((s) => s)).toEqual([]);
    expect(await typographyFixer((s) => s)).toEqual([]);
  }, 60_000);

  it('analiza bez desnog konteksta iz sljedecih runova opet predlaze spajanje', async () => {
    expect(await typographyAnalysis((s) => once(s, FOLLOWING, 'if (/^[\\p{L}\\p{N}]/u.test(text.slice(end))) continue;'))).toEqual([
      'analiza, tocka na kraju runa, ekstenzija u sljedecem: ["0:10"]',
      'analiza, tocka na kraju runa, ekstenzija iza provjere pravopisa: ["0:10"]',
      'analiza, decimalni zarez razbijen na runove: ["0:10"]',
    ]);
  }, 60_000);

  it('fixer bez brane spaja "u .pdf" u "u.pdf"', async () => {
    expect(await typographyFixer((s) => once(s, GUARD, '    return true;'))).toEqual([
      'fixer: tekst "Spremite u.pdf formatu."',
    ]);
  }, 60_000);
});

describe('mutacija: zona plutajucih okvira', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await floating(ZONE, (s) => s)).toEqual([]);
  }, 60_000);

  it('brisanje praznih odlomaka bez zone preklapa okvire', async () => {
    expect(await floating(CLEANUP, (s) => once(s, CLEANUP_ZONE, ''))).toEqual([
      'dva VML okvira na zasebnim stranicama: obrisano 12 odlomaka u zoni okvira',
      'DrawingML sidro vezano uz odlomak: obrisano 4 odlomaka u zoni okvira',
    ]);
  }, 60_000);

  it('duboko ciscenje bez zone skida izravni prored praznih odlomaka', async () => {
    expect(await floating(RUN_LEVEL, (s) => once(s, RUN_LEVEL_SKIP, ''))).toEqual([
      'dva VML okvira na zasebnim stranicama: prored promijenjen praznim odlomcima [4,5,6,7,8,9,11,12,13,14,16,17,18,19,20,21]',
      'DrawingML sidro vezano uz odlomak: prored promijenjen praznim odlomcima [4,5,6,7,8,9]',
    ]);
  }, 60_000);

  it('promjena stila Normal bez zamrzavanja zone mijenja prored praznih odlomaka', async () => {
    expect(await floating(FREEZE, (s) => once(s, FREEZE_ZONE, '    if ('))).toEqual([
      'dva VML okvira na zasebnim stranicama: prored promijenjen praznim odlomcima [4,5,6,7,8,9,16,17,18,19,20,21]',
      'DrawingML sidro vezano uz odlomak: prored promijenjen praznim odlomcima [4,5,6,7,8,9]',
    ]);
  }, 60_000);

  it('VML okvir sa position:absolute vise nije plutajuci', async () => {
    expect(await floating(ZONE, (s) => once(s, VML_ABSOLUTE, '  return false;'))).toEqual([
      'dva VML okvira na zasebnim stranicama: obrisano 12 odlomaka u zoni okvira',
      'dva VML okvira na zasebnim stranicama: prored promijenjen praznim odlomcima [4,5,6,7,8,9,11,12,13,14,16,17,18,19,20,21]',
    ]);
  }, 60_000);
});
