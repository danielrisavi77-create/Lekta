// @vitest-environment node
/**
 * FOI (predložak iz studenoga 2026.), FERIT (Upute uz Pravilnik iz 2024.) i ERF (upute za sažetak).
 * Rad po novim uputama ne smije izgubiti bod oblikovanja, a svako odstupanje mora. Tekst radova je
 * izmišljen; FOI predložak je službena datoteka iz data/sources.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { readZip, writeZip } from '../src/repair/zip-codec';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const RECENICA = 'Ovo je izmišljena rečenica o izmišljenom postupku i njegovu ishodu. '.repeat(6);
const check = (r: any, title: string) => r.checks.find((c: any) => c.title === title);
const punBod = (r: any, title: string) => {
  expect(check(r, title), title).toBeDefined();
  expect(check(r, title).max, title).toBeGreaterThan(0);
  expect(check(r, title).earned, title).toBe(check(r, title).max);
};

type Oblik = { font?: string; pt?: number; line?: number; jc?: ParaSpec['jc']; naslovPt?: number; kljucne?: number; engleski?: boolean; desna?: number; broj?: boolean };
async function analiza(profileId: string, o: Oblik) {
  const stil = { font: o.font ?? 'Times New Roman', sizePt: o.pt ?? 12 };
  const p = (text: string): ParaSpec => ({ text, ...stil, jc: o.jc ?? 'both', spacingLine: o.line ?? 360 });
  const h = (text: string): ParaSpec => ({ text, font: stil.font, sizePt: o.naslovPt ?? 14, bold: true, styleId: 'Heading1' });
  const rijeci = (n: string) => Array.from({ length: o.kljucne ?? 5 }, (_, i) => `${n}${'abcdefghijkl'[i]}`).join(', ');
  const paragraphs: ParaSpec[] = [
    h('SAŽETAK'), p(RECENICA), p(`Ključne riječi: ${rijeci('pojam')}`),
    ...(o.engleski === false ? [] : [h('ABSTRACT'), p('This is an invented sentence about an invented procedure. '.repeat(6)), p(`Keywords: ${rijeci('term')}`)]),
    h('1. UVOD'), ...Array(12).fill(p(RECENICA)), h('2. ZAKLJUČAK'), p(RECENICA),
    h('LITERATURA'), p('[1] I. Prezime, Izmišljena knjiga, Naklada, Zagreb, 2020.'),
  ];
  return analyzeFixture(buildDocxFile({
    paragraphs, marginsCm: { top: 2.5, right: o.desna ?? 2.5, bottom: 2.5, left: 2.5 },
    ...(o.broj === false ? {} : { footer: { page: true, align: 'right' as const } }),
  }, 'izmisljeno.docx'), { profileId }) as Promise<any>;
}

const TIJELO = ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta'];
const NASLOVI = 'Oblikovanje naslova po razinama';

/** Službeni FOI predložak u koji su dodani izmišljeni odlomci, oblikovani kao njegovo tijelo. */
async function radUFoiPredlosku() {
  const dijelovi = await readZip(new Uint8Array(readFileSync('data/sources/foi/foi-predlozak-zavrsni-diplomski-2026.docx')));
  const glavni = dijelovi.find((d) => d.name === 'word/document.xml')!;
  const xml = new TextDecoder().decode(glavni.data);
  const kraj = xml.lastIndexOf('<w:sectPr');
  const rPr = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr>';
  const odlomci = `<w:p><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/><w:ind w:firstLine="709"/><w:jc w:val="both"/></w:pPr><w:r>${rPr}<w:t>${RECENICA}</w:t></w:r></w:p>`.repeat(20);
  glavni.data = new TextEncoder().encode(xml.slice(0, kraj) + odlomci + xml.slice(kraj));
  return new File([await writeZip(dijelovi) as BlobPart], 'predlozak.docx');
}

