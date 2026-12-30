import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dodaj, konkretnihPodataka, neskladCitata, odlomci, odziv, zaCitanje, type Procitano } from '../scripts/svijet/citanje.mts';
import { cjeline, imaVrste } from '../scripts/svijet/izvori.mts';
import { izmjeriKrugove, ogledniDokumenti } from '../scripts/svijet/mjerilo.mts';
import { jezikZemlje } from '../discovery/svijet/jezik.mjs';

const popis = { ustanove: [{ naziv: 'Sveuciliste A', sastavnice: [{ id: 'xx-a-sve', naziv: 'Sveuciliste A' }, { id: 'xx-a-pravo', naziv: 'Pravo' }] }] };
const procitano = (x: Partial<Procitano> = {}): Procitano => ({ id: 'xx-a-pravo', url: 'https://a.example/upute.pdf', vrste: ['diplomski'], pravila: { velicina: { v: 12, c: 'Schriftgröße 12 Punkt' } }, ...x });

describe('koji se dokument cita', () => {
  it('broji konkretne podatke, a spomen bez vrijednosti nije podatak', () => {
    expect(konkretnihPodataka(['Schriftgröße 12, Zeilenabstand 1,5, Rand links 3 cm, Times New Roman'])).toBe(4);
    expect(konkretnihPodataka(['Bitte achten Sie auf Schriftgröße, Zeilenabstand und Ränder.'])).toBe(0);
  });
  it('uputi je dovoljan jedan podatak, a dokumentu pod sumnjom trebaju dva', () => {
    expect(zaCitanje({ presuda: 'upute', odlomci: ['interligne 1,5'] })).toBe(true);
    expect(zaCitanje({ presuda: 'mozda', odlomci: ['interligne 1,5'] })).toBe(false);
    expect(zaCitanje({ presuda: 'mozda', odlomci: ['interligne 1,5', 'police Arial'] })).toBe(true);
  });
  it('citac dobiva samo okolinu podataka', () => {
    const t = odlomci(`${'uvod '.repeat(200)}Margini 2,5 cm su sve četiri.${' kraj'.repeat(200)}`);
    expect(t).toHaveLength(1);
    expect(t[0]).toContain('Margini 2,5 cm');
    expect(t[0]!.length).toBeLessThan(400);
  });
});

describe('vrijednost mora slijediti iz citata', () => {
  it.each([
    ['velicina', 12, 'letra de doce puntos'], ['velicina', [11, 12], 'Schriftgröße 11 oder 12, 1,5-zeilig'],
    ['prored', 1.5, 'Zeilenabstand 1½-zeilig'], ['prored', 1.5, 'interlineado de 1’5'], ['prored', 1.5, 'interlinea 1, 5'], ['prored', 2, 'doble espacio'],
    ['margine', { gore: 2.5, dolje: 2.5, lijevo: 3, desno: 2.5 }, 'margine 25 mm, lijeva 30 mm'], ['margine', { gore: 2.54, dolje: 2.54, lijevo: 2.54, desno: 2.54 }, '1 inch on all sides'],
    ['font', ['Times New Roman'], 'фонт Тimes New Roman'], ['font', ['Arial', 'Courier New'], 'Arial / Courrier'],
  ])('%s %j slijedi iz "%s"', (polje, vrijednost, citat) => expect(neskladCitata(polje, { vrijednost, citat })).toEqual([]));
  it.each([
    ['velicina', 11, 'Schriftgröße 12'], ['prored', 1.5, 'interlinea 1,5 cm'], ['prored', 2, 'interligne 1,5'],
    ['margine', { gore: 3, dolje: 3, lijevo: 3, desno: 2.5 }, 'superiore: 3 cm'], ['font', ['Arial', 'Aptos'], 'Schriftart Aptos (11 pt)'],
  ])('%s %j ne slijedi iz "%s"', (polje, vrijednost, citat) => expect(neskladCitata(polje, { vrijednost, citat })).not.toEqual([]));
});

