import { describe, expect, it } from 'vitest';
import { applyFixers } from './apply-fixers';
import { anchorFingerprintForXml } from '../analysis/element-structure';
import { writeZip, readZip } from './zip-codec';

const documentXml = '<w:document><w:body>' +
  '<w:p><w:r><w:t>Uvod i Tablica 1.</w:t></w:r></w:p>' +
  '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
  '<w:p><w:r><w:t>Izvorni tekst.</w:t></w:r></w:p>' +
  '<w:sectPr/></w:body></w:document>';

function target() {
  const anchor = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  return {
    id: 'element-table-test', kind: 'table' as const,
    anchor: { bodyChildIndex: 1, tableIndex: 0 },
    anchorFingerprint: anchorFingerprintForXml('table', anchor),
    description: 'Rezultati ankete', position: 'above' as const,
    replaceManualCaption: true, label: 'Tablica',
  };
}

async function docx(xml = documentXml) {
  const enc = new TextEncoder();
  return writeZip([
    { name: 'word/document.xml', data: enc.encode(xml) },
    { name: 'word/styles.xml', data: enc.encode('<w:styles><w:style w:styleId="Normal"/></w:styles>') },
  ]);
}

describe('element-caption-fixer', () => {
  it('umece SEQ natpis, Caption stil i cuva tablicu', async () => {
    const result = await applyFixers(await docx(), [{ fixerId: 'element-caption-fixer', ruleId: 'caption', params: { version: 1, elements: [target()], labels: { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' }, lists: [{ kind: 'table', title: 'Popis tablica', placement: 'before-intro' }], references: [{ paragraphIndex: 1, start: 15, end: 16, elementId: 'element-table-test' }] } }]);
    expect(result.changelog).toHaveLength(1);
    const entries = await readZip(result.docxBytes);
    const xml = new TextDecoder().decode(entries.find((entry) => entry.name === 'word/document.xml')!.data);
    const styles = new TextDecoder().decode(entries.find((entry) => entry.name === 'word/styles.xml')!.data);
    // RE-58: broj vise NIJE SEQ polje nego obican tekst u sidru (vidi komentar uz fieldXml).
    expect(xml).not.toContain('SEQ Tablica');
    expect(xml).toContain('w:name="LektaCaption_element_table_test"');
    // Popis skuplja samo SEQ natpise, a REF trazi broj kao tekst: uz uputu popis se ne umece, ne ostaje prazan.
    expect(xml).not.toContain('TOC \\h');
    expect(result.skippedActions?.caption).toHaveLength(1);
    expect(xml).toContain('REF LektaCaption_element_table_test');
    expect(xml).toContain('Rezultati ankete</w:t>');
    expect(xml).toContain('<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t>');
    expect(styles).toContain('w:styleId="Caption"');
  });

  it('odbija promijenjeno sidro i druga primjena je already-ok', async () => {
    const params = { version: 1 as const, elements: [target()], labels: { table: 'Tablica' }, lists: [{ kind: 'table' as const, title: 'Popis tablica', placement: 'before-intro' as const }] };
    const first = await applyFixers(await docx(documentXml.replace('<w:body>', '<w:body><w:p><w:r><w:t>Uvod</w:t></w:r></w:p>')), [{ fixerId: 'element-caption-fixer', ruleId: 'caption', params }]);
    expect(new TextDecoder().decode((await readZip(first.docxBytes)).find((entry) => entry.name === 'word/document.xml')!.data)).toContain('SEQ Tablica');
    const second = await applyFixers(first.docxBytes, [{ fixerId: 'element-caption-fixer', ruleId: 'caption', params }]);
    expect(second.skippedReasons.caption).toBe('already-ok');
    expect(second.docxBytes).toEqual(first.docxBytes);
    const stale = { ...target(), anchorFingerprint: '00000000' };
    const rejected = await applyFixers(await docx(), [{ fixerId: 'element-caption-fixer', ruleId: 'caption', params: { version: 1, elements: [stale] } }]);
    expect(rejected.skippedReasons.caption).toBe('no-target');
  });
});

describe('element-caption-fixer: postojeci izvor', () => {
  const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const tbl = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  const run = async (body: string, index: number, position: 'above' | 'below', source = 'DZS, 2024.') => {
    const enc = new TextEncoder();
    const bytes = await writeZip([
      { name: 'word/document.xml', data: enc.encode(`<w:document><w:body>${body}<w:sectPr/></w:body></w:document>`) },
      { name: 'word/styles.xml', data: enc.encode('<w:styles><w:style w:styleId="Normal"/></w:styles>') },
    ]);
    const requests = [{ fixerId: 'element-caption-fixer' as const, ruleId: 'caption', params: { version: 1, elements: [{ ...target(), anchor: { bodyChildIndex: index, tableIndex: 0 }, position, source }] } }];
    const first = await applyFixers(bytes, requests);
    const xml = new TextDecoder().decode((await readZip(first.docxBytes)).find((entry) => entry.name === 'word/document.xml')!.data);
    return { first, xml, second: await applyFixers(first.docxBytes, requests), izvora: xml.split('Izvor:').length - 1 };
  };

  it.each([
    ['natpis iznad', p('Tablica 1. Rezultati ankete') + tbl + p('Izvor: DZS, 2024.'), 1, 'above' as const],
    ['natpis ispod', tbl + p('Tablica 1. Rezultati ankete') + p('Izvor: DZS, 2024.'), 0, 'below' as const],
  ])('%s: isti izvor ostaje jedan i drugi prolaz ne mijenja nista', async (_ime, body, index, position) => {
    const { first, second, izvora } = await run(body, index, position);
    expect(first.changelog).toHaveLength(1);
    expect(izvora).toBe(1);
    expect(second.changelog).toEqual([]);
  });

  it('izmijenjen izvor zamjenjuje stari, ne dodaje se uz njega', async () => {
    const { xml, izvora } = await run(p('Tablica 1. Rezultati ankete') + tbl + p('Izvor: staro.'), 1, 'above');
    expect(izvora).toBe(1);
    expect(xml).toContain('Izvor: DZS, 2024.');
  });

  it('NEGATIVNA KONTROLA: bez postojeceg izvora upisuje se jedan', async () => {
    expect((await run(p('Tablica 1. Rezultati ankete') + tbl + p('Tekst.'), 1, 'above')).izvora).toBe(1);
  });
});

describe('element-caption-fixer: vidljivi tekst natpisa', () => {
  /**
   * RE-57. Oznaka i broj bili su odvojeni razmakom u `<w:t>` BEZ xml:space="preserve", pa ga XML
   * normalizacija odbaci kao rubni razmak. Word je natpis prikazivao kao "Tablica1." umjesto
   * "Tablica 1.". Nadjeno otvaranjem izlaza fixera pravim Wordom uz osvjezavanje polja; u samom
   * XML-u se ne vidi, jer je razmak fizicki zapisan.
   *
   * Test cita SPOJENI tekst odlomka, dakle ono sto korisnik vidi, a ne sirovi XML.
   */
  it('natpis zadrzava razmak izmedju oznake i broja', async () => {
    const result = await applyFixers(await docx(), [{
      fixerId: 'element-caption-fixer', ruleId: 'caption',
      params: { version: 1, elements: [target()], labels: { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' } },
    }]);
    expect(result.changelog).toHaveLength(1);
    const entries = await readZip(result.docxBytes);
    const xml = new TextDecoder().decode(entries.find((entry) => entry.name === 'word/document.xml')!.data);

    const caption = xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?LektaCaption_[\s\S]*?<\/w:p>/)?.[0] ?? '';
    expect(caption, 'natpis mora postojati').not.toBe('');
    const visible = [...caption.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) => match[1]).join('');
    expect(visible).toBe('Tablica 1. Rezultati ankete');
    // Razmak prezivi samo uz izricito ocuvanje; bez njega Word prikaze "Tablica1.".
    expect(caption).toContain('<w:t xml:space="preserve">Tablica </w:t>');
  });
});

describe('element-caption-fixer: unakrsna uputa u recenici', () => {
  /**
   * RE-58. Sidro je oko BROJA, i broj je obican tekst, pa REF u recenicu vrati samo broj i
   * sklonjena oznaka ostaje autorova. Dokazano pravim Wordom uz Fields.Update(): recenica je
   * prije i poslije osvjezavanja ZNAK PO ZNAK ista, a broj je postao ziva uputa sa skokom.
   *
   * RE-57 na drugom mjestu: ostatak runa oko polja ("...u Tablici ") zavrsava razmakom, pa i on
   * mora ici u <w:t xml:space="preserve">; bez toga Word prikaze "u Tablici1".
   */
  const documentWithSentence = '<w:document><w:body>' +
    '<w:p><w:r><w:t>Rezultati su prikazani u Tablici 1, a metoda slijedi.</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '<w:sectPr/></w:body></w:document>';

  it('polje zamjenjuje SAMO broj i cuva razmake oko sebe', async () => {
    const enc = new TextEncoder();
    const bytes = await writeZip([
      { name: 'word/document.xml', data: enc.encode(documentWithSentence) },
      { name: 'word/styles.xml', data: enc.encode('<w:styles><w:style w:styleId="Normal"/></w:styles>') },
    ]);
    const anchor = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const start = 'Rezultati su prikazani u Tablici '.length;
    const result = await applyFixers(bytes, [{
      fixerId: 'element-caption-fixer', ruleId: 'caption',
      params: {
        version: 1,
        elements: [{
          id: 'element-table-test', kind: 'table' as const,
          anchor: { bodyChildIndex: 1, tableIndex: 0 },
          anchorFingerprint: anchorFingerprintForXml('table', anchor),
          description: 'Pregled', position: 'above' as const, replaceManualCaption: true, label: 'Tablica',
        }],
        labels: { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' },
        references: [{ paragraphIndex: 1, start, end: start + 1, elementId: 'element-table-test' }],
      },
    }]);
    expect(result.changelog).toHaveLength(1);
    const xml = new TextDecoder().decode(
      (await readZip(result.docxBytes)).find((entry) => entry.name === 'word/document.xml')!.data,
    );

    const sentence = xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?Rezultati[\s\S]*?<\/w:p>/)?.[0] ?? '';
    expect(sentence, 'recenica mora postojati').not.toBe('');
    // Vidljivi tekst mora ostati IDENTICAN izvorniku: mijenja se samo mehanika ispod.
    const visible = [...sentence.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) => match[1]).join('');
    expect(visible).toBe('Rezultati su prikazani u Tablici 1, a metoda slijedi.');
    // Sklonjena oznaka ostaje IZVAN polja, u obicnom tekstu.
    expect(sentence).toContain('<w:t xml:space="preserve">Rezultati su prikazani u Tablici </w:t>');
    expect(sentence).toContain('REF LektaCaption_element_table_test');
    // Unutar polja je samo broj.
    expect(sentence).toMatch(/fldCharType="separate"\/><\/w:r><w:r><w:t>1<\/w:t>/);
  });
});

describe('element-caption-fixer: stil natpisa iz hrvatskog Worda', () => {
  const natpis = (rPr = '') => `<w:p><w:r>${rPr}<w:t>Tablica 1. Rezultati ankete</w:t></w:r></w:p>`;
  const stil = '<w:style w:type="paragraph" w:styleId="Opisslike"><w:name w:val="caption"/><w:rPr><w:color w:val="4F81BD"/></w:rPr></w:style>';
  const popravi = async (rPr?: string) => {
    const enc = new TextEncoder();
    const xml = documentXml.replace('<w:tbl>', `${natpis(rPr)}<w:tbl>`);
    const bytes = await writeZip([{ name: 'word/document.xml', data: enc.encode(xml) }, { name: 'word/styles.xml', data: enc.encode(`<w:styles>${stil}</w:styles>`) }]);
    const el = { ...target(), anchor: { bodyChildIndex: 2, tableIndex: 0 } };
    const out = await readZip((await applyFixers(bytes, [{ fixerId: 'element-caption-fixer', ruleId: 'caption', params: { version: 1, elements: [el], labels: { table: 'Tablica' } } }])).docxBytes);
    const dio = (ime: string) => new TextDecoder().decode(out.find((e) => e.name === ime)!.data);
    return { xml: dio('word/document.xml'), styles: dio('word/styles.xml') };
  };

  it('koristi postojeci stil (Opisslike), ne dodaje drugi, a crni natpis ostaje crn', async () => {
    const { xml, styles } = await popravi();
    expect(xml).toContain('<w:pStyle w:val="Opisslike"/>');
    expect(xml).toContain('<w:b/><w:color w:val="auto"/>');
    expect(styles).not.toContain('w:styleId="Caption"');
  });

  it('natpis koji je vec imao boju ne dobiva automatsku', async () => {
    expect((await popravi('<w:rPr><w:color w:val="4F81BD"/></w:rPr>')).xml).not.toContain('w:val="auto"');
  });
});
