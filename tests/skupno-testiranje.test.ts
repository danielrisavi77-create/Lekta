// @vitest-environment node
/** Skupno testiranje radova: pravi procesi nad sintetickim ulazom, pa ciste mjere i zbirna tablica. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mjereDokumenta, oznakaRada, promjenaMargina, zbirno, znakoviPretvorbe } from '../scripts/skupno-testiranje-core.mjs';
import { buildDocx, zipStore, type ZipFileSpec } from './helpers/docx-builder';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEKST = 'Tajnovita recenica o ustavnom sudu';
const PROFIL = 'fpzg-doktorski-politologija'; // propisuje margine, za razliku od diplomskog
let radni = '';

function pokreni(ulaz: string, izlaz: string, ...dodatno: string[]) {
  return spawnSync(process.execPath, [join(ROOT, 'node_modules/vite-node/dist/cli.mjs'), join(ROOT, 'scripts/skupno-testiranje.mts'),
    '--ulaz', ulaz, '--izlaz', izlaz, '--profil', PROFIL, ...dodatno], { cwd: ROOT, encoding: 'utf8' });
}
const rad = (tekst: string, dodatak: ZipFileSpec[] = []) => buildDocx({
  marginsCm: { top: 1, right: 1, bottom: 1, left: 1 },
  // Profil propisuje i vlastite margine naslovnice, pa se tijelo popravlja samo uz naslovnicu u svom odjeljku.
  paragraphs: [...['Fakultet političkih znanosti', 'Naslov rada', 'DOKTORSKI RAD'].map((redak) => ({ text: redak, jc: 'center' as const })),
    { text: 'Zagreb, 2026.', jc: 'center' as const, section: { marginsCm: { top: 3, right: 3, bottom: 3, left: 3 } } },
    { text: 'Uvod', styleId: 'Heading1' }, ...Array.from({ length: 30 }, (_, i) => ({ text: `${tekst} ${i}.`, font: 'Arial', sizePt: 10 }))],
}, dodatak);

beforeAll(() => { radni = mkdtempSync(join(tmpdir(), 'skupno-test-')); });
afterAll(() => rmSync(radni, { recursive: true, force: true }));

describe('skupno testiranje: cijeli tok', () => {
  it('obradi docx, pdf i zip, nastavi nakon neispravne datoteke i ne otkrije ime ni tekst', () => {
    const ulaz = join(radni, 'ulaz');
    const izlaz = join(radni, 'izlaz');
    mkdirSync(join(ulaz, 'podmapa'), { recursive: true });
    writeFileSync(join(ulaz, 'Horvat-Ana-diplomski.docx'), rad(TEKST));
    writeFileSync(join(ulaz, 'Horvat-Ana-neispravan.docx'), 'nije zip');
    writeFileSync(join(ulaz, '~$rvat-Ana.docx'), 'Wordova zakljucana datoteka');
    writeFileSync(join(ulaz, 'podmapa', 'Horvat-Ana.pdf'), readFileSync(join(ROOT, 'tests/fixtures/pdf/libreoffice.pdf')));
    writeFileSync(join(ulaz, 'radovi.zip'), zipStore([
      { name: '../../Horvat-Ana-kopija.docx', data: rad(TEKST) },
      { name: 'Horvat-Ana-pretvoren.docx', data: rad(`${TEKST} drugi`, [{
        name: 'docProps/custom.xml',
        data: new TextEncoder().encode('<Properties><property fmtid="x" pid="2" name="Converter"><vt:lpwstr>Horvat Ana</vt:lpwstr></property></Properties>'),
      }]) },
    ]));

    const r = pokreni(ulaz, izlaz);
    expect(r.status, r.stderr).toBe(1);

    const json = readFileSync(join(izlaz, 'izvjestaj.json'), 'utf8');
    const md = readFileSync(join(izlaz, 'izvjestaj.md'), 'utf8');
    const { radovi, zbroj } = JSON.parse(json);
    const poIzvoru = (izvor: string) => radovi.find((x: { izvor: string; greska?: string }) => x.izvor === izvor && !x.greska);
    expect(zbroj).toMatchObject({ radova: 4, obradeno: 3, izvorniDocx: 1, izPdfa: 2, sGreskom: 1 });
    expect(zbroj.padovi).toContainEqual({ razlog: 'greska:neispravan-paket', radova: 1 });
    expect(poIzvoru('docx')).toMatchObject({
      oblikovanjeMjerodavno: true, tekst: 'none', drugiProlazBezPromjene: true, sekcijaPrije: 2, sekcijaPoslije: 2, sekcijaPromijenjenihMargina: 1, padovi: [],
    });
    expect(poIzvoru('docx').nalazi).toContain('page.margins');
    expect(poIzvoru('docx').ocjenaPoslije).toBeGreaterThan(poIzvoru('docx').ocjenaPrije);
    expect(poIzvoru('pdf').oblikovanjeMjerodavno).toBe(false);
    expect(poIzvoru('docx-iz-pdfa')).toMatchObject({ oblikovanjeMjerodavno: false, znakoviPretvorbe: ['Converter'] });

    for (const javno of [json, md, r.stdout]) {
      expect(javno).not.toMatch(/Horvat|Ana\b|podmapa/);
      expect(javno).not.toContain('Tajnovita');
    }
    const mapaPutanja = join(izlaz, 'privatno', 'mapa.json');
    const mapa = JSON.parse(readFileSync(mapaPutanja, 'utf8'));
    expect(mapa.radovi[poIzvoru('docx').id].datoteke).toHaveLength(2); // isti rad u direktoriju i u zipu
    if (process.platform !== 'win32') expect(statSync(mapaPutanja).mode & 0o777).toBe(0o600);
    expect(readdirSync(izlaz).sort()).toEqual(['izvjestaj.json', 'izvjestaj.md', 'privatno']);
  }, 180_000);

  it('prekida rad koji prekoraci vremensko ogranicenje i svejedno pise izvjestaj', () => {
    const ulaz = join(radni, 'spor.docx');
    writeFileSync(ulaz, rad(TEKST));
    const r = pokreni(ulaz, join(radni, 'izlaz-spor'), '--istek', '0.05');
    expect(r.status, r.stderr).toBe(1);
    expect(JSON.parse(readFileSync(join(radni, 'izlaz-spor', 'izvjestaj.json'), 'utf8')).zbroj.padovi).toEqual([{ razlog: 'greska:istek-vremena', radova: 1 }]);
  }, 60_000);

  it('odbija izlaz u repozitoriju i ne stvara nista', () => {
    const ulaz = join(radni, 'jedan.docx');
    writeFileSync(ulaz, rad(TEKST));
    const izlaz = join(ROOT, 'docs', 'skupno-testiranje-izlaz-koji-ne-smije-nastati');
    expect(pokreni(ulaz, izlaz).status).toBe(3);
    expect(existsSync(izlaz)).toBe(false);
  }, 60_000);
});

describe('skupno testiranje: mjere', () => {
  const sekt = (lijevo: number) => `<w:sectPr><w:pgMar w:top="1" w:right="2" w:bottom="3" w:left="${lijevo}"/></w:sectPr>`;

  it('broji zive sekcije i prazne odlomke, a ne povijest izmjena, slike ni polja', () => {
    const xml = `<w:body><w:p/><w:p><w:pPr><w:jc w:val="left"/></w:pPr></w:p><w:p><w:r><w:t> </w:t></w:r></w:p>`
      + `<w:p><w:r><w:drawing/></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:r><w:t>a</w:t></w:r></w:p>`
      + `<w:p><w:pPr>${sekt(4)}</w:pPr></w:p>${sekt(5).replace('</w:sectPr>', `<w:sectPrChange w:id="1">${sekt(9)}</w:sectPrChange></w:sectPr>`)}</w:body>`;
    expect(mjereDokumenta(xml)).toEqual({ sekcija: 2, margine: ['1/2/3/4', '1/2/3/5'], praznih: 3 });
    expect(promjenaMargina(['a', 'b'], ['a', 'c'])).toBe(1);
    expect(promjenaMargina(['a', 'b'], ['a'])).toBeNull();
  });

  it('pretvoreni dokument prepoznaje po svojstvu ili stotinama sekcija, a obican ne', () => {
    const custom = (ime: string) => ({ 'docProps/custom.xml': `<Properties><property pid="2" name="${ime}"/></Properties>` });
    expect(znakoviPretvorbe(custom('Producer'))).toEqual(['Producer']);
    expect(znakoviPretvorbe({ 'word/document.xml': sekt(1).repeat(100) })).toEqual(['sekcija>=100']);
    expect(znakoviPretvorbe({ 'word/document.xml': sekt(1).repeat(99), ...custom('Mentor') })).toEqual([]);
  });

  it('oznaka ovisi o soli, a zbroj odvaja radove iz PDF-a', () => {
    const b = new Uint8Array([1, 2, 3]);
    expect(oznakaRada(b, 'a')).toBe(oznakaRada(b, 'a'));
    expect(oznakaRada(b, 'a')).not.toBe(oznakaRada(b, 'b'));
    const red = (oblikovanjeMjerodavno: boolean, nalazi: string[], padovi: string[] = []) => ({ oblikovanjeMjerodavno, nalazi, padovi });
    expect(zbirno([red(true, ['x']), red(true, ['x', 'y'], ['regresija:x']), red(false, ['z', 'y']), { greska: 'pdf-sken' }])).toMatchObject({
      radova: 4, obradeno: 3, sPadom: 1, sGreskom: 1,
      nalazi: [{ id: 'x', izvorniDocx: 2, izPdfa: 0 }, { id: 'y', izvorniDocx: 1, izPdfa: 1 }, { id: 'z', izvorniDocx: 0, izPdfa: 1 }],
      padovi: [{ razlog: 'greska:pdf-sken', radova: 1 }, { razlog: 'regresija:x', radova: 1 }],
    });
  });
});
