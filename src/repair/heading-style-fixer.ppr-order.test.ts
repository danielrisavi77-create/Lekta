/**
 * `heading-style-fixer` na odlomku BEZ `w:pPr` (audit placenog popravka, 2026-12-09).
 *
 * Izmjereno na `tests/fixtures/docx-word/manual-toc.docx`: odlomak "1.<tab>Uvod" nema `w:pPr`, a
 * popravak je novi `<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>` upisivao IZA runova. CT_P trazi
 * `w:pPr` kao prvo dijete odlomka; Tier 0 provjera (`integrityFailure === null`) to ne hvata.
 * Mutacija: `tests/gate-mutations-repair-fixeri.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { headingStyleFixer } from './fixers';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const styles = `<w:styles ${NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

/** Popis odlomaka cije prvo dijete nije `w:pPr`, a `w:pPr` ipak imaju. */
function pPrOrderProblems(documentXml: string): string[] {
  return [...documentXml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)]
    .filter((m) => m[1].includes('<w:pPr') && !/^<w:pPr\b/.test(m[1]))
    .map((m) => m[0]);
}

describe('heading-style-fixer: w:pPr je prvo dijete odlomka', () => {
  it('odlomak bez w:pPr dobiva w:pPr ispred runova', () => {
    const documentXml = `<w:document ${NS}><w:body><w:p w:rsidR="00034A6C"><w:r><w:t>1.</w:t></w:r><w:r><w:tab/><w:t>Uvod</w:t></w:r></w:p><w:p><w:r><w:t>Tekst</w:t></w:r></w:p></w:body></w:document>`;
    const out = headingStyleFixer({ documentXml, stylesXml: styles }, [{ paragraphIndex: 1, level: 1 }]);
    expect(out.applied).toBe(true);
    expect(out.parts.documentXml).toContain('<w:p w:rsidR="00034A6C"><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r>');
    expect(pPrOrderProblems(out.parts.documentXml)).toEqual([]);
    expect(headingStyleFixer(out.parts, [{ paragraphIndex: 1, level: 1 }]).applied).toBe(false);
  });

  it('negativna kontrola: provjera reda hvata w:pPr iza runa', () => {
    expect(pPrOrderProblems(`<w:p><w:r><w:t>x</w:t></w:r><w:pPr><w:pStyle w:val="Heading1"/></w:pPr></w:p>`)).toHaveLength(1);
  });
});