describe('slaganje potvrde', () => {
  it('nova uputa dobiva iducu oznaku, preporuku prepoznaje i u samom citatu', () => {
    const prvi = dodaj([], [procitano()], popis).zapisi;
    const { zapisi, odbijeno } = dodaj(prvi, [procitano(), procitano({ url: 'https://a.example/b.pdf', samo: 'Katedra', sken: true, pravila: { velicina: { v: [12], c: 'empfohlen: 12 Punkt' } } })], popis);
    expect(odbijeno).toEqual([]);
    expect(zapisi.map((z) => z.unos)).toEqual(['xx-a-pravo-1', 'xx-a-pravo-2']);
    expect(zapisi[0]!.vrste).toEqual(['magistarski']);
    expect(zapisi[1]).toMatchObject({ opseg: { odsjek: 'Katedra' }, sken: true, pravila: { velicina: { vrijednost: 12, preporuka: true } } });
  });
  it('odbija nepoznatu ili krivu jedinicu i vrijednost koje nema u citatu', () => {
    const { zapisi, odbijeno } = dodaj([], [
      procitano({ id: 'xx-b' }), procitano({ url: 'https://a.example/2', napomena: 'KRIVA JEDINICA: Medicina' }),
      procitano({ url: 'https://a.example/3', pravila: { velicina: { v: 11, c: 'Schriftgröße 12 Punkt' } } }), procitano({ url: 'https://a.example/4', pravila: {} }),
    ], popis);
    expect(zapisi).toEqual([]);
    expect(odbijeno).toHaveLength(4);
    expect(odbijeno[2]).toContain('ne slijedi iz citata: velicina 11');
  });
  it('prored ispisan rijecju ili razlomkom priznaje samo kao tu vrijednost', () => {
    const prored = (v: number, c: string): number => dodaj([], [procitano({ pravila: { prored: { v, c } } })], popis).zapisi.length;
    expect([prored(1, 'texto terán interlineado sinxelo'), prored(1.5, 'interlinea 1 e ½'), prored(1.5, 'Zeilenabstand 1½')]).toEqual([1, 1, 1]);
    expect([prored(1, 'interlinea 1 e ½'), prored(2, 'texto terán interlineado sinxelo')]).toEqual([0, 0]);
  });
});

