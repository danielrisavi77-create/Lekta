import { describe, expect, it } from 'vitest';
import { ensureHeadingStyles, patchHeadingParagraphs } from './xml-patch';
import { headingStyleFixer, type DocxXmlParts } from './fixers';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const styles = `<w:styles ${NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
const documentXml = `<w:document ${NS}><w:body><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="20"/></w:rPr><w:t>1. Uvod</w:t></w:r></w:p><w:p><w:r><w:t>Tekst</w:t></w:r></w:p></w:body></w:document>`;
const numbering = `<w:numbering ${NS}></w:numbering>`;

describe('heading style XML fixer', () => {
  it('generira style-linked multilevel list, uklanja ručni prefiks i nastavlja na istom numId', () => {
    const source = documentXml.replace('<w:t>1. Uvod</w:t>', '<w:t>1. Uvod</w:t>');
    const options = { numbering: { maxLevel: 3, format: 'decimal' as const, trailingDot: true } };
    const first = headingStyleFixer(
      { documentXml: source, stylesXml: styles, numberingXml: numbering },
      [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }],
      options,
    );
    expect(first.parts.numberingXml).toContain('w:name w:val="Lekta Heading Numbering"');
    expect(first.parts.numberingXml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(first.parts.numberingXml).toContain('w:lvlText w:val="%1.%2."');
    expect(first.parts.numberingXml).toContain('<w:lvlRestart w:val="1"/>');
    expect(first.parts.documentXml).not.toContain('<w:t>1. Uvod</w:t>');
    expect(first.parts.documentXml).toContain('<w:t>Uvod</w:t>');
    const second = headingStyleFixer(first.parts, [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }], options);
    expect(second.applied).toBe(false);
    expect((first.parts.numberingXml?.match(/Lekta Heading Numbering/g) ?? [])).toHaveLength(1);
  });

  it('odbija duplikate i indekse izvan dokumenta bez XML izmjene', () => {
    const duplicate = headingStyleFixer(
      { documentXml, stylesXml: styles },
      [{ paragraphIndex: 1, level: 1 }, { paragraphIndex: 1, level: 2 }],
    );
    expect(duplicate.applied).toBe(false);
    expect(duplicate.reason).toBe('invalid-params');

    const outOfBounds = headingStyleFixer(
      { documentXml, stylesXml: styles },
      [{ paragraphIndex: 3, level: 1 }],
    );
    expect(outOfBounds.applied).toBe(false);
    expect(outOfBounds.reason).toBe('invalid-params');
  });

  it('dodaje Heading stil, keepNext i promovira ciljani odlomak', () => {
    const ensured = ensureHeadingStyles(styles, [1], { pageBreakLevels: [1] });
    expect(ensured.applied).toBe(true);
    expect(ensured.xml).toContain('w:styleId="Heading1"');
    expect(ensured.xml).toContain('<w:keepNext/>');
    expect(ensured.xml).toContain('<w:outlineLvl w:val="0"/>');
    expect(ensured.xml).toContain('<w:pageBreakBefore/>');

    const patched = patchHeadingParagraphs(documentXml, [{
      paragraphIndex: 1,
      level: 1,
      clearDirectFont: true,
      clearDirectSize: true,
      clearDirectAlignment: true,
    }]);
    expect(patched.applied).toBe(true);
    expect(patched.xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(patched.xml).not.toContain('w:ascii="Arial"');
    expect(patched.xml).not.toContain('<w:sz w:val="20"/>');
    expect(patched.xml).not.toContain('<w:jc w:val="center"/>');
    expect(patched.xml).toContain('<w:t>1. Uvod</w:t>');
  });

  it('ponovna primjena je no-op, a postojeći Heading stil se ne duplicira', () => {
    const first = headingStyleFixer(
      { documentXml, stylesXml: styles },
      [{ paragraphIndex: 1, level: 1 }],
    );
    expect(first.applied).toBe(true);
    const second = headingStyleFixer(first.parts, [{ paragraphIndex: 1, level: 1 }]);
    expect(second.applied).toBe(false);
    expect((first.parts.stylesXml.match(/w:styleId="Heading1"/g) ?? [])).toHaveLength(1);
  });

  it('ne mijenja ciljani tekst niti drugi odlomak', () => {
    const parts: DocxXmlParts = { documentXml, stylesXml: styles };
    const result = headingStyleFixer(parts, [{ paragraphIndex: 1, level: 2 }]);
    expect(result.parts.documentXml).toContain('<w:t>1. Uvod</w:t>');
    expect(result.parts.documentXml).toContain('<w:t>Tekst</w:t>');
    expect(result.parts.documentXml).toContain('<w:p><w:r><w:t>Tekst</w:t></w:r></w:p>');
  });

  it('dodaje profilno višerazinsko numeriranje samo nenumeriranom naslovu', () => {
    const result = headingStyleFixer(
      { documentXml: documentXml.replace('1. Uvod', 'Uvod'), stylesXml: styles, numberingXml: numbering },
      [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }],
      { numbering: { maxLevel: 3, format: 'decimal', trailingDot: true } },
    );
    expect(result.parts.numberingXml).toContain('<w:abstractNum');
    expect(result.parts.numberingXml).toContain('<w:num w:numId="1">');
    expect(result.parts.documentXml).toContain('<w:numPr>');
    expect(result.afterLabel).toContain('višerazinsko numeriranje');
  });

  it('hrvatski Word: naslov dobiva stvarni stil dokumenta, a crni rucni naslov ne poplavi', () => {
    const hr = `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Naslov1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:color w:val="2E74B5"/></w:rPr></w:style></w:styles>`;
    const target = [{ paragraphIndex: 1, level: 1 }];
    const first = headingStyleFixer({ documentXml, stylesXml: hr }, target);
    expect(first.parts.documentXml).toContain('<w:pStyle w:val="Naslov1"/>');
    expect(first.parts.documentXml).toContain('<w:rFonts w:ascii="Arial"/><w:color w:val="auto"/><w:sz w:val="20"/>');
    expect(headingStyleFixer(first.parts, target).applied).toBe(false);

    // Vlastita boja autora i naslov koji vec nosi stil ostaju kakvi jesu.
    const crveni = documentXml.replace('<w:sz w:val="20"/>', '<w:color w:val="FF0000"/><w:sz w:val="20"/>');
    expect(headingStyleFixer({ documentXml: crveni, stylesXml: hr }, target).parts.documentXml).not.toContain('w:val="auto"');
    expect(headingStyleFixer({ documentXml, stylesXml: hr.replace('2E74B5', 'auto') }, target).parts.documentXml).not.toContain('w:color');
  });

  it('stil s automatskim brojem ne broji naslov koji broj nije imao, pa Uvod ostaje prvo poglavlje', () => {
    const stylesXml = '<w:styles><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:pageBreakBefore/><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr></w:style></w:styles>';
    const odlomak = (tekst: string, pPr = '') => `<w:p><w:pPr>${pPr}<w:jc w:val="center"/></w:pPr><w:r><w:t>${tekst}</w:t></w:r></w:p>`;
    const documentXml = `<w:document><w:body>${odlomak('IZJAVA O AUTORSTVU')}${odlomak('Sažetak')}${odlomak('Uvod', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>')}</w:body></w:document>`;
    const mete = [1, 2, 3].map((paragraphIndex) => ({ paragraphIndex, level: 1 }));
    const out = headingStyleFixer({ documentXml, stylesXml }, mete);
    const odlomci = out.parts.documentXml.match(/<w:p>.*?<\/w:p>/g)!;
    expect(odlomci.map((o) => /<w:numId w:val="(\d)"/.exec(o)?.[1])).toEqual(['0', '0', '2']);
    // Izjava ostaje na stranici sa svojim zaglavljem; novi dio rada smije na novu.
    expect(odlomci.map((o) => o.includes('<w:pageBreakBefore w:val="0"/>'))).toEqual([true, false, false]);
    expect(headingStyleFixer(out.parts, mete).applied).toBe(false);
  });

  it('broj iz starog oblika pracene izmjene ne vraca automatski broj naslovu', () => {
    const stylesXml = '<w:styles><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr></w:style></w:styles>';
    const staro = '<w:pPrChange w:id="1" w:author="a"><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr></w:pPrChange>';
    const documentXml = `<w:document><w:body><w:p><w:pPr><w:jc w:val="center"/>${staro}</w:pPr><w:r><w:t>Zakljucak</w:t></w:r></w:p></w:body></w:document>`;
    const out = patchHeadingParagraphs(documentXml, [{ paragraphIndex: 1, level: 1, styleId: 'Heading1' }], stylesXml);
    expect(out.xml).toContain('<w:numId w:val="0"/></w:numPr><w:jc w:val="center"/><w:pPrChange');
    expect(out.xml).toContain(staro);
  });
});
