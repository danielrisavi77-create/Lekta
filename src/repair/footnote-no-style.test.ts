import { describe, expect, it } from 'vitest';
import { footnoteTypographyFixer, type DocxXmlParts } from './fixers';

/** Fusnote bez `w:pStyle` (izvoz iz Google Docsa): Word ih prikazuje zadanim stilom, ne stilom `FootnoteText`. */
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NORMAL = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:style>';
const NOTE = '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/></w:style>';
const DIRECT = '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="18"/></w:rPr>';
const MARK = '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>';

const parts = (styles: string, rPr: string): DocxXmlParts => ({
  documentXml: '<w:document/>',
  stylesXml: `<w:styles ${W}>${styles}</w:styles>`,
  footnotesXml: `<w:footnotes ${W}><w:footnote w:id="1"><w:p>${MARK}<w:r>${rPr}<w:t>Usporedi Horvat.</w:t></w:r></w:p></w:footnote></w:footnotes>`,
} as DocxXmlParts);

const run = (xml: string | undefined): string => /<w:r>(?:(?!<w:r>)[\s\S])*<w:t>/.exec(xml ?? '')?.[0] ?? '';

describe('fusnote bez stila', () => {
  for (const [name, styles] of [['stil fusnota ne postoji', NORMAL], ['stil fusnota postoji', NORMAL + NOTE]] as const) {
    for (const [direct, rPr] of [['izravni font i velicina', DIRECT], ['bez izravnog oblikovanja', '']] as const) {
      it(`${name}, ${direct}: tekst dobiva propisani font i velicinu, drugi prolaz ne mijenja nista`, () => {
        const target = { fontName: 'Times New Roman', fontSizePt: 10, deep: true };
        const first = footnoteTypographyFixer(parts(styles, rPr), target);
        expect(first.applied).toBe(true);
        expect(run(first.parts.footnotesXml)).toContain('<w:sz w:val="20"/>');
        expect(run(first.parts.footnotesXml)).not.toContain('Calibri');
        expect(first.parts.footnotesXml).toContain(MARK);
        const second = footnoteTypographyFixer(first.parts, target);
        expect(second.applied).toBe(false);
        expect(second.parts).toEqual(first.parts);
      });
    }
  }

  it('samo font: velicina ostaje autorova', () => {
    const out = footnoteTypographyFixer(parts(NORMAL, DIRECT), { fontName: 'Times New Roman', deep: true });
    expect(run(out.parts.footnotesXml)).toContain('w:ascii="Times New Roman"');
    expect(run(out.parts.footnotesXml)).toContain('<w:sz w:val="18"/>');
  });
});
