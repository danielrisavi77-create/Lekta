/**
 * Gard: fixeri koji umecu u `w:sectPr`, `w:pPr` i `w:rPr` postuju poredak iz sheme (xsd:sequence).
 *
 * Nalaz audita 2026-12-09: `section-surgery-fixer` je `w:titlePg` i `w:pgNumType` dodavao ispred
 * `</w:sectPr>`, dakle iza `w:docGrid` i `w:cols`, u 18 izlaza. Helper vrti tablicu scenarija nad
 * stvarnim (ili mutiranim) fixerima i vraca popis krsenja; prazan popis je cisto.
 *
 * Mjerilo je `childOrderViolations` iz `src/repair/ooxml-child-order.ts`, isti koji koriste vrata
 * integriteta. Svaki scenarij uz to tvrdi da je fixer STVARNO primijenjen, inace bi prazan popis
 * bio vakuumski.
 */
import { sectionAnchorFingerprint } from '../../src/analysis/section-structure';
import { anchorFingerprintForXml } from '../../src/analysis/element-structure';
import { childOrderViolations } from '../../src/repair/ooxml-child-order';
import { sectionSurgeryFixer as realSectionSurgery } from '../../src/repair/section-surgery-fixer';
import { titlePageFixer as realTitlePage } from '../../src/repair/fixers';
import { tableFigureRescueFixer as realTableRescue } from '../../src/repair/table-figure-rescue-fixer';
import { elementCaptionFixer as realElementCaption } from '../../src/repair/element-caption-fixer';
import { bibliographyRepairFixer as realBibliography } from '../../src/repair/bibliography-repair-fixer';
import { bibliographyAnchorFingerprint } from '../../src/analysis/bibliography-structure';
import type { DocxXmlParts, FixerOutput } from '../../src/repair/fixers';

export interface OrderFixers {
  sectionSurgeryFixer: typeof realSectionSurgery;
  titlePageFixer: typeof realTitlePage;
  tableFigureRescueFixer: typeof realTableRescue;
  elementCaptionFixer: typeof realElementCaption;
  bibliographyRepairFixer: typeof realBibliography;
}

export const REAL_ORDER_FIXERS: OrderFixers = {
  sectionSurgeryFixer: realSectionSurgery,
  titlePageFixer: realTitlePage,
  tableFigureRescueFixer: realTableRescue,
  elementCaptionFixer: realElementCaption,
  bibliographyRepairFixer: realBibliography,
};

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
/** Wordova zavrsna sekcija: reference, geometrija, `w:cols` i `w:docGrid`. */
export const WORD_SECT_PR = '<w:sectPr><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>';
const doc = (body: string) => `<w:document ${NS}><w:body>${body}</w:body></w:document>`;

interface Scenario { id: string; run: (f: OrderFixers) => FixerOutput }

const surgeryOps = (anchor: string) => [
  { id: 'title', kind: 'set-title-page' as const, sectionOrdinal: 0, anchorFingerprint: anchor, enabled: true, confirmed: true as const },
  { id: 'num', kind: 'set-numbering' as const, sectionOrdinal: 0, anchorFingerprint: anchor, numbering: { format: 'lowerRoman' as const, start: 1 }, confirmed: true as const },
  { id: 'geo', kind: 'set-geometry' as const, sectionOrdinal: 0, anchorFingerprint: anchor, orientation: 'landscape' as const, marginsTwips: { left: 1701 }, confirmed: true as const },
];

const TABLE = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9000"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:rPr><w:b/></w:rPr></w:pPr><w:r><w:rPr><w:rStyle w:val="Jako"/><w:b/><w:i/></w:rPr><w:t>X</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
/** Zapis literature (drugi odlomak) bez w:pPr ili s postojecom. */
const ENTRY = 'Horvat, I. (2020). Naslov.';
const bibliography = (f: OrderFixers, pPr: string) => f.bibliographyRepairFixer(
  { documentXml: doc(`<w:p><w:r><w:t>Literatura</w:t></w:r></w:p><w:p>${pPr}<w:r><w:t>${ENTRY}</w:t></w:r></w:p><w:sectPr/>`), stylesXml: '' },
  { version: 1, entries: [{ id: 'x', paragraphIndices: [2], anchorFingerprint: bibliographyAnchorFingerprint([2], ENTRY), normalizeText: true }], options: { hangingIndentTwips: 709, beforeTwentieths: 0, afterTwentieths: 120 } },
);
const CAPTION_TABLE = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';

