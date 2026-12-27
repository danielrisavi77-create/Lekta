import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { zadrziPoznato } from '../discovery/svijet/pretrazi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { izvjestaj, promjene } from '../discovery/svijet/usporedi.mjs';

const v = (vrijednost: unknown) => ({ vrijednost, citat: 'Rad se piše tako', mjesto: 'stranica 4' });
const dok = (o: object = {}) => ({ id: 'xx-a', naziv: 'Fakultet A', naslov: 'Pravilnik', url: 'https://a.example/p.pdf', sha256: '1', pravila: { prored: v(1.5) }, sporno: {}, ...o });
const razlika = (a: object[], b: object[]) => promjene({ dokumenti: a }, { dokumenti: b }) as { vrsta: string }[];
const vrste = (a: object[], b: object[]) => razlika(a, b).map((x) => x.vrsta);

describe('dojava samo kad se pravilnik promijeni', () => {
  it('javlja promjenu vrijednosti, teksta, novi i nestali pravilnik', () => {
    expect(vrste([dok()], [dok({ sha256: '2', pravila: { prored: v(1.15) } })])).toEqual(['vrijednost']);
    expect(vrste([dok()], [dok({ sha256: '2' })])).toEqual(['tekst']);
    expect(vrste([], [dok()])).toEqual(['novo']);
    expect(vrste([dok()], [dok({ nestalo: true })])).toEqual(['nestalo']);
  });

  it('sutnja: isto, nedostupno, preseljeno, bolje citanje istog dokumenta i dokument bez pravila', () => {
    expect(vrste([dok()], [dok()])).toEqual([]);
    expect(vrste([dok()], [])).toEqual([]);
    expect(vrste([dok()], [dok({ url: 'https://a.example/novo/p.pdf' })])).toEqual([]);
    expect(vrste([dok()], [dok({ pravila: { prored: v(1.5), velicina: v(12) } })])).toEqual([]);
    expect(vrste([], [dok({ pravila: {} })])).toEqual([]);
    expect(vrste([dok({ nestalo: true })], [dok({ nestalo: true })])).toEqual([]);
    expect(izvjestaj([])).toBe('');
  });

  it('izvjestaj pokazuje staru i novu vrijednost, a tudji tekst ne moze postati oznaka ni poveznica', () => {
    const t = izvjestaj(razlika([dok()], [dok({ sha256: '2', naziv: '@netko <img src=x> [klik](https://zlo.example)', pravila: { prored: v(1.15) } })]));
    expect(t).toContain('prored: 1,5 → 1,15');
    expect(t).toContain('stranica 4');
    expect(t).not.toMatch(/@netko|<img|zlo\.example/);
  });

  it('oznacava preporuku, nejasan opseg i nesklad vrste rada bez potvrde pravila', () => {
    const font = { ...v(['Arial']), citat: 'Preporučeni font za tekst završnog rada je Arial', nejasno: true };
    const t = izvjestaj(razlika([], [dok({ naslov: 'Upute za pisanje magistarskog rada', pravila: { font } })]));
    expect(t).toContain('preporuka');
    expect(t).toContain('nejasan opseg');
    expect(t).toContain('provjeri vrstu rada');
    const obveza = { ...v(12), citat: 'Tekst diplomskog rada mora biti veličine 12' };
    const isto = izvjestaj(razlika([], [dok({ naslov: 'Upute za diplomski rad', pravila: { velicina: obveza } })]));
    expect(isto).not.toMatch(/preporuka|nejasan opseg|provjeri vrstu rada/);
  });

  it('nepročitana vrijednost ne dokazuje da je fakultet ukinuo pravilo', () => {
    const t = izvjestaj(razlika([dok()], [dok({ sha256: '2', pravila: {} })]));
    expect(t).toContain('1,5 → nije pronađeno, provjeri izvor');
    expect(t).not.toContain('nije navedeno');
    expect(razlika([dok()], [dok({ sha256: '2', zapreka: 'timeout', pravila: {} })])).toEqual([]);
  });

  it('stariji dokument oznacava i kad noviji nije promijenjen, samo za isti fakultet', () => {
    const verzija = (godina: number) => dok({ naslov: 'Upute za izradu diplomskog rada ' + godina, url: 'https://a.example/upute-diplomski-' + godina + '.pdf', sha256: String(godina) });
    const noviji = verzija(2026);
    expect(izvjestaj(razlika([noviji], [noviji, verzija(2024)]))).toContain('postoji novija inačica');
    expect(izvjestaj(razlika([], [noviji, { ...verzija(2024), id: 'xx-b' }]))).not.toContain('postoji novija inačica');
  });

  it('dokument koji pretraga ovaj put nije nasla ostaje na popisu', () => {
    const d = (url: string, sha256 = url) => ({ url, sha256 });
    const spoj = zadrziPoznato({ dokumenti: [d('https://a.example/1.pdf'), d('https://a.example/2.pdf')] }, { zapreka: 'timeout', dokumenti: [d('https://a.example/1.pdf')] });
    expect(spoj.dokumenti.map((x: { url: string }) => x.url)).toEqual(['https://a.example/1.pdf', 'https://a.example/2.pdf']);
  });

  it('naredba bez promjena ne dira git i javlja da promjena nema', () => {
    const mapa = mkdtempSync(join(tmpdir(), 'svijet-'));
    try {
      mkdirSync(join(mapa, 'pravila'));
      cpSync('discovery/svijet/pravila/ba.json', join(mapa, 'pravila/ba.json'));
      const pokreni = () => execFileSync(process.execPath, [resolve('discovery/svijet/usporedi.mjs'), mapa], { encoding: 'utf8' });
      expect(pokreni()).toContain('Nema promjena');
      writeFileSync(join(mapa, 'pravila/ba.json'), JSON.stringify({ dokumenti: [dok()] }));
      expect(pokreni()).toContain('Novi pravilnici (1)');
    } finally { rmSync(mapa, { recursive: true, force: true }); }
  });
});
