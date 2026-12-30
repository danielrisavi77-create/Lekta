import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { greskeOblika, svediCitat } from '../discovery/svijet/provjeri-potvrdu.mjs';

const dobar = { id: 'xx-a', unos: 'xx-a-1', vrste: ['završni'], dokumenti: ['https://a.example/p.pdf'], pravila: { velicina: { vrijednost: 12, citat: 'veličina 12' } } };
const jedinice = new Set(['xx-a']);

describe('potvrdena pravila drugih zemalja', () => {
  it('uredan zapis prolazi, a svaka pogreska oblika se imenuje', () => {
    expect(greskeOblika([dobar], jedinice)).toEqual([]);
    expect(greskeOblika([dobar, dobar], jedinice)[0]).toContain('ponavlja');
    expect(greskeOblika([{ ...dobar, id: 'xx-b' }], jedinice)[0]).toContain('nije u popisu');
    expect(greskeOblika([{ ...dobar, pravila: { velicina: { vrijednost: 120, citat: 'x' } } }], jedinice)[0]).toContain('izvan raspona');
    expect(greskeOblika([{ ...dobar, pravila: { velicina: { vrijednost: [12, 11], citat: 'x' } } }], jedinice)).toEqual([]);
    expect(greskeOblika([{ ...dobar, pravila: { velicina: { vrijednost: [12, 110], citat: 'x' } } }], jedinice)[0]).toContain('izvan raspona');
    expect(greskeOblika([{ ...dobar, pravila: { velicina: { vrijednost: 12 } } }], jedinice)[0]).toContain('nema citata');
    expect(greskeOblika([{ ...dobar, vrste: ['clanak'] }], jedinice)[0]).toContain('vrsta');
  });

  it('citat se usporeduje bez obzira na razmake i navodnike, ali ne i na brojku', () => {
    expect(svediCitat('Prored\n 1,5 „lines”')).toBe(svediCitat('prored 1,5 "lines"'));
    expect(svediCitat('prored 1,5')).not.toBe(svediCitat('prored 1,15'));
  });

  it('svaka spremljena zemlja ima uredne zapise', () => {
    for (const f of existsSync('discovery/svijet/potvrda') ? readdirSync('discovery/svijet/potvrda') : []) {
      const popis = (JSON.parse(readFileSync(`discovery/svijet/ustanove/${f}`, 'utf8')) as { ustanove: { sastavnice: { id: string }[] }[] }).ustanove;
      const { zapisi } = JSON.parse(readFileSync(`discovery/svijet/potvrda/${f}`, 'utf8')) as { zapisi: unknown[] };
      expect(greskeOblika(zapisi, new Set(popis.flatMap((u) => u.sastavnice.map((s) => s.id)))), f).toEqual([]);
    }
  });
});
