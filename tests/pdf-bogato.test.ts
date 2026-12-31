/**
 * Slike, popisi, tablice i dugacke adrese pri uvozu PDF-a, na izmisljenom radu `bogato.pdf` (LibreOffice, 12 pt,
 * prored 1,5, rubovi 2,5 cm). Rad ima JPEG, prozirni PNG i izrezanu sliku, natuknice i brojeve, tablicu s celijama u
 * vise redaka, tablicu preko dvije stranice s ponovljenim zaglavljem te adresu prelomljenu usred rijeci.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { procitajPdf } from '../src/import/pdf/citac';
import { sloziRad, type Element, type Rad } from '../src/import/pdf/raspored';

const put = (ime: string): string => join(__dirname, 'fixtures', 'pdf', ime);
const bogato = (): Uint8Array => new Uint8Array(readFileSync(put('bogato.pdf')));
const slozen = async (): Promise<Rad> => sloziRad(await procitajPdf(bogato()));
const opis = (e: Element): string => {
  if (e.vrsta === 't') return e.tablica.redovi.map((r) => `t|${r.join('|')}`).join('\n');
  if (e.vrsta === 's') return `s|${Math.round(e.w)}x${Math.round(e.h)}`;
  return `p|${e.naslov}|${e.poravnanje}|${e.tekst}`;
};

describe('bogat rad iz PDF-a', () => {
  it('zlatni zapis cijelog rada', async () => {
    const zlatni = JSON.parse(readFileSync(put('bogato.golden.json'), 'utf8')) as string[];
    expect(zlatni.length).toBeGreaterThan(40);
    expect((await slozen()).elementi.flatMap((e) => opis(e).split('\n'))).toEqual(zlatni);
  });
});