describe.each(['foi-zavrsni', 'foi-diplomski'])('FOI predložak 2026: %s', (id) => {
  const PO_UPUTI: Oblik = { font: 'Arial', pt: 11, naslovPt: 18 };

  it('rad pisan u službenom predlošku ne gubi bodove oblikovanja', async () => {
    const r = await analyzeFixture(await radUFoiPredlosku(), { profileId: id }) as any;
    for (const t of [...TIJELO, NASLOVI, 'Brojevi stranica']) punBod(r, t);
  });

  it('jednako oblikovan rad izvan predloška dobiva sve bodove', async () => {
    const r = await analiza(id, PO_UPUTI);
    for (const t of [...TIJELO, NASLOVI]) punBod(r, t);
  });

  it.each<[string, Oblik]>([
    ['Dominantni font', { font: 'Times New Roman' }],
    ['Veličina osnovnog teksta', { pt: 12 }],
    ['Prored osnovnog teksta', { line: 240 }],
    [NASLOVI, { naslovPt: 12 }],
  ])('%s: odstupanje gubi bodove (Times New Roman 12 bila je pogrešna stara vrijednost)', async (naslov, oblik) => {
    const c = check(await analiza(id, { ...PO_UPUTI, ...oblik }), naslov);
    expect(c.earned).toBeLessThan(c.max);
  });
});

describe.each(['foi-zavrsni', 'foi-diplomski'])('FOI poravnanje je savjet: %s', (id) => {
  it('lijevo poravnat rad ne gubi bodove, jer izvor poravnanje ne propisuje rečenicom', async () => {
    const o: Oblik = { font: 'Arial', pt: 11, naslovPt: 18 };
    const obostrano = await analiza(id, o), lijevo = await analiza(id, { ...o, jc: 'left' });
    expect(check(lijevo, 'Poravnanje osnovnog teksta').max).toBe(0);
    expect(lijevo.score).toBe(obostrano.score);
  });
});

describe.each(['ferit-zavrsni', 'ferit-diplomski'])('FERIT Upute 2024: %s', (id) => {
  const PO_UPUTI: Oblik = { desna: 2 };

  it('rad po Uputama dobiva sve bodove oblikovanja', async () => {
    const r = await analiza(id, PO_UPUTI);
    for (const t of [...TIJELO, 'Margine dokumenta', NASLOVI, 'Brojevi stranica', 'Ključne riječi u samom radu', 'Sažeci u samom radu']) punBod(r, t);
  });

  it('životopis više nije obvezni dio', async () => {
    expect(JSON.stringify((await analiza(id, PO_UPUTI)).checks)).not.toMatch(/životopis|zivotopis/i);
  });

  it.each<[string, Oblik]>([
    ['Dominantni font', { font: 'Arial' }],
    ['Margine dokumenta', { desna: 1.2 }],
    [NASLOVI, { naslovPt: 18 }],
    ['Brojevi stranica', { broj: false }],
    ['Ključne riječi u samom radu', { kljucne: 8 }],
  ])('%s: odstupanje gubi bodove', async (naslov, oblik) => {
    const c = check(await analiza(id, { ...PO_UPUTI, ...oblik }), naslov);
    expect(c.earned).toBeLessThan(c.max);
  });
});

/** Granicu od 2500 znakova motor zasad ne mjeri, pa je ovaj test ne tvrdi. */
describe('ERF upute za sažetak', () => {
  it('sažetak i 5 ključnih riječi na dva jezika nose sve bodove', async () => {
    const r = await analiza('erf-diplomski', {});
    punBod(r, 'Ključne riječi u samom radu');
    punBod(r, 'Sažeci u samom radu');
  });

  it.each<[string, Oblik]>([
    ['Sažeci u samom radu', { engleski: false }],
    ['Ključne riječi u samom radu', { kljucne: 8 }],
  ])('%s: odstupanje gubi bodove', async (naslov, oblik) => {
    const c = check(await analiza('erf-diplomski', oblik), naslov);
    expect(c.earned).toBeLessThan(c.max);
  });
});
