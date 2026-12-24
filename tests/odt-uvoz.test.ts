/**
 * Uvoz .odt -> .docx (`src/import/odt`). Fixture su izmisljeni radovi koje je spremio LibreOffice 24.2;
 * ostali ulazi grade se u testu. Vjernost izgledu mjeri se izvan testa, usporedbom sa sofficeom.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { odtToDocx, OdtImportError } from '../src/import/odt/index';
import { MAX_DEPTH } from '../src/import/odt/reader';
import { applyFixers } from '../src/repair/apply-fixers';
import { checkPackageStructure, scanXmlWellFormed } from '../src/repair/package-integrity';
import { readZip, writeZip, type ZipEntry } from '../src/repair/zip-codec';
import { buildDocxBytes } from '../src/docx/docx-writer';
import { bodyParagraphs, paragraphText, parseXml } from '../src/docx/parser';

const enc = (s: string) => new TextEncoder().encode(s);
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'odt', `${name}.odt`)));

const NS = ['office:office', 'style:style', 'text:text', 'table:table', 'draw:drawing', 'fo:xsl-fo-compatible', 'svg:svg-compatible', 'manifest:manifest']
  .map((x) => x.split(':')).map(([p, n]) => `xmlns:${p}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink"';
const STILOVI = '<style:style style:name="Standard" style:family="paragraph"><style:text-properties fo:font-size="12pt"/></style:style>';

interface Ulaz { body: string; auto?: string; styles?: string; layouts?: string; masters?: string; mime?: string; manifest?: string }
const odt = (u: Ulaz): Promise<Uint8Array> => {
  const zapisi: ZipEntry[] = [
    { name: 'mimetype', data: enc(u.mime ?? 'application/vnd.oasis.opendocument.text') },
    { name: 'content.xml', data: enc(`<office:document-content ${NS}><office:automatic-styles>${u.auto ?? ''}</office:automatic-styles><office:body><office:text>${u.body}</office:text></office:body></office:document-content>`) },
    { name: 'styles.xml', data: enc(`<office:document-styles ${NS}><office:styles>${STILOVI}${u.styles ?? ''}</office:styles><office:automatic-styles>${u.layouts ?? ''}</office:automatic-styles><office:master-styles>${u.masters ?? ''}</office:master-styles></office:document-styles>`) },
    { name: 'META-INF/manifest.xml', data: enc(`<manifest:manifest ${NS}>${u.manifest ?? ''}</manifest:manifest>`) },
  ];
  return writeZip(zapisi);
};

const otvori = async (docx: Uint8Array) => {
  const zip = await readZip(docx);
  const xml = (name: string) => new TextDecoder().decode(zip.find((e) => e.name === `word/${name}.xml`)?.data);
  return { zip, xml, odlomci: (name = 'document') => bodyParagraphs(parseXml(xml(name))).map((p) => paragraphText(p)) };
};
const pretvori = async (u: Ulaz) => { const r = await odtToDocx(await odt(u)); return { ...r, ...(await otvori(r.docxBytes)) }; };
/** Kvarovi paketa istim provjerama koje cuvaju isporuku popravka. */
const kvarovi = (zip: ZipEntry[]): string[] => [
  ...checkPackageStructure(zip).map((i) => i.detail),
  ...zip.filter((e) => /\.(?:xml|rels)$/.test(e.name)).map((e) => scanXmlWellFormed(new TextDecoder().decode(e.data), { namespaces: true })).flatMap((r) => (r.ok ? [] : [r.problem ?? 'kvar'])),
];

