// L1 (DAN-1629): javna vrata zajednicke jezgre. Bez OOXML-a, DOM-a, workera i Supabasea.
export { runCore } from './report.ts';
export { checkHeadings } from './headings.ts';
export { proposeHeadingFix, applyBlockEdits, invertBlockEdits, blockTextsPreserved } from './heading-fix.ts';
export type { CoreBlockEdit, CoreBlockState } from './heading-fix.ts';
export { checkSections, aliasesOf } from './sections.ts';
export { checkScope, bodyWords } from './scope.ts';
export { checkContents, manualContents } from './contents.ts';
export { checkElements, captionsOf } from './elements.ts';
export { checkConsistency } from './consistency.ts';
export { coreDocFromParagraphs } from './from-paragraphs.ts';
export type { LektaParagraph } from './from-paragraphs.ts';
export { headingNumberPrefix, levelWarnings, matchesAlias, normalize } from './text.ts';
export type { CoreArea, CoreBlock, CoreBlockKind, CoreCitation, CoreDoc, CoreFinding, CoreReport, CoreRules, CoreSource, CoreStatus } from './types.ts';
