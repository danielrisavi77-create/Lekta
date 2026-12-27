import { expect, it } from 'vitest';
import { scanDocumentFields } from '../src/analysis/field-integrity';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { buildDocxFile } from './helpers/docx-builder';

it('prazno polje PAGE ne proguta sljedeće polje NUMPAGES', () => {
  const xml = '<w:p><w:fldSimple w:instr="PAGE"/><w:fldSimple w:instr="NUMPAGES"><w:r><w:t>5</w:t></w:r></w:fldSimple></w:p>';
  expect(scanDocumentFields({ 'word/footer1.xml': xml }).map(f => f.kind)).toEqual(['page', 'numpages']);
});

it.each(['PAGE', 'NUMPAGES', 'PAGEREF a'])('sekcija sa svojim zaglavljem nasljeđuje podnožje %s', async (command) => {
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const section = (kind: string) => ({raw: '<w:p><w:pPr><w:sectPr>' +
    '<w:' + kind + 'Reference xmlns:r="' + rel + '" r:id="' + kind + '" w:type="default"/>' +
    '</w:sectPr></w:pPr><w:r><w:t>Tekst</w:t></w:r></w:p>'});
  const part = (name: string, xml: string) => ({name, data: new TextEncoder().encode(xml)});
  const file = buildDocxFile({paragraphs: [section('footer'), section('header'), {text:'Kraj'}]}, 'sekcije.docx', [
    part('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      ['footer', 'header'].map(k => `<Relationship Id="${k}" Type="${rel}/${k}" Target="${k}1.xml"/>`).join('') + '</Relationships>'),
    part('word/footer1.xml', `<w:ftr xmlns:w="${ns}"><w:p><w:fldSimple w:instr="${command}"/></w:p></w:ftr>`),
    part('word/header1.xml', `<w:hdr xmlns:w="${ns}"><w:p/></w:hdr>`),
  ]);
  const result: any = await analyzeFixture(file, { profileId: 'fpzg-politologija-diplomski' });
  const expected = Array(3).fill(command === 'PAGE');
  expect(result.details.sections.map((s: any) => s.hasAnyPageField)).toEqual(expected);
  expect(result.details.sectionStructure.sections.map((s: any) => s.numbering.hasPageField)).toEqual(expected);
});