describe('odtToDocx: radovi iz LibreOfficea', () => {
  it.each(['odjeljci', 'popisi', 'tablice'])('%s: paket je cijel, pretvorba ponovljiva, a popravak ga prima', async (name) => {
    const { docxBytes } = await odtToDocx(fixture(name)), { zip } = await otvori(docxBytes);
    expect(kvarovi(zip)).toEqual([]);
    // Negativna kontrola: ista provjera hvata paket bez dijela na koji relacija pokazuje.
    expect(kvarovi(zip.filter((e) => e.name !== 'word/styles.xml'))).not.toEqual([]);
    expect(Buffer.from((await odtToDocx(fixture(name))).docxBytes).equals(Buffer.from(docxBytes))).toBe(true);
    const zahtjevi = [{ fixerId: 'margins-fixer', ruleId: 'm', params: { top: 3, right: 3, bottom: 3, left: 3 } }] as unknown as Parameters<typeof applyFixers>[1];
    const popravak = await applyFixers(docxBytes, zahtjevi);
    expect(popravak.integrityFailure ?? null).toBeNull();
    expect(popravak.changelog.map((c) => c.fixerId)).toContain('margins-fixer');
    expect((await applyFixers(popravak.docxBytes, zahtjevi)).changelog).toEqual([]);
  });

  it('odjeljci: velicina, orijentacija, rimski i arapski brojevi, stupci, naslovnica bez zaglavlja, polje TOC', async () => {
    const { docxBytes, warnings } = await odtToDocx(fixture('odjeljci')), { xml, odlomci } = await otvori(docxBytes), doc = xml('document');
    const s = doc.match(/<w:sectPr>.*?<\/w:sectPr>/g) ?? [];
    expect(warnings).toEqual([]);
    expect(s.map((x) => `${/w:type w:val="(\w+)"/.exec(x)?.[1]} ${/w:orient/.test(x) ? 'polozeno' : 'uspravno'} ${/w:pgNumType[^>]*/.exec(x)?.[0]}`)).toEqual([
      'nextPage uspravno w:pgNumType w:fmt="decimal"/', 'nextPage uspravno w:pgNumType w:fmt="lowerRoman" w:start="1"/', 'nextPage uspravno w:pgNumType w:fmt="decimal" w:start="1"/',
      'continuous uspravno w:pgNumType w:fmt="decimal"/', 'continuous uspravno w:pgNumType w:fmt="decimal"/', 'nextPage polozeno w:pgNumType w:fmt="decimal"/', 'nextPage uspravno w:pgNumType w:fmt="decimal"/',
    ]);
    expect(s[0]).not.toMatch(/headerReference|footerReference/);
    expect(s[3]).toContain('<w:cols w:num="2"');
    expect(doc).toContain('TOC \\o &quot;1-2&quot; \\h \\z \\u');
    expect(doc).toContain('<w:hyperlink w:anchor="__RefHeading___1"');
    expect(odlomci().slice(3, 9)).toEqual([expect.any(String), 'Sadržaj', 'Pregled poglavlja', 'Uvod\t1', 'Tablični prilog\t2', 'Zaključak\t3']);
    expect(xml('footer1')).toContain(' PAGE ');
  });

  it('popisi: tekst u redoslijedu, nastavak brojenja, biljeske, konacni tekst pracenih izmjena', async () => {
    const { docxBytes, warnings } = await odtToDocx(fixture('popisi')), { xml, odlomci } = await otvori(docxBytes);
    const tekst = odlomci();
    expect(tekst.slice(0, 3)).toEqual(['Uvod', 'Prvi podebljani   crveni tekst i dalje.', 'Podnaslov']);
    expect(tekst.slice(4)).toEqual(['Prva stavka', 'Druga stavka', 'Nastavak druge stavke', 'Ugniježđena stavka', 'Treća', 'Između popisa.', 'Jedan', 'Dva', 'Dva a', 'Dva b', 'Prekid.', 'Tri, nastavljeno', 'Opet jedan', 'Zaključak', 'Vidi poveznicu i kraj.']);
    expect(tekst.join()).not.toMatch(/OBRISANO|KOMENTAR/);
    expect(warnings).toEqual([expect.stringContaining('praćene izmjene'), expect.stringContaining('Komentari')]);
    const broj = (t: string) => parseXml(xml('document')).documentElement && [...xml('document').matchAll(/<w:p>.*?<\/w:p>/g)].map((m) => m[0]).find((p) => p.includes(`>${t}<`))?.match(/w:numId w:val="(\d+)"/)?.[1];
    expect(broj('Tri, nastavljeno')).toBe(broj('Jedan'));
    expect(broj('Opet jedan')).not.toBe(broj('Jedan'));
    expect(broj('Nastavak druge stavke')).toBeUndefined();
    expect(xml('styles')).toMatch(/w:styleId="Heading1".*?<w:numId w:val="1"\/>/);
    expect(odlomci('footnotes').slice(2)).toEqual(['\tBilješka jedan, s kurzivom.', '\tDruga bilješka.']);
    expect(odlomci('endnotes').slice(2)).toEqual(['Bilješka na kraju.']);
  });

  it('tablice: spojene celije, zaglavlje, slike s opisom, natpis u okviru i polja SEQ', async () => {
    const { docxBytes, warnings } = await odtToDocx(fixture('tablice')), { zip, xml, odlomci } = await otvori(docxBytes), doc = xml('document');
    expect(warnings).toEqual([]);
    expect(doc.match(/<w:gridSpan w:val="2"\/>/g)).toHaveLength(3);
    expect(doc.match(/<w:vMerge w:val="restart"\/>/g)).toHaveLength(2);
    expect(doc.match(/<w:vMerge\/>/g)).toHaveLength(2);
    expect(doc).toContain('<w:tblHeader/>');
    expect(doc.match(/<a:blip r:embed=/g)).toHaveLength(3);
    expect(doc).toContain('descr="Plavi pravokutnik"');
    expect(zip.filter((e) => e.name.startsWith('word/media/'))).toHaveLength(1);
    expect(doc).toContain(' SEQ Tablica \\* ARABIC ');
    expect(odlomci()).toEqual(expect.arrayContaining(['Tablica 1. Spojene ćelije', 'Slika 1. Slika u okviru', 'Tekst uz sliku.  Iza slike.']));
  });
});

