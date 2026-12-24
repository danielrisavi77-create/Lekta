// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { titlePageFixer, type DocxXmlParts } from './fixers';
import { once, withMutants } from '../../tests/helpers/source-mutant';

const parts = (documentXml: string): DocxXmlParts => ({
  documentXml,
  stylesXml: '<w:styles/>',
});

describe('titlePageFixer', () => {
  it('regenerira samo omeđenu prvu stranicu i skriva broj kroz titlePg', () => {
    const documentXml = '<w:document><w:body>' +
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>FAKULTET</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Novi naslov</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Tekst rada koji mora ostati.</w:t></w:r></w:p>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Tablica</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
      '<w:sectPr><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>' +
      '</w:body></w:document>';
    const result = titlePageFixer(parts(documentXml), {
      paragraphCount: 2,
      ensureTitlePageNoNumber: true,
      marginsCm: { top: 2, right: 2.5, bottom: 2, left: 2.5 },
      lines: [
        { role: 'faculty', text: 'Fakultet', group: 0, style: { font: 'Times New Roman', sizePt: 12, bold: true, align: 'center' } },
        { role: 'title', text: 'Novi naslov', group: 1, style: { font: 'Times New Roman', sizePt: 16, align: 'center' } },
      ],
    });

    expect(result.applied).toBe(true);
    expect(result.parts.documentXml).toContain('>Fakultet</w:t>');
    expect(result.parts.documentXml).toContain('>Novi naslov</w:t>');
    expect(result.parts.documentXml).toContain('Tekst rada koji mora ostati.');
    expect(result.parts.documentXml).toContain('<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Tablica</w:t>');
    expect(result.parts.documentXml).toContain('<w:titlePg/>');
    // Jedna zajednicka sekcija. Naslovnica ne smije promijeniti rubove tijela.
    expect(result.parts.documentXml).toContain('<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>');
    expect(result.parts.documentXml).toContain('<w:jc w:val="center"/>');
    expect(result.parts.documentXml).toContain('<w:rFonts w:ascii="Times New Roman"');
    expect(result.parts.documentXml).toContain('<w:spacing w:before="120"/>');

    const again = titlePageFixer(result.parts, {
      paragraphCount: 2,
      ensureTitlePageNoNumber: true,
      lines: [
        { role: 'faculty', text: 'Fakultet', group: 0, style: { font: 'Times New Roman', sizePt: 12, bold: true, align: 'center' } },
        { role: 'title', text: 'Novi naslov', group: 1, style: { font: 'Times New Roman', sizePt: 16, align: 'center' } },
      ],
    });
    expect(again.applied).toBe(false);
    expect(again.reason).toBe('already-ok');
  });

  it('zadržava prijelom u svojstvima odlomka i primjenjuje rubove samo na naslovnicu', () => {
    const section = '<w:sectPr><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>';
    const body = '<w:p><w:r><w:t>Tijelo</w:t></w:r></w:p>' + section;
    const input = '<w:document><w:body><w:p><w:pPr>' + section + '</w:pPr><w:r><w:t>Naslov</w:t></w:r></w:p>' + body + '</w:body></w:document>';
    const target = { paragraphCount: 1, marginsCm: { top: 3, right: 3, bottom: 3, left: 3 }, lines: [{ text: 'Naslov' }] };
    const first = titlePageFixer(parts(input), target);
    expect(first.parts.documentXml).toContain('<w:pPr><w:sectPr><w:pgMar w:top="1701"');
    expect(first.parts.documentXml).toContain('</w:sectPr></w:pPr><w:r>');
    expect(first.parts.documentXml).toContain(body);
    expect(titlePageFixer(first.parts, target).applied).toBe(false);
  });

  it.each([[1, 4], [4, 1]])('kod promjene s %i na %i redaka ponovljeni zahtjev čuva prijelom i Uvod', (count, length) => {
    const br = '<w:br w:type="page"/>';
    const body = '<w:p><w:r><w:t>Uvod</w:t></w:r></w:p>'.repeat(6);
    const old = Array.from({ length: count }, (_, i) =>
      '<w:p><w:r><w:t>Dio</w:t>' + (i === count - 1 ? br : '') + '</w:r></w:p>').join('');
    const input = '<w:document><w:body>' + old + body + '<w:sectPr></w:sectPr></w:body></w:document>';
    const target = { paragraphCount: count, lines: Array.from({ length }, (_, i) => ({ text: 'Redak ' + i + (i === 0 ? ' dio'.repeat(count) : '') })) };
    const first = titlePageFixer(parts(input), target);
    expect(first.applied).toBe(true);
    expect(first.parts.documentXml).toContain(br + '</w:r></w:p>' + body);
    expect(first.parts.documentXml.match(/Redak /g)).toHaveLength(length);
    const again = titlePageFixer(first.parts, target);
    expect(again.reason).toBe('already-ok');
    expect(again.parts.documentXml).toEqual(first.parts.documentXml);
  });

  it('ne dira naslovnicu s poljem, slikom ili tracked-change strukturom', () => {
    const documentXml = '<w:document><w:body><w:p><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p><w:sectPr/></w:body></w:document>';
    const result = titlePageFixer(parts(documentXml), {
      paragraphCount: 1,
      lines: [{ text: 'Naslov' }],
    });
    expect(result.applied).toBe(false);
    expect(result.reason).toBe('unsupported-structure');
    expect(result.parts.documentXml).toBe(documentXml);
  });

  // Zamjena smije dodati i preslagati retke, ali postojeci tekst ne smije nestati ni promijeniti slova.
  const page = (...lines: string[]) => '<w:document><w:body>' + lines.map((line) => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join('')
    + '<w:p><w:r><w:t>Uvod</w:t></w:r></w:p><w:sectPr/></w:body></w:document>';
  const cases: Array<[string, string[], string[], boolean]> = [
    ['zamijenjen naslov', ['Fakultet', 'Stari naslov'], ['Fakultet', 'Novi naslov'], false],
    ['izostavljena recenica', ['Rad predložen odsjeku.', 'Naslov'], ['Naslov', 'Zagreb, 2026.'], false],
    ['ista rijec potrebna dvaput', ['Pravo', 'Pravo'], ['Pravo', 'Naslov'], false],
    ['druga slova', ['Sveuciliste', 'Naslov'], ['Sveučilište', 'Naslov'], false],
    ['redak bez slova', ['* * *', 'Naslov'], ['Naslov'], false],
    ['drugi red i velika slova', ['NASLOV RADA', 'Ana &amp; Ivo'], ['Sveučilište', 'Ana & Ivo', 'Naslov rada'], true],
  ];
  it.each(cases)('postojeći tekst ostaje: %s', (_name, before, after, applied) => {
    const input = page(...before);
    const result = titlePageFixer(parts(input), { paragraphCount: before.length, lines: after.map((text) => ({ text })) });
    expect([result.applied, result.reason]).toEqual(applied ? [true, undefined] : [false, 'unsupported-structure']);
    if (!applied) expect(result.parts.documentXml).toBe(input);
  });

  it('MUTANT bez provjere prenesenog teksta briše stari naslov', async () => {
    await withMutants([{ relative: 'src/repair/fixers.ts', mutate: (s) => once(s, 'if (lostTitlePageText(', 'if (false && lostTitlePageText(') }], (mod) => {
      const result = mod.titlePageFixer(parts(page('Stari naslov')), { paragraphCount: 1, lines: [{ text: 'Novi naslov' }] });
      expect(result.applied).toBe(true);
      expect(result.parts.documentXml).not.toContain('Stari naslov');
    });
  });
});
