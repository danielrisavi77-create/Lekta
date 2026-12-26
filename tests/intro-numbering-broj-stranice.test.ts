import { describe, expect, it } from 'vitest';
import { planIntroNumbering } from '../src/repair/intro-numbering';

// NUMBER_ONLY je tocku iza "str" citao na dva nacina, pa je dug niz "str." zamrznuo provjeru. Tekst je izmisljen.
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const plan = (footer: string) => planIntroNumbering({
  documentXml: `<w:document ${NS}><w:body>${p('NASLOVNICA')}${p('Uvod')}${p('Tijelo')}<w:sectPr><w:footerReference w:type="default" r:id="rId1"/></w:sectPr></w:body></w:document>`,
  relsXml: '<Relationships><Relationship Id="rId1" Type="t" Target="footer1.xml"/></Relationships>',
  contentTypesXml: '<Types></Types>',
  settingsXml: undefined,
  headerFooterParts: { 'word/footer1.xml': `<w:ftr ${NS}><w:p><w:r><w:t>${footer}</w:t></w:r><w:r><w:instrText> PAGE </w:instrText></w:r></w:p></w:ftr>` },
  existingNames: ['word/footer1.xml'],
}, { align: 'right' }).status;

describe('numeriranje od Uvoda: podnozje koje nosi samo broj stranice', () => {
  it.each(['str.', 'Str. ', 'stranica', 'str', 'page', '- 1 / 10 -', 'str. od'])('"%s" cita kao sam broj', (text) => {
    expect(plan(text)).toBe('ready');
  });

  it('podnozje s drugim tekstom ostaje', () => {
    expect(plan('Ogledni Student str.')).toBe('blocked');
  });

  it('dug niz "str." ne zamrzava provjeru', () => {
    const start = performance.now();
    expect(plan(`${'str.'.repeat(5000)}!`)).toBe('blocked');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