describe('odtToDocx: pravila ODF-a', () => {
  it('sazima razmake u izvoru, a cuva text:s, tabulator, prijelom i tvrdi razmak', async () => {
    const { odlomci } = await pretvori({ body: '<text:p>\n  a  b\n c<text:s text:c="3"/>d <text:span> e</text:span><text:tab/> f<text:line-break/>g\u00a0h</text:p>' });
    expect(odlomci()).toEqual(['a b c   d e\t f\ng h']);
  });

  it('podebljan znakovni stil u podebljanom odlomku ostaje podebljan (Word prekidace ponistava)', async () => {
    const { xml } = await pretvori({
      styles: '<style:style style:name="Jako" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="Okvir" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-weight="bold"/></style:style>',
      body: '<text:p text:style-name="Okvir"><text:span text:style-name="Jako">x</text:span></text:p><text:p><text:span text:style-name="Jako">y</text:span></text:p>',
    });
    expect(xml('document')).toContain('<w:rStyle w:val="Jako"/><w:b/><w:bCs/></w:rPr><w:t xml:space="preserve">x');
    expect(xml('document')).toContain('<w:rStyle w:val="Jako"/></w:rPr><w:t xml:space="preserve">y');
  });

  it('prored, postotna velicina i izravno oblikovanje: samo razlika prema stilu', async () => {
    const stil = (n: string, p: string, t = '') => `<style:style style:name="${n}" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties ${p}/><style:text-properties ${t}/></style:style>`;
    const { xml } = await pretvori({ auto: stil('P1', 'fo:line-height="150%"', 'fo:font-size="50%"') + stil('P2', 'fo:line-height="0.5cm"', 'fo:font-size="12pt"') + stil('P3', 'style:line-height-at-least="14pt" fo:margin-left="1cm" fo:text-indent="-1cm"'), body: ['P1', 'P2', 'P3'].map((n) => `<text:p text:style-name="${n}">${n}</text:p>`).join('') });
    const doc = xml('document');
    expect(doc).toContain('<w:spacing w:line="360" w:lineRule="auto"/>');
    expect(doc).toContain('<w:spacing w:line="283" w:lineRule="exact"/>');
    expect(doc).toContain('<w:spacing w:line="280" w:lineRule="atLeast"/><w:ind w:left="567" w:hanging="567"/>');
    expect(doc).toContain('<w:sz w:val="12"/>');
    expect(doc).toContain('<w:r><w:t xml:space="preserve">P2');
  });

  it('naslov dobiva razinu, a stil koji je samo nasljedjuje u obicnom odlomku ne', async () => {
    const { xml } = await pretvori({
      styles: '<style:style style:name="Heading_20_2" style:display-name="Heading 2" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="2"/><style:style style:name="Moj" style:family="paragraph" style:parent-style-name="Heading_20_2"/>',
      body: '<text:h text:style-name="Heading_20_2" text:outline-level="2">A</text:h><text:h text:outline-level="3">B</text:h><text:p text:style-name="Moj">C</text:p>',
    });
    expect(xml('styles')).toContain('w:styleId="Heading2"><w:name w:val="heading 2"/>');
    expect(xml('document')).toMatch(/<w:pStyle w:val="Heading2"\/><\/w:pPr>.*A<.*<w:outlineLvl w:val="2"\/>.*B<.*<w:outlineLvl w:val="9"\/>.*C</);
  });

  it('prva stranica koja se nastavlja daje titlePg; odjeljak bez zaglavlja ne nasljedjuje prethodno', async () => {
    const layout = '<style:page-layout style:name="L"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2.5cm"/></style:page-layout>';
    const m = (n: string, next: string, head: string) => `<style:master-page style:name="${n}" style:page-layout-name="L"${next && ` style:next-style-name="${next}"`}>${head && `<style:header><text:p>${head}</text:p></style:header>`}</style:master-page>`;
    const { xml } = await pretvori({
      layouts: layout, masters: m('Standard', '', 'GLAVNO') + m('Prva', 'Standard', '') + m('Prazna', '', ''),
      auto: ['Prva', 'Prazna'].map((n) => `<style:style style:name="s${n}" style:family="paragraph" style:parent-style-name="Standard" style:master-page-name="${n}"/>`).join(''),
      body: '<text:p text:style-name="sPrva">a</text:p><text:p text:style-name="sPrazna">b</text:p>',
    });
    const [a, b] = xml('document').match(/<w:sectPr>.*?<\/w:sectPr>/g) ?? [];
    expect(a).toContain('<w:titlePg/>');
    expect(a).toContain('w:left="1417"');
    expect(b).toMatch(/headerReference w:type="default" r:id="(\w+)"/);
    expect(xml('header1')).toContain('GLAVNO');
    expect(xml('header2')).not.toContain('<w:t');
  });

  it('nepoznati element ne gubi tekst, a neispravna poveznica i oznake ne kvare paket', async () => {
    const { odlomci, warnings, zip } = await pretvori({ body: '<text:cudo><text:p>Prvi</text:p></text:cudo><text:p>x <text:novo>drugi</text:novo> <text:a xlink:href="http://[">treći</text:a><text:a xlink:href="https://a.hr/x y?&amp;">četvrti</text:a></text:p>' });
    expect(odlomci()).toEqual(['Prvi', 'x drugi trećičetvrti']);
    expect(warnings.join()).toMatch(/text:cudo.*text:novo.*Neispravna poveznica/);
    expect(kvarovi(zip)).toEqual([]);
  });

  it('okvir bez zadane visine raste sa sadrzajem, okvir u okviru postaje odlomak, formula OMML', async () => {
    const okvir = (x: string) => `<draw:frame text:anchor-type="paragraph" svg:width="5cm"><draw:text-box fo:min-height="1cm">${x}</draw:text-box></draw:frame>`;
    const { xml, odlomci, warnings, zip } = await pretvori({
      body: `<text:p>p${okvir('<text:p>vanjski'.concat(okvir('<text:p>unutarnji</text:p>'), '</text:p>', '<text:p>red</text:p>'.repeat(9)))}</text:p>`
        + '<text:p><draw:frame svg:width="1cm"><draw:object><math:math xmlns:math="http://www.w3.org/1998/Math/MathML"><math:mfrac><math:mi>a</math:mi><math:mn>2</math:mn></math:mfrac></math:math></draw:object></draw:frame></text:p>',
    });
    expect(Number(/<wp:extent cx="\d+" cy="(\d+)"/.exec(xml('document'))?.[1])).toBeGreaterThan(3 * 360_000);
    expect(odlomci().slice(0, 4)).toEqual(['p', 'vanjski', 'unutarnji', 'red']);
    expect(xml('document')).toContain('<m:num><m:r><m:t xml:space="preserve">a</m:t></m:r></m:num>');
    expect(warnings.join()).toContain('Okvir s tekstom unutar okvira');
    expect(kvarovi(zip)).toEqual([]);
  });

  it('ogroman broj razmaka i ponavljanja iz atributa ne napuhuje izlaz', async () => {
    const { docxBytes, warnings } = await pretvori({ body: '<text:p>a<text:s text:c="999999999"/>b</text:p><table:table><table:table-column table:number-columns-repeated="99999999"/><table:table-row table:number-rows-repeated="99999999"><table:table-cell table:number-columns-repeated="99999999"/></table:table-row></table:table>' });
    expect(docxBytes.length).toBeLessThan(200_000);
    expect(warnings.join()).toContain('razmaka');
  });
});

