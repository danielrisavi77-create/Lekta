import { describe, expect, it } from 'vitest';
import { legalFootnoteAnchorFingerprint, legalMarkerAnchorFingerprint } from '../analysis/legal-footnote-structure';
import { legalFootnoteRepairFixer, type LegalFootnoteRepairParams } from './legal-footnote-repair-fixer';

const parts = {
  documentXml: '<w:document><w:body><w:p><w:r><w:t>Tekst </w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>1</w:t></w:r><w:r><w:t>.</w:t></w:r></w:p></w:body></w:document>',
  footnotesXml: '<w:footnotes><w:footnote w:id="1"><w:p><w:r><w:t>ibid., str. 5.</w:t></w:r></w:p></w:footnote></w:footnotes>',
  stylesXml: '',
};

describe('legalFootnoteRepairFixer', () => {
  it('pretvara potvrđeni ručni marker i mijenja samo potvrđeni tekst fusnote', () => {
    const params: LegalFootnoteRepairParams = {
      version: 1,
      markers: [{ paragraphIndex: 1, start: 6, end: 7, footnoteId: 1, anchorFingerprint: legalMarkerAnchorFingerprint(1, 6, 7, 'Tekst 1.'), confirmed: true }],
      operations: [{ id: 'op-1', footnoteId: 1, kind: 'fix-ibid', anchorFingerprint: legalFootnoteAnchorFingerprint(1, 'ibid., str. 5.'), start: 0, end: 'ibid., str. 5.'.length, replacementText: 'Ibid., str. 5.', confirmed: true, reason: 'standardizacija' }],
      bibliographyLinks: [],
    };
    const result = legalFootnoteRepairFixer(parts, params);
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml).toContain('w:footnoteReference w:id="1"');
    expect(result.parts.documentXml).not.toContain('<w:t>1</w:t>');
    expect(result.parts.footnotesXml).toContain('Ibid., str. 5.');
  });

  it('odbija zastarjelo sidro atomski i drugi prolaz je already-ok', () => {
    const text = 'Tekst 1.';
    const params: LegalFootnoteRepairParams = {
      version: 1,
      markers: [{ paragraphIndex: 1, start: 6, end: 7, footnoteId: 1, anchorFingerprint: legalMarkerAnchorFingerprint(1, 6, 7, text), confirmed: true }],
      operations: [{ id: 'op-1', footnoteId: 1, kind: 'fix-ibid', anchorFingerprint: legalFootnoteAnchorFingerprint(1, 'ibid., str. 5.'), start: 0, end: 'ibid., str. 5.'.length, replacementText: 'Ibid., str. 5.', confirmed: true, reason: 'standardizacija' }],
      bibliographyLinks: [],
    };
    const first = legalFootnoteRepairFixer(parts, params);
    const second = legalFootnoteRepairFixer(first.parts, params);
    expect(second.reason).toBe('already-ok');
    const stale = legalFootnoteRepairFixer(parts, { ...params, operations: [{ ...params.operations[0], anchorFingerprint: 'legal-footnote-deadbeef' }] });
    expect(stale.reason).toBe('invalid-params');
    expect(stale.parts).toEqual(parts);
  });

  it('pomice stvarnu oznaku prije interpunkcije samo u jednostavnom odlomku', () => {
    const documentXml = '<w:document><w:body><w:p><w:r><w:t>Tekst.</w:t></w:r><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r></w:p></w:body></w:document>';
    const currentText = 'Tekst.';
    const params: LegalFootnoteRepairParams = {
      version: 1,
      markers: [],
      operations: [{ id: 'move-1', footnoteId: 1, kind: 'move-marker', paragraphIndex: 1, start: 5, end: 5, markerPosition: 'before-punctuation', anchorFingerprint: legalMarkerAnchorFingerprint(1, 5, 5, currentText), confirmed: true, reason: 'profil' }],
      bibliographyLinks: [],
    };
    const result = legalFootnoteRepairFixer({ ...parts, documentXml }, params);
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml.indexOf('w:footnoteReference')).toBeLessThan(result.parts.documentXml.indexOf('<w:t>.</w:t>'));
    expect(legalFootnoteRepairFixer(result.parts, params).reason).toBe('already-ok');
  });
});

