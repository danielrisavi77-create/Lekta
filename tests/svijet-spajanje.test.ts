import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error alat je obican .mjs bez tipova
import { dopuni, rasporedi } from '../discovery/svijet/spoji.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { jePravilo, sastaviPojmove } from '../discovery/svijet/pojmovi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { oblikovanje } from '../discovery/svijet/pretrazi.mjs';

const ustanove = [{ id: 'xx-a', jezici: ['sl'], sastavnice: [
  { id: 'xx-a-sve', naziv: 'Sveuciliste', web: 'https://www.a.xx/' }, { id: 'xx-a-fk', naziv: 'Fakultet', web: 'https://fk.a.xx/' },
] }];
type Red = { s: { id: string }; kandidati: { url: string }[] };

describe('povezivanje brzog crawlera s nalazima', () => {
  it('dokument ide fakultetu ciji je web, jednom, a upute prije mogucih', () => {
    const u = (ustanova: string, url: string, presuda: string) => ({ ustanova, url, presuda, naziv: ' Navodila ' });
    const red = rasporedi([
      u('xx-a-sve', 'https://fk.a.xx/navodila-diplomsko-delo.pdf', 'mozda'), u('xx-a-fk', 'https://fk.a.xx/navodila-diplomsko-delo.pdf', 'upute'),
      u('xx-a-sve', 'https://a.xx/pravilnik-zakljucna-dela.pdf', 'upute'), u('nepoznata', 'https://b.xx/navodila.pdf', 'upute'),
      { ...u('xx-a-sve', 'https://a.xx/dan-odprtih-vrat.html', 'mozda'), naziv: 'Dan odprtih vrat' },
      u('xx-a-sve', 'https://a.xx/janez-novak-diplomsko-delo.pdf', 'mozda'),
    ], ustanove) as Red[];
    expect(red.map((r) => [r.s.id, r.kandidati.map((k) => k.url)])).toEqual([
      ['xx-a-sve', ['https://a.xx/pravilnik-zakljucna-dela.pdf']], ['xx-a-fk', ['https://fk.a.xx/navodila-diplomsko-delo.pdf']],
    ]);
  });

  it('ulazi samo dokument s pravilima ili sken, a poznati dokument ostaje', () => {
    const d = (url: string, oblik: string[], sha256: string, vise = {}) => ({ url, naslov: '', format: 'pdf', oblik, godine: [], sha256, ...vise });
    const staro = { id: 'xx-a-fk', naziv: 'F', web: 'https://fk.a.xx/', stranica: 24, zapreka: null, dokumenti: [d('https://fk.a.xx/star.pdf', [], 'a')], stanje: 'dokument bez pravila oblikovanja' };
    const novo = dopuni(staro, ustanove[0].sastavnice[1], { stanje: 'u redu', zahtjeva: 9 }, [d('https://fk.a.xx/n.pdf', ['font', 'prored'], 'b'), d('https://fk.a.xx/tema.pdf', ['font'], 'c'), d('https://fk.a.xx/s.pdf', [], 'd', { sken: true })]);
    expect([novo.stanje, novo.dokumenti.map((x: { sha256: string }) => x.sha256)]).toEqual(['pravila', ['a', 'b', 'd']]);
    // Nepotpun obilazak nije "nista": jedinica bez staroga nalaza nosi zapreku.
    expect(dopuni(undefined, ustanove[0].sastavnice[1], { stanje: 'HTTP 403', zahtjeva: 1 }, []).stanje).toBe('nedostupno');
    expect(dopuni(undefined, ustanove[0].sastavnice[1], undefined, []).stanje).toBe('nedostupno');
    expect(dopuni(undefined, ustanove[0].sastavnice[1], { stanje: 'u redu', zahtjeva: 40 }, []).stanje).toBe('ništa');
  });
});

describe('zajednicki rjecnik', () => {
  it('naslovi koje je sporiji crawler propustao, i jezici koje pozna samo rjecnik', () => {
    for (const [jezik, naslov] of [['sl', 'NAVODILA-ZA-OBLIKOVANJE-PISNIH-IZDELKOV'], ['sl', 'NOVI-PRIROCNIK-O-IZDELAVI-DIPLOMSKEGA-DELA'], ['mk', 'Упатство за магистерски труд'], ['tr', 'Tez yazım kılavuzu'], ['cs', 'Pokyny pro diplomové práce'], ['bs', 'Uputstvo za završni rad']]) {
      expect(jePravilo(naslov, '', sastaviPojmove([jezik])), naslov).toBe(true);
    }
    expect(jePravilo('Navodila za prijavo na izpit', '', sastaviPojmove(['sl']))).toBe(false);
    expect(() => sastaviPojmove(['xx'])).toThrow('nema pojmova');
  });

  it('oblik prepoznaje i na jeziku koji nema vlastiti uzorak', () => {
    expect(oblikovanje('Řádkování 1,5, okraje 2,5 cm.')).toEqual(expect.arrayContaining(['prored', 'margine']));
    expect(oblikovanje('Obhajoba se kona v pondeli.')).toEqual([]);
  });

  it('svaki jezik ima sve popise, a rijec nije prazna', () => {
    const r = JSON.parse(readFileSync('scripts/svijet-crawler/rjecnik.json', 'utf8')) as Record<string, Record<string, string[] | string>>;
    for (const [jezik, x] of Object.entries(r)) for (const k of ['uputa', 'rad', 'put', 'ne']) {
      expect((x[k] as string[]).length, `${jezik}.${k}`).toBeGreaterThan(0);
      expect((x[k] as string[]).every((w) => w.trim().length > 1 || /[\u3000-\u9fff]/.test(w)), `${jezik}.${k}`).toBe(true);
    }
  });
});
