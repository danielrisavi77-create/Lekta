import { describe, expect, it } from 'vitest';
import { sectionAnchorFingerprint } from '../analysis/section-structure';
import { sectionSurgeryFixer } from './section-surgery-fixer';

const documentXml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgNumType w:fmt="decimal"/></w:sectPr></w:pPr><w:r><w:t>Naslovnica</w:t></w:r></w:p><w:p><w:r><w:t>Glavni dio</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgNumType w:fmt="decimal"/></w:sectPr></w:body></w:document>`;

describe('section surgery fixer', () => {
  it('primjenjuje geometriju, rimsko numeriranje i naslovnicu bez broja', () => {
    const result = sectionSurgeryFixer({ documentXml, stylesXml: '' }, { version: 1, operations: [
      { id: 'title', kind: 'set-title-page', sectionOrdinal: 0, anchorFingerprint: sectionAnchorFingerprint('Naslovnica', 0), enabled: true, confirmed: true },
      { id: 'front-num', kind: 'set-numbering', sectionOrdinal: 0, anchorFingerprint: sectionAnchorFingerprint('Naslovnica', 0), numbering: { format: 'lowerRoman', start: 1 }, confirmed: true },
      { id: 'main-geo', kind: 'set-geometry', sectionOrdinal: 1, anchorFingerprint: sectionAnchorFingerprint('', 2), orientation: 'landscape', confirmed: true },
    ] });
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml).toContain('<w:titlePg/>');
    expect(result.parts.documentXml).toContain('w:fmt="lowerRoman"');
    expect(result.parts.documentXml).toContain('w:orient="landscape"');
    const second = sectionSurgeryFixer(result.parts, { version: 1, operations: [
      { id: 'title', kind: 'set-title-page', sectionOrdinal: 0, anchorFingerprint: sectionAnchorFingerprint('Naslovnica', 0), enabled: true, confirmed: true },
      { id: 'front-num', kind: 'set-numbering', sectionOrdinal: 0, anchorFingerprint: sectionAnchorFingerprint('Naslovnica', 0), numbering: { format: 'lowerRoman', start: 1 }, confirmed: true },
      { id: 'main-geo', kind: 'set-geometry', sectionOrdinal: 1, anchorFingerprint: sectionAnchorFingerprint('', 2), orientation: 'landscape', confirmed: true },
    ] });
    expect(second.applied).toBe(false);
    expect(second.reason).toBe('already-ok');
  });

  it('odbija zastarjelo sidro bez djelomične izmjene', () => {
    const result = sectionSurgeryFixer({ documentXml, stylesXml: '' }, { version: 1, operations: [{ id: 'stale', kind: 'set-title-page', sectionOrdinal: 0, anchorFingerprint: 'stale', enabled: true, confirmed: true }] });
    expect(result.applied).toBe(false);
    expect(result.reason).toBe('unsupported-structure');
    expect(result.parts.documentXml).toBe(documentXml);
  });

  it('može umetnuti novu sekcijsku granicu nakon body-level odlomka', () => {
    const result = sectionSurgeryFixer({ documentXml, stylesXml: '' }, { version: 1, operations: [{ id: 'insert', kind: 'insert-section', sectionOrdinal: 1, insertAfterBodyChildIndex: 1, anchorFingerprint: sectionAnchorFingerprint('Glavni dio', 1), orientation: 'landscape', confirmed: true }] });
    expect(result.applied).toBe(true);
    expect((result.parts.documentXml.match(/<w:sectPr\b/g) || []).length).toBe(3);
    expect(result.parts.documentXml).toContain('w:orient="landscape"');
  });
});

// GOLDEN poretka djece w:sectPr (2026-12-09). Prije popravka (commit golden testa) fixer je
// w:titlePg i w:pgNumType dodavao ispred </w:sectPr>, dakle iza w:cols i w:docGrid; sada idu na
// mjesto iz CT_SectPr: pgNumType ispred cols, titlePg ispred docGrid.
const wordSectPr = '<w:sectPr><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>';
const wordDocumentXml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>Uvod</w:t></w:r></w:p>${wordSectPr}</w:body></w:document>`;

describe('section surgery fixer: poredak djece w:sectPr (golden)', () => {
  it('naslovnica i rimsko numeriranje nad Wordovom sekcijom idu na mjesto iz sheme', () => {
    const anchor = sectionAnchorFingerprint('', 1);
    const result = sectionSurgeryFixer({ documentXml: wordDocumentXml, stylesXml: '' }, { version: 1, operations: [
      { id: 'title', kind: 'set-title-page', sectionOrdinal: 0, anchorFingerprint: anchor, enabled: true, confirmed: true },
      { id: 'num', kind: 'set-numbering', sectionOrdinal: 0, anchorFingerprint: anchor, numbering: { format: 'lowerRoman', start: 1 }, confirmed: true },
    ] });
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml.match(/<w:sectPr>[\s\S]*<\/w:sectPr>/)?.[0]).toBe(
      '<w:sectPr><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/><w:pgNumType w:fmt="lowerRoman" w:start="1"/><w:cols w:space="708"/><w:titlePg/><w:docGrid w:linePitch="360"/></w:sectPr>',
    );
  });
});