describe('odtToDocx: odbijeni ulazi', () => {
  const kod = async (bytes: Uint8Array | Promise<Uint8Array>) => {
    const e = await odtToDocx(await bytes).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(OdtImportError);
    expect((e as OdtImportError).message).toMatch(/dokument|datoteka/i);
    return (e as OdtImportError).code;
  };
  const p = '<text:p>a</text:p>';

  it('nije ODT', async () => {
    expect(await kod(enc('obican tekst'))).toBe('nije-odt');
    expect(await kod(new Uint8Array())).toBe('nije-odt');
    expect(await kod(buildDocxBytes({ paragraphs: [{ text: 'a' }] }))).toBe('nije-odt');
    expect(await kod(odt({ body: p, mime: 'application/vnd.oasis.opendocument.spreadsheet' }))).toBe('nije-odt');
  });
  it('sifriran', async () => {
    expect(await kod(odt({ body: p, manifest: '<manifest:file-entry><manifest:encryption-data/></manifest:file-entry>' }))).toBe('sifriran');
    expect(await kod(odt({ body: p, manifest: '<manifest:file-entry/>' }).then((b) => b.slice(0, 40)))).not.toBe('sifriran');
  });
  it('ostecen', async () => {
    const dobar = await odt({ body: p }), los = dobar.slice();
    los[60] ^= 0xff;
    expect(await kod(los)).toBe('ostecen');
    expect(await kod(dobar.slice(0, dobar.length - 30))).toBe('ostecen');
    expect(await kod(odt({ body: '<text:p>nezatvoreno' }))).toBe('ostecen');
  });
  it('prevelik: dubina, a dubina tik ispod granice prolazi', async () => {
    const duboko = (n: number) => odt({ body: `<text:p>${'<text:span>'.repeat(n)}a${'</text:span>'.repeat(n)}</text:p>` });
    expect(await kod(duboko(MAX_DEPTH))).toBe('prevelik');
    expect((await otvori((await odtToDocx(await duboko(MAX_DEPTH - 10))).docxBytes)).odlomci()).toEqual(['a']);
  });
  it('prevelik: zip bomba', async () => {
    expect(await kod(odt({ body: `<text:p>${' '.repeat(65 * 1024 * 1024)}</text:p>` }))).toBe('prevelik');
  }, 60_000);
});
