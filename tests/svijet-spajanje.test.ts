import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error alat je obican .mjs bez tipova
import { dopuni, rasporedi } from '../discovery/svijet/spoji.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { citatBezOsobe, imaIme, nazivBezOsobe } from '../discovery/svijet/osobe.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { jePravilo, sastaviPojmove } from '../discovery/svijet/pojmovi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { oblikovanje } from '../discovery/svijet/pretrazi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { spojiIsteWebove } from '../scripts/svijet-crawler/registar.mjs';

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
      u('xx-a-sve', 'https://a.sharepoint.com/pravilnik-diplomsko-delo.pdf', 'vanjsko'),
      u('xx-a-sve', 'https://a.xx/janez-novak-diplomsko-delo.pdf', 'mozda'),
    ], ustanove) as Red[];
    expect(red.map((r) => [r.s.id, r.kandidati.map((k) => k.url)])).toEqual([
      ['xx-a-sve', ['https://a.xx/pravilnik-zakljucna-dela.pdf']], ['xx-a-fk', ['https://fk.a.xx/navodila-diplomsko-delo.pdf']],
    ]);
  });

  it('naslov je bez HTML-a, a poveznica bez teksta dobiva ime datoteke', () => {
    const red = rasporedi([
      { ustanova: 'xx-a-fk', url: 'https://fk.a.xx/smernice-diplomsko-delo.pdf', presuda: 'upute', naziv: '<img src="x.png" alt="' },
      { ustanova: 'xx-a-fk', url: 'https://fk.a.xx/navodila-diplomsko-delo.pdf', presuda: 'upute', naziv: 'Navodila\n   za&nbsp;delo' },
    ], ustanove) as { kandidati: { naslov: string }[] }[];
    expect(red.flatMap((r) => r.kandidati.map((k) => k.naslov)).sort()).toEqual(['Navodila za delo', 'smernice-diplomsko-delo.pdf']);
  });

  it('tudji rad s imenom i upute autorima casopisa ne ulaze', () => {
    const k = (url: string, naziv: string) => ({ ustanova: 'xx-a-fk', url, presuda: 'upute', naziv });
    const red = rasporedi([
      k('https://fk.a.xx/navodila-disertacija-Marko-Novak.pdf', 'Navodila'), k('https://fk.a.xx/d.pdf', 'Tese - Izmisljena Osoba 2022'),
      k('https://fk.a.xx/revija/about/submissions', 'Submissions'), k('https://revista.a.xx/navodila-diplomsko-delo.pdf', 'Navodila'),
    ], ustanove) as { kandidati: unknown[] }[];
    expect(red.flatMap((r) => r.kandidati)).toEqual([]);
    const kalendar = rasporedi([k('https://fk.a.xx/tez-navodila-diplomsko-delo-2017.pdf', 'Navodila')], ustanove) as { kandidati: unknown[] }[];
    expect(kalendar.flatMap((r) => r.kandidati)).toHaveLength(1);
    const odluka = rasporedi([k('https://fk.a.xx/navodila-diplomsko-delo.pdf', 'Odlok dekana Marko Novak')], ustanove) as { kandidati: { naslov: string }[] }[];
    expect(odluka.flatMap((r) => r.kandidati.map((x) => x.naslov))).toEqual(['navodila-diplomsko-delo.pdf']);
  });

  it('imena celnika i e-posta ne ulaze ni u naziv ni u citat', () => {
    expect(nazivBezOsobe('İlahiyat Fakültesi Dekan Prof. Dr. Ali IZMISLJEN ilahiyat@a.edu.tr')).toBe('İlahiyat Fakültesi');
    expect(nazivBezOsobe('Turizm Fakültesi turizm@a.edu.tr')).toBe('Turizm Fakültesi');
    expect(nazivBezOsobe('Prof. Dr. Fuat Sezgin Enstitüsü')).toBe('Prof. Dr. Fuat Sezgin Enstitüsü');
    expect(citatBezOsobe('Daniel Izmisljen Autor b) Fonte Arial 12')).toBe('b) Fonte Arial 12');
    expect(citatBezOsobe('info@a.br 5 Letra Arial')).toBe('5 Letra Arial');
    expect(citatBezOsobe('Ana Metin Times New Roman 12 punto')).toBe('Ana Metin Times New Roman 12 punto');
    expect(imaIme('ana metin kurallari')).toBe(false);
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

  it('jedinice na istoj adresi u sjemenu su jedan web, a odjeli na istom hostu nisu', () => {
    const popis = [['bth', 'https://www.u.hr/'], ['odh', 'http://u.hr'], ['a', 'https://u.hr/a/'], ['b', 'https://u.hr/b'], ['f', 'https://f.u.hr/']].map(([id, url]) => ({ id, url }));
    expect(spojiIsteWebove(popis)).toEqual([{ ...popis[0], uz: ['odh'] }, popis[2], popis[3], popis[4]]);
    expect(popis[0]).not.toHaveProperty('uz');
  });
});
