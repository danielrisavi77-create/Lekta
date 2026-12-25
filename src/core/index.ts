// L1 (DAN-1629): javna vrata zajednicke jezgre. Bez OOXML-a, DOM-a, workera i Supabasea.
export { runCore } from './report.ts';
export { checkHeadings } from './headings.ts';
export { proposeHeadingFix, applyBlockEdits, invertBlockEdits, blockTextsPreserved } from './heading-fix.ts';
export type { CoreBlockEdit } from './heading-fix.ts';
export { checkSections, aliasesOf } from './sections.ts';
export { checkScope, bodyWords } from './scope.ts';
export { checkContents, manualContents } from './contents.ts';
export { checkAnnouncements } from './announcements.ts';
export { checkElements, captionsOf } from './elements.ts';
export { checkConclusion, conclusionOf } from './conclusion.ts';
export { summaryParts, summaryTexts } from './summary.ts';
export { checkConsistency } from './consistency.ts';
export { coreDocFromParagraphs } from './from-paragraphs.ts';
export type { LektaParagraph } from './from-paragraphs.ts';
export { headingNumberPrefix, levelWarnings, matchesAlias, normalize } from './text.ts';
export type { CoreArea, CoreBlock, CoreBlockKind, CoreCitation, CoreDoc, CoreFinding, CoreReport, CoreRules, CoreSource, CoreStatus } from './types.ts';
// DAN-1654: popravak jednog nalaza tipografije za editor.
export { applyEdits, invertEdits, proposeTypographyFix, QUOTE_FIX_CATEGORIES, SPACING_FIX_CATEGORIES } from './fix.ts';
export type { CoreEdit } from './fix.ts';
export type { CroatianTypographyRules, TypographyCategory, TypographyConfidence } from './typography.ts';