describe('potvrđeni broj op. cit. u zasebnom Word runu', () => {
  const raw='Marić, I., op. cit. u bilj. 1, str. 17.';
  const block='<w:footnote w:id="12"><w:p><w:bookmarkStart w:id="6" w:name="_Hlk123"/><w:r><w:t xml:space="preserve"> Marić, I., op. cit. u bilj. </w:t></w:r><w:r><w:t>1</w:t></w:r><w:r><w:t>, str. 17.</w:t></w:r><w:bookmarkEnd w:id="6"/></w:p></w:footnote>';
  const xml='<w:footnotes><w:footnote w:id="10"><w:p><w:r><w:t>Marić, I., Naslov, 2022.</w:t></w:r></w:p></w:footnote>'+block+'</w:footnotes>';
  const after=raw.replace('bilj. 1,','bilj. 10,');
  function run(footnotesXml:string, replacementText=after) {
    return legalFootnoteRepairFixer({...parts,footnotesXml},{version:1,markers:[],bibliographyLinks:[],operations:[{
      id:'legal-op-12-renumber-test',footnoteId:12,kind:'replace-op-cit',confirmed:true,
      anchorFingerprint:legalFootnoteAnchorFingerprint(12,raw),reason:'Potvrda broja',replacementText,
    }]});
  }
  it('čuva sidra, razmake i granice runova pri ponovnoj primjeni',()=>{
    const result=run(xml);
    expect(result.applied).toBe(true);
    expect(result.parts.footnotesXml).toBe(xml.replace('>1<','>10<'));
    expect(run(result.parts.footnotesXml!).applied).toBe(false);
  });
  it('odbija promjenu autora, nepostojeći cilj, strani bookmark i oštećen par',()=>{
    expect(run(xml,after.replace('Marić','Tomić')).applied).toBe(false);
    expect(run(xml,after.replace('10,','9,')).applied).toBe(false);
    expect(run(xml.replace('_Hlk123','MojBookmark')).applied).toBe(false);
    expect(run(xml.replace('bookmarkEnd w:id="6"','bookmarkEnd w:id="8"')).applied).toBe(false);
  });
});

describe('više ručnih oznaka u istom odlomku', () => {
  const text = 'Tekst 1 i 12.';
  const input = {
    ...parts,
    documentXml: parts.documentXml.replace('<w:t>.</w:t>', '<w:t xml:space="preserve"> i </w:t></w:r><w:r><w:t>12</w:t></w:r><w:r><w:t>.</w:t>'),
    footnotesXml: parts.footnotesXml.replace('</w:footnotes>', '<w:footnote w:id="12"><w:p><w:r><w:t>Drugi izvor</w:t></w:r></w:p></w:footnote></w:footnotes>'),
  };
  const markers = [1, 12].map((footnoteId, index) => {
    const start = index ? 10 : 6;
    const end = start + String(footnoteId).length;
    return { paragraphIndex: 1, start, end, footnoteId, anchorFingerprint: legalMarkerAnchorFingerprint(1, start, end, text), confirmed: true as const };
  });
  const params: LegalFootnoteRepairParams = { version: 1, markers, operations: [], bibliographyLinks: [] };

  it('čuva obje oznake, razmake i redoslijed neovisno o redoslijedu potvrda', () => {
    const result = legalFootnoteRepairFixer(input, params);
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml.match(/<w:footnoteReference [^>]+>/g)).toEqual([
      '<w:footnoteReference w:id="1"/>', '<w:footnoteReference w:id="12"/>',
    ]);
    expect(result.parts.documentXml).toContain('<w:t xml:space="preserve"> i </w:t>');
    const visible = [...result.parts.documentXml.matchAll(/<w:footnoteReference w:id="(\d+)"\/>|<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1] ?? m[2]).join('');
    expect(visible).toBe(text);
    expect(result.parts.footnotesXml).toBe(input.footnotesXml);
    expect(legalFootnoteRepairFixer(input, { ...params, markers: [...markers].reverse() })).toEqual(result);
    expect(legalFootnoteRepairFixer(result.parts, params)).toMatchObject({ applied: false, reason: 'already-ok', parts: result.parts });
  });

  it('bez ciljne fusnote ne upisuje ni jednu referencu i ne mijenja tekst drugih fusnota', () => {
    const missing = { ...input, footnotesXml: input.footnotesXml.replace('w:id="12"', 'w:id="120"') };
    const operation = {
      id: 'op-1', footnoteId: 1, kind: 'fix-ibid' as const, confirmed: true as const, reason: 'profil',
      anchorFingerprint: legalFootnoteAnchorFingerprint(1, 'ibid., str. 5.'), start: 0, end: 5, replacementText: 'Ibid.',
    };
    for (const operations of [[], [operation]]) {
      const result = legalFootnoteRepairFixer(missing, { ...params, operations });
      expect(result).toMatchObject({ applied: false, reason: 'no-target', parts: missing });
    }
  });

  it('zastarjelo sidro poništava i ostale izmjene odlomka', () => {
    const stale = [{ ...markers[0], anchorFingerprint: 'staro' }, markers[1]];
    expect(legalFootnoteRepairFixer(input, { ...params, markers: stale })).toMatchObject({ applied: false, reason: 'invalid-params', parts: input });
  });
});
