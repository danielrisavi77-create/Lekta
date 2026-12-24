// @vitest-environment node
/**
 * FSB: oblikovanje iz obveznog predloška (završni i diplomski, 2026). Bodovano je samo ono što stil
 * TEKST zadaje jednako u oba predloška. Tekst radova je izmišljen; predložak je službena datoteka.
 * Rad pisan u samom predlošku ne smije izgubiti nijedan bod oblikovanja: zato margine nisu bodovane.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { readZip, writeZip } from '../src/repair/zip-codec';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const BODOVANO = ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta', 'Poravnanje osnovnog teksta'];
const RECENICA = 'Ovo je izmišljena rečenica o izmišljenom ležaju i njegovu opterećenju. '.repeat(6);
const check = (r: any, title: string) => r.checks.find((c: any) => c.title === title);

type Oblik = { font?: string; sizePt?: number; spacingLine?: number; jc?: string };
async function analiza(profileId: string, o: Oblik = {}) {
  const stil = { font: o.font ?? 'Times New Roman', sizePt: o.sizePt ?? 12 };
  const tijelo: ParaSpec = { text: RECENICA, ...stil, jc: o.jc ?? 'both', spacingLine: o.spacingLine ?? 360 };
  const naslov = (text: string): ParaSpec => ({ text, ...stil, styleId: 'Heading1' });
  return analyzeFixture(buildDocxFile({
    paragraphs: [naslov('1. Uvod'), ...Array(12).fill(tijelo), naslov('2. Zaključak'), ...Array(4).fill(tijelo)],
    marginsCm: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 },
  }, 'izmisljeno.docx'), { profileId }) as Promise<any>;
}

/** Službeni predložak s 20 izmišljenih odlomaka u stilu TEKST, bez ijednog izravnog oblikovanja. */
async function radUPredlosku(vrsta: string) {
  const dijelovi = await readZip(new Uint8Array(readFileSync(`data/sources/fsb/fsb-predlozak-${vrsta}-2026.docx`)));
  const glavni = dijelovi.find((d) => d.name === 'word/document.xml')!;
  const xml = new TextDecoder().decode(glavni.data);
  const kraj = xml.lastIndexOf('<w:sectPr');
  const odlomci = `<w:p><w:pPr><w:pStyle w:val="TEKST"/></w:pPr><w:r><w:t>${RECENICA}</w:t></w:r></w:p>`.repeat(20);
  glavni.data = new TextEncoder().encode(xml.slice(0, kraj) + odlomci + xml.slice(kraj));
  return new File([await writeZip(dijelovi) as BlobPart], 'predlozak.docx');
}

describe.each(['zavrsni', 'diplomski'])('FSB predložak 2026: %s', (vrsta) => {
  const id = `fsb-${vrsta}`;

  it('rad pisan u službenom predlošku ne gubi bodove oblikovanja', async () => {
    const r = await analyzeFixture(await radUPredlosku(vrsta), { profileId: id }) as any;
    for (const t of BODOVANO) {
      expect(check(r, t).max, t).toBeGreaterThan(0);
      expect(check(r, t).earned, t).toBe(check(r, t).max);
    }
    expect(check(r, 'Margine dokumenta').max).toBe(0);
  });

  it('jednako oblikovan rad izvan predloška dobiva sve bodove', async () => {
    const r = await analiza(id);
    for (const t of BODOVANO) expect(check(r, t).earned, t).toBe(check(r, t).max);
  });

  it.each<[string, Oblik]>([
    ['Dominantni font', { font: 'Arial' }],
    ['Veličina osnovnog teksta', { sizePt: 11 }],
    ['Prored osnovnog teksta', { spacingLine: 240 }],
    ['Poravnanje osnovnog teksta', { jc: 'left' }],
  ])('%s: odstupanje od predloška gubi bodove', async (naslov, oblik) => {
    const c = check(await analiza(id, oblik), naslov);
    expect(c.earned).toBeLessThan(c.max);
  });
});
