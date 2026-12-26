// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { titlePageFixer, type DocxXmlParts } from './fixers';
import { buildTitlePage } from '../tools/title-page';
import { ensureTemplatesHeavy, TITLE_PAGE_TEMPLATES } from '../title-pages/template-loader';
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

describe('titlePageFixer: oblikovanje koje predložak ne propisuje', () => {
  const styles = '<w:styles><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:pPr><w:spacing w:after="160"/></w:pPr></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Korice"><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="40" w:line="360" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>';
  const row = (text: string, pPr = '', rPr = '', extra = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t>${text}</w:t></w:r>${extra}</w:p>`;
  const BLANK = '<w:p><w:pPr><w:jc w:val="center"/></w:pPr></w:p>';
  const BREAK = '<w:r><w:br w:type="page"/></w:r>';
  const doc = (front: string[]): DocxXmlParts => ({ documentXml: `<w:document><w:body>${front.join('')}${row('Uvod')}<w:sectPr/></w:body></w:document>`, stylesXml: styles });
  type Fixer = typeof titlePageFixer;
  type Lines = Parameters<Fixer>[1]['lines'];
  /** Odlomci nove naslovnice; drugi prolaz istog i osvjezenog zahtjeva mora biti no-op. */
  const replace = (front: string[], lines: Lines, fixer: Fixer = titlePageFixer): string[] => {
    const target = { paragraphCount: front.length, lines };
    const first = fixer(doc(front), target);
    expect(first.reason).toBeUndefined();
    const out = first.parts.documentXml.split(row('Uvod'))[0].match(/<w:p>[\s\S]*?<\/w:p>/g)!;
    expect(fixer(first.parts, target).parts.documentXml).toBe(first.parts.documentXml);
    expect(fixer(first.parts, { ...target, paragraphCount: out.length }).reason).toBe('already-ok');
    return out;
  };
  const jc = (xml: string) => xml.match(/<w:jc w:val="(\w+)"/)?.[1];
  const centered = [
    row('Fakultet', '<w:jc w:val="center"/>', '<w:sz w:val="32"/>'),
    row('Naslov', '<w:spacing w:before="600"/><w:jc w:val="center"/>', '<w:b/><w:u w:val="single"/>'),
    row('Mentor: Ivo', '<w:ind w:left="4000"/><w:jc w:val="right"/>', '<w:i/>', BREAK),
  ];

  it('redak zadržava svoje poravnanje, veličinu, isticanje i razmake; novi uzima prevladavajuće', () => {
    const out = replace(centered, [{ text: 'Fakultet' }, { text: 'Naslov' }, { text: 'Zagreb, 2026.' }, { text: 'Mentor: Ivo' }]);
    expect(out.map(jc)).toEqual(['center', 'center', 'center', 'right']);
    expect(out[0]).toContain('<w:sz w:val="32"/>');
    expect(out[1]).toContain('<w:spacing w:before="600"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:u w:val="single"/></w:rPr>');
    expect(out[2]).toBe('<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">Zagreb, 2026.</w:t></w:r></w:p>');
    expect(out[3]).toContain('<w:ind w:left="4000"/><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:i/></w:rPr>');
  });

  it('propis predloška ima prednost, a ostalo ostaje', () => {
    const [, title, mentor] = replace(centered, [{ text: 'Fakultet' }, { text: 'Naslov', style: { sizePt: 16, uppercase: true } }, { text: 'Mentor: Ivo', style: { align: 'center' } }]);
    expect(title).toContain('<w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:caps/><w:sz w:val="32"/><w:u w:val="single"/></w:rPr>');
    // Uvlaka je pripadala desnom poravnanju; uz propisano sredisnje pomaknula bi redak.
    expect(mentor).toContain('<w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/></w:rPr>');
  });

  it('oblik imenovanog stila ostaje, a zadani stil se ne prepisuje', () => {
    const [first, second] = replace([row('Naslov', '<w:pStyle w:val="Korice"/><w:spacing w:before="80"/>'), row('Autor', '', '', BREAK)], [{ text: 'Naslov' }, { text: 'Autor' }]);
    expect(first).toContain('<w:pPr><w:spacing w:before="80" w:line="360" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr>');
    expect(second).toMatch(/^<w:p><w:r><w:t /);
  });

  it('font se spaja po atributima: dopuna pisma ne briše font stila, a izravni font uklanja temu', () => {
    const fonts = (style: string, run: string) => {
      const input = doc([row('Naslov', '<w:pStyle w:val="Slova"/>', run), row('Autor', '', '', BREAK)]);
      input.stylesXml = input.stylesXml.replace('</w:styles>', `<w:style w:type="paragraph" w:styleId="Slova"><w:name w:val="Slova"/><w:rPr>${style}</w:rPr></w:style></w:styles>`);
      const out = titlePageFixer(input, { paragraphCount: 2, lines: [{ text: 'Naslov' }, { text: 'Autor' }, { text: 'Mentor: Ivo' }] });
      expect(out.applied).toBe(true);
      return out.parts.documentXml.match(/<w:rFonts[^>]*>/)?.[0];
    };
    expect(fonts('<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>', '<w:rFonts w:eastAsia="X"/>')).toBe('<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="X"/>');
    expect(fonts('<w:rFonts w:asciiTheme="minorHAnsi" w:cstheme="minorBidi"/>', '<w:rFonts w:ascii="Arial" w:cs="Arial"/>')).toBe('<w:rFonts w:ascii="Arial" w:cs="Arial"/>');
    expect(fonts('<w:rFonts w:eastAsia="X"/>', '<w:rFonts w:asciiTheme="minorHAnsi" w:ascii="Calibri"/>')).toBe('<w:rFonts w:eastAsia="X" w:asciiTheme="minorHAnsi" w:ascii="Calibri"/>');
  });

  it('spojeni i razdijeljeni retci zadržavaju oblik svojih riječi', () => {
    const joined = replace([row('Student:', '<w:jc w:val="right"/>', '<w:b/>'), row('Ana Primjer', '<w:jc w:val="right"/>', '<w:i/>', BREAK)], [{ text: 'Student: Ana Primjer' }]);
    expect(joined[0]).toContain('<w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Student: </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">Ana Primjer</w:t></w:r>');
    const soft = '<w:p><w:pPr><w:spacing w:before="200" w:after="300"/><w:jc w:val="center"/></w:pPr><w:r><w:t>Fakultet</w:t><w:br/><w:t>Naslov</w:t></w:r>' + BREAK + '</w:p>';
    const [top, bottom] = replace([soft], [{ text: 'Fakultet' }, { text: 'Naslov' }]);
    expect(top).toContain('<w:spacing w:before="200" w:after="0"/><w:jc w:val="center"/>');
    expect(bottom).toContain('<w:spacing w:before="0" w:after="300"/><w:jc w:val="center"/>');
  });

  it('prazni retci ostaju ispred svojeg retka, a dodani redak zauzima mjesto suvišnog', () => {
    const front = [row('Fakultet'), BLANK, BLANK, BLANK, row('Naslov'), BLANK, row('Zagreb', '', '', BREAK)];
    const shape = (xml: string[]) => xml.map((p) => p.match(/<w:t[^>]*>([^<]*)/)?.[1] ?? '');
    expect(shape(replace(front, [{ text: 'Fakultet' }, { text: 'Naslov' }, { text: 'Zagreb' }]))).toEqual(['Fakultet', '', '', '', 'Naslov', '', 'Zagreb']);
    expect(shape(replace(front, [{ text: 'Fakultet' }, { text: 'Naslov' }, { text: 'Mentor' }, { text: 'Zagreb' }]))).toEqual(['Fakultet', '', '', 'Naslov', 'Mentor', '', 'Zagreb']);
  });

  it('isti kratki tekst uzima oblik svojeg retka, ne riječi iz dužega', () => {
    const [long, short] = replace([row('Rad iz povijesti', '<w:jc w:val="right"/>'), row('Povijesti', '<w:jc w:val="center"/>', '', BREAK)], [{ text: 'Rad iz povijesti' }, { text: 'Povijesti' }]);
    expect([jc(long), jc(short)]).toEqual(['right', 'center']);
  });

  it('svaki predložak: propisano vrijedi, nepropisano dolazi iz izvora', async () => {
    await ensureTemplatesHeavy();
    const formats = [['center', 26, 'b'], ['right', 30, 'i'], ['center', 34, 'u'], ['left', 22, 'b']] as const;
    let inherited = 0;
    for (const template of TITLE_PAGE_TEMPLATES) {
      const model = buildTitlePage({ university: 'Sveučilište', faculty: 'Fakultet', study: 'Studij', author: 'Ana Primjer', title: 'Naslov rada', workType: 'Diplomski rad', mentor: 'Ivo Uzorak', place: 'Zagreb', year: '2026', studentId: '123' }, template);
      const lines = model.lines.map((line) => ({ role: line.role, text: line.text, group: line.group, style: line.style }));
      const front = lines.map((line, i) => {
        const [align, size, mark] = formats[i % formats.length];
        return row(line.text, `<w:spacing w:before="${100 + i}"/><w:jc w:val="${align}"/>`, `${mark === 'u' ? '' : `<w:${mark}/>`}<w:sz w:val="${size}"/>${mark === 'u' ? '<w:u w:val="single"/>' : ''}`, i === lines.length - 1 ? BREAK : '');
      });
      replace(front, lines).forEach((xml, i) => {
        const [align, size, mark] = formats[i % formats.length];
        const style = lines[i].style;
        if (!style?.align) inherited += 1;
        expect([template.id, jc(xml), xml.match(/<w:sz w:val="(\d+)"/)?.[1]]).toEqual([template.id, style?.align ?? align, String(style?.sizePt ? Math.round(style.sizePt * 2) : size)]);
        expect(xml).toContain(mark === 'u' ? '<w:u w:val="single"/>' : `<w:${mark}/>`);
        expect(xml).toContain(`<w:spacing w:before="${100 + i}"/>`);
        expect(xml.match(/<w:t[^>]*>[^<]*/g)!.map((t) => t.replace(/^[^>]*>/, '')).join('').replaceAll('&quot;', '"')).toBe(lines[i].text);
      });
    }
    expect(inherited).toBeGreaterThan(100);
  });

  it.each([
    ['oblik izvornog retka', 'owner ? edges(', 'false ? edges('],
    ['prevladavajuće poravnanje novog retka', ': common.pPr,', ': {},'],
  ])('MUTANT bez: %s', async (_name, anchor, change) => {
    await withMutants([{ relative: 'src/repair/fixers.ts' }, { relative: 'src/repair/title-page-format.ts', mutate: (s) => once(s, anchor, change) }], (mod) => {
      const out = mod.titlePageFixer(doc(centered), { paragraphCount: 3, lines: [{ text: 'Fakultet' }, { text: 'Naslov' }, { text: 'Zagreb, 2026.' }, { text: 'Mentor: Ivo' }] });
      expect(out.parts.documentXml.match(/<w:p>[\s\S]*?<\/w:p>/g)!.slice(0, 4).map(jc)).not.toEqual(['center', 'center', 'center', 'right']);
    });
  });

  it('MUTANT bez praznih redaka gubi razmak ispred naslova', async () => {
    await withMutants([{ relative: 'src/repair/fixers.ts', mutate: (s) => once(s, 'out.push(...formats.lines[i].blanks, ', 'out.push(') }], (mod) => {
      const out = mod.titlePageFixer(doc([row('Fakultet'), BLANK, row('Naslov', '', '', BREAK)]), { paragraphCount: 3, lines: [{ text: 'Fakultet' }, { text: 'Naslov' }] });
      expect(out.parts.documentXml).not.toContain(BLANK);
    });
  });
});
