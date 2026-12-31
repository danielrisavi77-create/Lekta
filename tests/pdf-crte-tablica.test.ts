/**
 * Crte tablica pri uvozu PDF-a. Svaki je PDF izmisljen i slozen ovdje, a ide cijelim putem: pdf.js, raspored, paket.
 * Rub celije nastaje samo ondje gdje PDF ima vidljivu crtu, pa uz svaki oblik stoji i isti rad bez nje.
 */
import { describe, expect, it } from 'vitest';
import { pdfToDocx } from '../src/import/pdf';
import { checkPackageStructure, inspectDocxParts } from '../src/repair/package-integrity';
import { readZip } from '../src/repair/zip-codec';

const VISINA = 842;
const tekst = (t: string, x: number, y: number, s = 10): string => `BT /F1 ${s} Tf ${x} ${VISINA - y} Td (${t}) Tj ET\n`;
/** Crta potezom; `v` i `o` su vodoravna i okomita. */
const crta = (x0: number, y0: number, x1: number, y1: number): string => `${x0} ${VISINA - y0} m ${x1} ${VISINA - y1} l S\n`;
const v = (y: number, x0 = 70, x1 = 300): string => crta(x0, y, x1, y);
const o = (x: number, y0: number, y1: number): string => crta(x, y0, x, y1);
const bijelo = (crte: string): string => `q 1 1 1 RG 1 g ${crte} Q\n`;
const proza = (od: number): string => Array.from({ length: 10 }, (_v, i) => tekst('promet gradova opisuje razvoj usluga izvan sredista mjesta nakon obnove', 70, od + i * 20, 12)).join('');

