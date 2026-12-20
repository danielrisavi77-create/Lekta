/**
 * Narativni citat s vise autora (2026-12-20, test engina nad Katedrinim izvozom FPZG diplomskog).
 * "Mrakovcic, Boneta i Ivkovic (2019: 25)" se citao kao autor "Boneta" jer je match poceo tek na
 * predzadnjem prezimenu. Niz daje PRVOG autora. Prvi blok biljezi zateceno ponasanje (zeleno i prije popravka).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractCitations, extractReferences } from '../src/citations/author-year';

const nar = (t: string) =>
  extractCitations([{ text: t }])
    .filter((c: { kind: string }) => c.kind === 'narrative')
    .map((c: { author: string; year: string }) => `${c.author}|${c.year}`);

describe('narativni citat: zatecena ponasanja (golden)', () => {
  it('jedan autor', () => expect(nar('Horvat (2019) tvrdi.')).toEqual(['Horvat|2019']));
  it('dva autora daju prvog', () => expect(nar('Prema tome Boyd i Ellison (2007) navode.')).toEqual(['Boyd|2007']));
  it('puno ime ostaje prezime', () => expect(nar('Ivan Horvat (2019) tvrdi.')).toEqual(['Horvat|2019']));
  it('i sur. i et al.', () => {
    expect(nar('Kovac i sur. (2020) navode.')).toEqual(['Kovac|2020']);
    expect(nar('Smith et al. (2018) navode.')).toEqual(['Smith|2018']);
  });
  it('lokator iza godine', () => expect(nar('Kumar (2022, str. 14) navodi.')).toEqual(['Kumar|2022']));
});

describe('narativni citat: tri i vise autora', () => {
  it.each([
    ['Mrakovčić, Boneta i Ivković (2019: 25) pišu.', 'Mrakovčić|2019'],
    ['Ellison, Steinfield i Lampe (2007) navode.', 'Ellison|2007'],
    ['Iqbal, Hussain i Iqbal (2022) navode.', 'Iqbal|2022'],
    ['Kao što kaže Horvat, Ivić i Marić (2019) tvrdi.', 'Horvat|2019'],
    ['Smith, Jones, Brown and Lee (2015) argue.', 'Smith|2015'],
    ['Horvat, Ivić, & Marić (2019) tvrde.', 'Horvat|2019'],
  ])('%s', (t, expected) => expect(nar(t)).toEqual([expected]));

  it('negativna kontrola: "kaže" i drugi dijelovi niza nisu autori', () => {
    const authors = nar('Kao što kaže Horvat, Ivić i Marić (2019) tvrdi.').map((x) => x.split('|')[0]);
    expect(authors).not.toContain('kaže');
    expect(authors).not.toContain('Kaže');
    expect(authors).not.toContain('Marić');
    expect(authors).not.toContain('Ivić');
  });

  it('idempotencija: dva prolaza daju isto', () => {
    const p = [{ text: 'Mrakovčić, Boneta i Ivković (2019: 25) pišu.' }];
    expect(extractCitations(p)).toEqual(extractCitations(p));
  });
});

describe('mutacija: stari uzorak bez niza obara test', () => {
  it('izvor sadrzi uzorak niza; bez njega regex cita "Boneta"', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'citations', 'author-year.ts'), 'utf8');
    const lanac = String.raw`(?:(?:\s*,\s*[\p{Lu}][\p{L}'’\-]{2,})+(?:\s*,)?\s+(?:i|and|&)\s+[\p{Lu}][\p{L}'’\-]{2,}|`;
    expect(src, 'sentinel: lanac mora postojati u izvoru').toContain(lanac);
    const stari = src.replace(lanac, '(?:');
    expect(stari).not.toBe(src);
    // Isti uzorak bez lanca pocinje na predzadnjem prezimenu.
    const m = /(?<![\p{L}\p{N}])([\p{Lu}][\p{L}'’\-]{2,})(?:\s+(?:i|and|&)\s+[\p{Lu}][\p{L}'’\-]{2,})?\s*\((\d{4})/u.exec('Mrakovčić, Boneta i Ivković (2019');
    expect(m?.[1]).toBe('Boneta');
  });
});

describe('Boyd 2007: strana popisa literature', () => {
  it('zapis "Boyd, D. M. i Ellison, N. B. (2007)" daje autora Boyd i godinu 2007', () => {
    const r = extractReferences(
      [
        { text: 'Literatura' },
        { text: 'Boyd, D. M. i Ellison, N. B. (2007). Social network sites. Journal of CMC, 13(1), 210-230.' },
        { text: 'Ellison, N. B., Steinfield, C. i Lampe, C. (2007). The benefits of Facebook friends. Journal of CMC, 12(4), 1143-1168.' },
      ],
      'hr',
    ).entries.map((e: { author: string; year: string }) => `${e.author}|${e.year}`);
    expect(r).toEqual(['Boyd|2007', 'Ellison|2007']);
  });
});