describe('zemlja prije objave', () => {
  it('samo neovisne upute s oblikovanjem dopunjuju vlastiti popis, bez dvostrukog brojanja', () => {
    const vlastiti = [{ url: 'https://a.example/1' }, { url: 'https://a.example/2' }];
    const uputa = { ...vlastiti[0]!, oblikovanje: true, sha: 'a'.repeat(24) };
    const postupak = { url: 'https://a.example/3', oblikovanje: false };
    const fakulteti = [{ upute: [postupak, uputa] }, {}, { upute: [uputa, { url: 'https://a.example/4' }] }];
    expect(ogledniDokumenti(vlastiti, fakulteti)).toEqual([uputa, vlastiti[1]]);
  });
  it('prag mjeri samo vazeca potvrdena izdanja zemlje, s OCR-om istog kruga', () => {
    const mapa = mkdtempSync(join(tmpdir(), 'zemlja-'));
    const drugi = mkdtempSync(join(tmpdir(), 'zemlja-'));
    try {
      const zapisi = (dir: string, ime: string, redci: unknown[]) =>
        writeFileSync(join(dir, ime + '.jsonl'), redci.map((r) => JSON.stringify(r)).join('\n'));
      const svi = ['upute', 'mozda', 'sken', 'sken', 'vanjsko', 'upute', 'upute'].map((presuda, i) =>
        ({ url: `https://a.example/${i}`, ustanova: i === 6 ? 'yy-a' : 'xx-a', presuda, sha: String(i).repeat(24) }));
      zapisi(mapa, 'upute', svi);
      zapisi(mapa, 'vazece', svi.filter((_, i) => i !== 5));
      zapisi(drugi, 'upute', []);
      zapisi(drugi, 'vazece', []);
      const ocr = (i: number, presuda: string) => ({ sha256: String(i).repeat(64), presuda });
      zapisi(drugi, 'ocr', [ocr(3, 'upute')]);
      const izmjeri = () => izmjeriKrugove('xx', [mapa, drugi], svi);
      expect(izmjeri().mjera.nadeno).toBe(2);
      zapisi(mapa, 'ocr', [ocr(2, 'mozda'), ocr(3, 'ne')]);
      const { nalazi, mjera } = izmjeri();
      expect(mjera).toEqual({ nadeno: 3, propusteno: svi.slice(3).map((d) => d.url) });
      expect(nalazi).toEqual(svi.slice(0, 5));
      zapisi(mapa, 'vazece', []);
      expect(izmjeri().mjera.nadeno).toBe(0);
    } finally {
      for (const dir of [mapa, drugi]) rmSync(dir, { recursive: true, force: true });
    }
  });
  it('selidbu domene priznaje po otisku sadrzaja, a ne samo po istom imenu', () => {
    const sha = '0123456789abcdef01234567';
    const url = 'https://a.example/x/Upute%20za%20zavrsni%20rad.pdf';
    const novi = 'https://novi.example/upute za zavrsni rad.pdf';
    expect(odziv([{ url, sha }], [{ url: novi, sha }])).toEqual({ nadeno: 1, propusteno: [] });
    expect(odziv([{ url, sha }], [{ url: novi, sha: 'fedcba9876543210fedcba98' }])).toEqual({ nadeno: 0, propusteno: [url] });
  });
  it('genericke adrese i kratka imena moraju odgovarati domacinom, putanjom i upitom', () => {
    const propusteno = ['https://a.example/download', 'https://b.example/2/download', 'https://b.example/x/upute.pdf',
      'https://b.example/download?id=1', 'https://b.example/Upute_za_zavrsne_radove.pdf?id=1'];
    const nalazi = ['https://b.example/download', 'https://b.example/1/download', 'https://b.example/y/upute.pdf',
      'https://b.example/download?id=2', 'https://b.example/Upute_za_zavrsne_radove.pdf?id=2'];
    expect(odziv(propusteno.map((url) => ({ url, sha: '' })), nalazi)).toEqual({ nadeno: 0, propusteno });
  });
  it('ista adresa bez fragmenta i prepoznatljivo ime u novoj mapi istog weba su pogoci', () => {
    const ogledni = [{ url: 'https://a.example/download?id=7#vrh' }, { url: 'https://a.example/x/Upute%20za%20zavrsni%20rad.pdf' }];
    expect(odziv(ogledni, ['http://www.a.example/download/?id=7', 'https://a.example/y/upute za zavrsni rad.pdf']))
      .toEqual({ nadeno: 2, propusteno: [] });
  });
  it('svaka zemlja u katalogu ima sve postavke na jednom mjestu', () => {
    const zemlje = JSON.parse(readFileSync('discovery/svijet/zemlje.json', 'utf8')) as { kod: string; adresa?: string; ocr?: string[] }[];
    const katalog = JSON.parse(readFileSync('data/catalog/svijet-catalog.json', 'utf8')) as { country: string }[];
    for (const kod of new Set(katalog.map((u) => u.country))) {
      const z = zemlje.find((x) => x.kod === kod);
      expect(z?.adresa, kod).toMatch(/^[a-z-]+$/);
      expect(z?.ocr?.length, kod).toBeGreaterThan(0);
      expect(imaVrste(kod.toLowerCase()), kod).toBe(true);
    }
    expect(new Set(zemlje.flatMap((z) => z.adresa ?? [])).size).toBe(zemlje.filter((z) => z.adresa).length);
    expect(imaVrste('xx')).toBe(false);
  });
  it('sadrzaj skriven iza klika ulazi u tekst', async () => {
    const html = '<!doctype html><html><body><details><summary>Upute</summary><p>Schriftgröße 12</p></details><div style="display:none"><p>Rand 3 cm</p></div></body></html>';
    const t = (await cjeline(new TextEncoder().encode(html), 'html')).join(' ');
    expect(t).toContain('Schriftgröße 12');
    expect(t).toContain('Rand 3 cm');
  });
});

describe('jezik zahtjeva', () => {
  it('stranica se trazi na jeziku zemlje, a engleski je zadnji', () => {
    expect(jezikZemlje('de')).toMatch(/^de,en;q=/);
    expect(jezikZemlje('ba')).toMatch(/^bs,hr;q=0\.\d,sr;q=0\.\d,en;q=0\.\d$/);
    expect(jezikZemlje('in')).toMatch(/^en,hi;q=/);
    expect(jezikZemlje('xx')).toBe('en');
  });
});