export const ORDER_SCENARIOS: readonly Scenario[] = [
  {
    id: 'section-surgery: Wordova sekcija s cols i docGrid',
    run: (f) => f.sectionSurgeryFixer({ documentXml: doc(`<w:p><w:r><w:t>Uvod</w:t></w:r></w:p>${WORD_SECT_PR}`), stylesXml: '' }, { version: 1, operations: surgeryOps(sectionAnchorFingerprint('', 1)) }),
  },
  {
    id: 'section-surgery: samozatvarajuca sekcija s atributom',
    run: (f) => f.sectionSurgeryFixer({ documentXml: doc('<w:p><w:r><w:t>Uvod</w:t></w:r></w:p><w:sectPr w:rsidR="00A1"/>'), stylesXml: '' }, { version: 1, operations: surgeryOps(sectionAnchorFingerprint('', 1)) }),
  },
  {
    id: 'section-surgery: nova sekcija u odlomku s pPrChange',
    run: (f) => f.sectionSurgeryFixer({
      documentXml: doc(`<w:p><w:pPr><w:jc w:val="both"/><w:pPrChange w:id="1" w:author="A"><w:pPr/></w:pPrChange></w:pPr><w:r><w:t>Uvod</w:t></w:r></w:p><w:p><w:r><w:t>Dalje</w:t></w:r></w:p>${WORD_SECT_PR}`),
      stylesXml: '',
    }, { version: 1, operations: [{ id: 'ins', kind: 'insert-section', sectionOrdinal: 0, insertAfterBodyChildIndex: 0, anchorFingerprint: sectionAnchorFingerprint('Uvod', 0), confirmed: true }] }),
  },
  {
    id: 'title-page: naslovnica bez broja nad Wordovom sekcijom',
    run: (f) => f.titlePageFixer({ documentXml: doc(`<w:p><w:r><w:t>Stari naslov</w:t></w:r></w:p><w:p><w:r><w:t>Uvod</w:t></w:r></w:p>${WORD_SECT_PR}`), stylesXml: '' }, { paragraphCount: 1, lines: [{ text: 'Stari naslov', style: { bold: true, sizePt: 16, align: 'center' } }] }),
  },
  {
    id: 'table-figure-rescue: profilna tipografija u celiji s jc i rStyle',
    run: (f) => f.tableFigureRescueFixer({ documentXml: doc(TABLE), stylesXml: '' }, { version: 1, tables: [{ id: 't', bodyChildIndex: 0, anchorFingerprint: anchorFingerprintForXml('table', TABLE), typography: { font: 'Arial', sizePt: 10, beforePt: 0, afterPt: 3 }, actions: { applyProfileTypography: true } }], figures: [] }),
  },
  {
    id: 'element-caption: natpis s velicinom i podebljanjem',
    run: (f) => f.elementCaptionFixer({ documentXml: doc(`<w:p><w:r><w:t>Uvod</w:t></w:r></w:p>${CAPTION_TABLE}<w:sectPr/>`), stylesXml: `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Normal"/></w:styles>` }, {
      version: 1,
      elements: [{ id: 'e1', kind: 'table', anchor: { bodyChildIndex: 1, tableIndex: 0 }, anchorFingerprint: anchorFingerprintForXml('table', CAPTION_TABLE), description: 'Rezultati', position: 'above', replaceManualCaption: true, label: 'Tablica' }],
      labels: { table: 'Tablica' },
      captionStyle: { sizePt: 11, bold: true, italic: true },
    }),
  },
  // Nalaz 2026-12-09: w:ind i w:spacing su isli ispred </w:pPr>, pa iza w:jc i w:rPr, a u novoj w:pPr w:ind ispred w:spacing.
  { id: 'bibliography: zapis bez w:pPr', run: (f) => bibliography(f, '') },
  { id: 'bibliography: zapis s jc i oznakom odlomka', run: (f) => bibliography(f, '<w:pPr><w:jc w:val="both"/><w:rPr><w:b/></w:rPr></w:pPr>') },
];

/** Problemi: neprimijenjen scenarij ili svako krsenje poretka u izlaznom document.xml. */
export function childOrderProblems(fixers: OrderFixers = REAL_ORDER_FIXERS): string[] {
  const problems: string[] = [];
  for (const scenario of ORDER_SCENARIOS) {
    const out = scenario.run(fixers);
    if (!out.applied) { problems.push(`${scenario.id}: fixer nije primijenjen (${out.reason ?? 'bez razloga'})`); continue; }
    for (const v of childOrderViolations((out.parts as DocxXmlParts).documentXml)) problems.push(`${scenario.id}: <w:${v.parent}> <w:${v.child}> iza <w:${v.after}>`);
  }
  return problems;
}