function pdf(...stranice: string[]): Uint8Array {
  const n = stranice.length;
  const objekti = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${n} /Kids [${stranice.map((_s, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>',
    ...stranice.flatMap((s, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${VISINA}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${s.length} >>\nstream\n${s}\nendstream`,
    ]),
  ];
  let t = '%PDF-1.4\n';
  const mjesta = objekti.map((q, i) => { const m = t.length; t += `${i + 1} 0 obj\n${q}\nendobj\n`; return m; });
  const xref = t.length;
  t += `xref\n0 ${objekti.length + 1}\n0000000000 65535 f \n${mjesta.map((m) => `${String(m).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objekti.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(t);
}

const document = async (...stranice: string[]): Promise<string> => {
  const paket = await readZip((await pdfToDocx(pdf(proza(100) + proza(340), ...stranice))).docxBytes);
  expect(checkPackageStructure(paket)).toEqual([]);
  expect(inspectDocxParts(paket).filter((p) => !p.ok)).toEqual([]);
  return new TextDecoder().decode(paket.find((d) => d.name === 'word/document.xml')?.data);
};
const SLOVA: [string, string][] = [['top', 'G'], ['left', 'L'], ['bottom', 'D'], ['right', 'R']];
/** Redovi svih tablica: "tekst:GLDR" po celiji; slovo znaci da celija ima taj rub. */
const rubovi = (xml: string): string[][] => [...xml.matchAll(/<w:tr>.*?<\/w:tr>/gs)].map(([tr]) => [...tr.matchAll(/<w:tc>.*?<\/w:tc>/gs)].map(([tc]) => {
  const t = [...tc.matchAll(/<w:t [^>]*>([^<]*)</g)].map((m) => m[1]).join('');
  const b = /<w:tcBorders>(.*?)<\/w:tcBorders>/s.exec(tc)?.[1] ?? '';
  return `${t}:${SLOVA.map(([ime, s]) => (b.includes(`<w:${ime} w:val="single"`) ? s : '')).join('')}`;
}));
const tablice = async (...stranice: string[]): Promise<string[][]> => rubovi(await document(...stranice));

const dvaPuta = (y: number, r: [string, string][]): string => r.map(([a, b], i) => (a && tekst(a, 75, y + 14 + i * 20)) + (b && tekst(b, 185, y + 14 + i * 20))).join('');
const mreza = (y: number, redova: number): string => Array.from({ length: redova + 1 }, (_v, i) => v(y + i * 20)).join('') + [70, 180, 300].map((x) => o(x, y, y + redova * 20)).join('');
const DVA: [string, string][] = [['Grad', '12'], ['Selo', '34']];

describe('crte tablica iz PDF-a', () => {
  it('puna mreza ima sve rubove, a rub koji u PDF-u nedostaje nema ga ni u Wordu', async () => {
    expect(await tablice(mreza(100, 2) + dvaPuta(100, DVA) + proza(300))).toEqual([['Grad:GLDR', '12:GLDR'], ['Selo:GLDR', '34:GLDR']]);
    const ostalo = dvaPuta(100, DVA) + proza(300);
    expect(await tablice(v(100) + v(120) + v(140) + o(180, 100, 140) + ostalo)).toEqual([['Grad:GDR', '12:GLD'], ['Selo:GDR', '34:GLD']]);
    // Bez crte izmedju celija drugog reda i ispod prve od njih: podrucje nije zatvoreno, pa nije ni spojeno.
    expect(await tablice(v(100) + v(120) + v(140, 180) + o(70, 100, 140) + o(180, 100, 120) + o(300, 100, 140) + ostalo))
      .toEqual([['Grad:GLDR', '12:GLDR'], ['Selo:GL', '34:GDR']]);
  });

  it('spojene celije nose rub cijelog podrucja', async () => {
    const crte = v(100) + v(120) + v(140, 180) + v(160) + o(70, 100, 160) + o(180, 120, 160) + o(300, 100, 160);
    const xml = await document(crte + dvaPuta(100, [['Naslov', ''], ['Grad', '12'], ['', '34']]) + proza(300));
    expect(rubovi(xml)).toEqual([['Naslov:GLDR'], ['Grad:GLDR', '12:GLDR'], [':GLDR', '34:GLDR']]);
    // Redoslijed djece iz sheme: sirina, spoj, rubovi.
    expect(xml).toMatch(/<w:tcW [^>]*\/><w:gridSpan w:val="2"\/><w:tcBorders><w:top [^>]*\/><w:left [^>]*\/><w:bottom [^>]*\/><w:right [^>]*\/><\/w:tcBorders><\/w:tcPr>/);
    expect(xml).toMatch(/<w:vMerge\/><w:tcBorders>/);
  });

  it('tri vodoravne crte ostaju tri, a djelomicna crta stoji samo ispod svojih stupaca', async () => {
    const red = (y: number, ...c: string[]): string => c.map((t, i) => tekst(t, 75 + i * 80, y)).join('');
    const tijelo = red(114, 'Oznaka', 'Broj', 'Udio') + red(134, 'Sisak', '12', '40') + red(154, 'Zadar', '18', '60');
    const tri = v(100) + v(120) + v(160);
    expect(await tablice(tri + tijelo + proza(300))).toEqual([['Oznaka:GD', 'Broj:GD', 'Udio:GD'], ['Sisak:G', '12:G', '40:G'], ['Zadar:D', '18:D', '60:D']]);
    expect((await tablice(tri + v(140, 145, 210) + tijelo + proza(300)))[1]).toEqual(['Sisak:G', '12:GD', '40:G']);
    // Podcrtana rijec nije crta tablice.
    expect((await tablice(tri + v(135.2, 75, 96) + tijelo + proza(300)))[1]).toEqual(['Sisak:G', '12:G', '40:G']);
  });

  it('bijele crte sluze prepoznavanju tablice, ali se ne crtaju', async () => {
    const tekstovi = dvaPuta(100, DVA) + proza(300);
    const bez = await document(bijelo(mreza(100, 2)) + tekstovi);
    expect(rubovi(bez)).toEqual([['Grad:', '12:'], ['Selo:', '34:']]);
    expect(bez).not.toContain('Borders');
    expect(await tablice(bijelo(mreza(100, 2)) + v(100) + tekstovi)).toEqual([['Grad:G', '12:G'], ['Selo:', '34:']]);
    // Tanak ispunjen pravokutnik je crta kao i potez, i kod njega vrijedi njegova boja.
    const ispuna = (y: number): string => `70 ${VISINA - y} 230 0.5 re f\n`;
    const okvir = bijelo(mreza(100, 2));
    expect(await tablice(okvir + ispuna(140) + tekstovi)).toEqual([['Grad:', '12:'], ['Selo:D', '34:D']]);
    expect(await tablice(okvir + bijelo(ispuna(140)) + tekstovi)).toEqual([['Grad:', '12:'], ['Selo:', '34:']]);
  });

  it('nastavak preko stranice: rub stranice ne crta novu crtu usred tablice, a mreza je ima', async () => {
    const pet = (y: number, ...r: string[]): string => r.map((t, i) => tekst(t, 75, y + i * 20) + tekst(`${i + 3}1`, 155, y + i * 20) + tekst(`${i + 3}2`, 235, y + i * 20)).join('');
    const tri = (y: number, redova: number): string => v(y) + v(y + 20) + v(y + 20 + redova * 20) + tekst('Ime', 75, y + 14) + tekst('Broj', 155, y + 14) + tekst('Udio', 235, y + 14);
    const otvorena = await tablice(proza(100) + tri(700, 3) + pet(734, 'Sisak', 'Zadar', 'Split'), tri(80, 3) + pet(114, 'Osijek', 'Pula', 'Rijeka') + proza(300));
    expect(otvorena.map((r) => r[0])).toEqual(['Ime:GD', 'Sisak:G', 'Zadar:', 'Split:', 'Osijek:', 'Pula:', 'Rijeka:D']);
    const puna = await tablice(proza(100) + mreza(700, 3) + dvaPuta(700, [['Pojam', 'Opis'], ...DVA]), mreza(80, 2) + dvaPuta(80, [['Pojam', 'Opis'], ['Otok', '56']]) + proza(300));
    expect(puna).toEqual([['Pojam:GLDR', 'Opis:GLDR'], ['Grad:GLDR', '12:GLDR'], ['Selo:GLDR', '34:GLDR'], ['Otok:GLDR', '56:GLDR']]);
  });

  it('red koji uvoz dijeli po osnovicama dobiva crtu samo oko cijelog reda', async () => {
    const crte = v(100) + v(120) + v(160) + [70, 150, 220, 300].map((x) => o(x, 100, 160)).join('');
    const red = (y: number, ...c: string[]): string => c.map((t, i) => tekst(t, [75, 155, 225][i], y)).join('');
    expect(await tablice(crte + red(114, 'Izvor', 'F', 'p') + red(134, 'Medju', '1,2', '0,5') + red(148, 'Unutar', '3,4', '0,6') + proza(300)))
      .toEqual([['Izvor:GLDR', 'F:GLDR', 'p:GLDR'], ['Medju:GLR', '1,2:GLR', '0,5:GLR'], ['Unutar:LDR', '3,4:LDR', '0,6:LDR']]);
  });
});
