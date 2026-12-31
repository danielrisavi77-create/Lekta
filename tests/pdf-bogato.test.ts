/**
 * Slike, popisi, tablice i dugacke adrese pri uvozu PDF-a, na izmisljenom radu `bogato.pdf` (LibreOffice, 12 pt,
 * prored 1,5, rubovi 2,5 cm). Rad ima JPEG, prozirni PNG i izrezanu sliku, natuknice i brojeve, tablicu s celijama u
 * vise redaka, tablicu preko dvije stranice s ponovljenim zaglavljem te adresu prelomljenu usred rijeci.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { procitajPdf } from '../src/import/pdf/citac';
import { sloziDocx } from '../src/import/pdf/docx';
import { prelomiUsredRijeci, sloziRad, spojiAdrese, spojRedaka, type Element, type Rad } from '../src/import/pdf/raspored';
import { oznaciPopise, type NizPopisa } from '../src/import/pdf/popisi';
import { mjereJpega, skupljacSlika, uPng, type NaStranici, type SirovaSlika } from '../src/import/pdf/slike';
import type { Okvir, SirovaStranica, SlikaStranice, Znak } from '../src/import/pdf/tipovi';
import { uRetke } from '../src/import/pdf/retci';
import { checkPackageStructure, inspectDocxParts } from '../src/repair/package-integrity';
import { readZip, type ZipEntry } from '../src/repair/zip-codec';

const put = (ime: string): string => join(__dirname, 'fixtures', 'pdf', ime);
const bogato = (): Uint8Array => new Uint8Array(readFileSync(put('bogato.pdf')));
const slozen = async (): Promise<Rad> => sloziRad(await procitajPdf(bogato()));
const opis = (e: Element): string => {
  if (e.vrsta === 't') return e.redovi.map((r) => `t|${r.join('|')}`).join('\n');
  if (e.vrsta === 's') return `s|${Math.round(e.w)}x${Math.round(e.h)}|${e.poravnanje}|medij ${e.medij}${e.rez ? `|rez ${e.rez.map((x) => x.toFixed(2)).join(" ")}` : ""}`;
  return `p|${e.naslov}|${e.poravnanje}${e.popis ? `|popis ${e.popis.id}.${e.popis.razina}` : ''}|${e.tekst}`;
};

describe('bogat rad iz PDF-a', () => {
  it('zlatni zapis cijelog rada', async () => {
    const zlatni = JSON.parse(readFileSync(put('bogato.golden.json'), 'utf8')) as string[];
    expect(zlatni.length).toBeGreaterThan(40);
    expect((await slozen()).elementi.flatMap((e) => opis(e).split('\n'))).toEqual(zlatni);
  });
});

/** Tocke PNG-a: dovoljno za ono sto nas pisac pise (8 bita, bez preplitanja, filtri 0 do 4). */
async function izPnga(b: Uint8Array): Promise<{ w: number; h: number; kanala: number; d: number[] }> {
  const v = new DataView(b.buffer, b.byteOffset);
  const [w, h, kanala] = [v.getUint32(16), v.getUint32(20), { 0: 1, 2: 3, 6: 4 }[b[25]] ?? 0];
  const tok = new Blob([b.slice(41, 41 + v.getUint32(33))]).stream().pipeThrough(new DecompressionStream('deflate'));
  const s = new Uint8Array(await new Response(tok).arrayBuffer());
  const red = w * kanala;
  const d: number[] = [];
  for (let y = 0; y < h; y++) for (let i = 0; i < red; i++) {
    const f = s[y * (red + 1)];
    const a = i >= kanala ? d[y * red + i - kanala] : 0;
    const g = y ? d[(y - 1) * red + i] : 0;
    const c = y && i >= kanala ? d[(y - 1) * red + i - kanala] : 0;
    const paeth = [a, g, c].reduce((n, q) => (Math.abs(a + g - c - q) < Math.abs(a + g - c - n) ? q : n));
    d.push((s[y * (red + 1) + 1 + i] + [0, a, g, (a + g) >> 1, paeth][f]) & 255);
  }
  return { w, h, kanala, d };
}
const u8 = (...x: number[]): Uint8Array => new Uint8Array(x);
const naStranici = (slika: SirovaSlika | null, m = [100, 0, 0, -60, 0, 60], maska: string | null = null): NaStranici => {
  const okvir = { x0: 0, y0: 0, x1: 100, y1: 60 };
  return { okvir, vidljivo: okvir, m, slika, maska };
};
const PROZA = 'promet gradova opisuje razvoj usluga izvan sredista mjesta nakon obnove';
const redak = (y: number, t = PROZA): Znak[] => [...t].map((c, i) => ({ c, x0: 72 + i * 6, x1: 78 + i * 6, y, s: 12, f: 0, art: false, rub: false, h: 0 }));
/** Rad od pet punih stranica; zadane slike stoje na svakoj stranici iz popisa. */
const saSlikama = (slike: (SlikaStranice & { str: number })[], prazne: number[] = []): Element[] => sloziRad({
  opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }],
  stranice: Array.from({ length: 5 }, (_v, p): SirovaStranica => ({
    w: 595, h: 842, crte: [], crtezi: [], zakrenutih: 0, slike: slike.filter((o) => o.str === p),
    znakovi: prazne.includes(p) ? [] : [...Array(10).keys()].flatMap((i) => redak(100 + i * 20)).concat([...Array(10).keys()].flatMap((i) => redak(560 + i * 20))),
  })),
}).elementi.filter((e) => e.vrsta === 's');

describe('slike iz PDF-a', () => {
  let paket: Promise<ZipEntry[]> | undefined;
  const dijelovi = (): Promise<ZipEntry[]> => (paket ??= slozen().then(sloziDocx).then((b) => readZip(b)));
  const dio = async (ime: string): Promise<Uint8Array> => (await dijelovi()).find((d) => d.name === ime)?.data ?? new Uint8Array();

  it('paket je ispravan, a svaka slika ima bajtove, relaciju i svoje mjere', async () => {
    const d = await dijelovi();
    expect([...checkPackageStructure(d).map((p) => p.detail), ...inspectDocxParts(d).filter((p) => !p.ok).map((p) => `${p.part}: ${p.problem}`)]).toEqual([]);
    expect(d.map((x) => x.name).filter((n) => n.includes('media/'))).toEqual(['word/media/slika1.jpeg', 'word/media/slika2.png', 'word/media/slika3.png']);
    const xml = new TextDecoder().decode(await dio('word/document.xml'));
    expect([...xml.matchAll(/<a:blip r:embed="(\w+)"/g)].map((m) => m[1])).toEqual(['rIdSlika1', 'rIdSlika2', 'rIdSlika3']);
    expect(xml).toContain('<a:srcRect l="50000"/>');
    expect(xml).not.toContain('wps:wsp');
  });

  it('JPEG je prepisan bajt za bajt, a prozirnost PNG-a je sacuvana', async () => {
    const jpeg = await dio('word/media/slika1.jpeg');
    expect(mjereJpega(jpeg)).toEqual({ w: 240, h: 150, kanala: 3 });
    expect(Buffer.from(bogato()).includes(Buffer.from(jpeg))).toBe(true);
    const png = await izPnga(await dio('word/media/slika2.png'));
    expect([png.w, png.h, png.kanala]).toEqual([200, 120, 4]);
    const sredina = (60 * 200 + 100) * 4;
    expect([png.d[3], ...png.d.slice(sredina, sredina + 4)]).toEqual([0, 200, 30, 30, 255]);
  });

  it('PNG vraca iste tocke za svaki broj kanala', async () => {
    for (const kanala of [1, 3, 4] as const) {
      const d = Uint8Array.from({ length: 23 * 17 * kanala }, (_v, i) => (i * i * 7 + (i % 5) * 40) & 255);
      expect((await izPnga(await uPng({ w: 23, h: 17, kanala, d }))).d).toEqual([...d]);
    }
  });

  it('zrcaljena i zakrenuta slika dobiva tocke kako se vide na stranici', async () => {
    const slika = { width: 2, height: 1, kind: 2, data: u8(255, 0, 0, 0, 0, 255) };
    const tocke = async (m: number[]): Promise<number[]> => {
      const s = skupljacSlika(u8());
      await s.dodajStranicu([naStranici(slika, m)]);
      const p = await izPnga(s.mediji[0].bajtovi);
      return [p.w, p.h, ...p.d];
    };
    expect(await tocke([100, 0, 0, -60, 0, 60])).toEqual([2, 1, 255, 0, 0, 0, 0, 255]);
    expect(await tocke([-100, 0, 0, -60, 100, 60])).toEqual([2, 1, 0, 0, 255, 255, 0, 0]);
    // Lijevi rub slike je na dnu stranice: zakret za 90 stupnjeva ulijevo.
    expect(await tocke([0, -60, -100, 0, 100, 60])).toEqual([1, 2, 0, 0, 255, 255, 0, 0]);
  });

  it('necitljiva, ukosena i prevelika slika ostaju bez medija, a ista slika upisuje se jednom', async () => {
    const slika = { width: 1, height: 1, kind: 2, data: u8(9, 9, 200), ref: '7R' };
    const s = skupljacSlika(u8());
    const out = await s.dodajStranicu([naStranici(null), naStranici({ width: 5, height: 5, kind: 2, data: u8(1) }), naStranici(slika, [70, 70, 70, -70, 0, 70]), naStranici(slika), naStranici(slika)]);
    expect(out.map((o) => o.medij)).toEqual([undefined, undefined, undefined, 0, 0]);
    expect((await skupljacSlika(u8(), 20).dodajStranicu([naStranici(slika)]))[0].medij).toBeUndefined();
  });

  it('JPEG ciju boju Word ne bi prikazao jednako ide kroz PNG', async () => {
    const jpeg = await dio('word/media/slika1.jpeg');
    const tocke = { width: 240, height: 150, kind: 2, data: new Uint8Array(240 * 150 * 3).fill(7).map((v, i) => (i % 3 ? v : 90)), ref: '7R' };
    const vrsta = async (rjecnik: string): Promise<string> => {
      const pdf = Buffer.concat([Buffer.from(`7 0 obj\n<</Subtype/Image/Filter/DCTDecode/Length ${jpeg.length}${rjecnik}>>\nstream\n`), jpeg, Buffer.from('\nendstream endobj')]);
      const s = skupljacSlika(new Uint8Array(pdf));
      await s.dodajStranicu([naStranici(tocke)]);
      return s.mediji[0].vrsta;
    };
    expect(await vrsta('/ColorSpace/DeviceRGB')).toBe('jpeg');
    for (const r of ['/ColorSpace/DeviceRGB/Decode[1 0 1 0 1 0]', '/ColorSpace[/Lab 8 0 R]', '/ColorSpace/DeviceRGB/Mask[0 1 0 1 0 1]']) expect(await vrsta(r)).toBe('png');
  });

  it('trake jedne slike spajaju se, a dvije slike jedna ispod druge ostaju dvije', async () => {
    const traka = (y0: number, y1: number, height: number, width = 2): NaStranici => {
      const okvir = { x0: 0, x1: 100, y0, y1 };
      return { okvir, vidljivo: okvir, m: [100, 0, 0, y0 - y1, 0, y1], maska: null, slika: { width, height, kind: 2, data: new Uint8Array(width * height * 3).fill(y0 + 1) } };
    };
    const s = skupljacSlika(u8());
    expect(await s.dodajStranicu([traka(0, 10, 1), traka(10, 30, 2)])).toEqual([{ x0: 0, y0: 0, x1: 100, y1: 30, medij: 0 }]);
    expect(await skupljacSlika(u8()).dodajStranicu([traka(0, 10, 1), traka(40, 60, 2)])).toHaveLength(2);
    expect(await skupljacSlika(u8()).dodajStranicu([traka(0, 10, 1), traka(10, 30, 2, 3)])).toHaveLength(2);
  });

  it('raspored: slike u istom retku, sken bez teksta, a ne ikona u retku, znak u zaglavlju ni podloga', () => {
    const o = (str: number, x0: number, y0: number, w: number, h: number, medij = 0): SlikaStranice & { str: number } => ({ str, x0, y0, x1: x0 + w, y1: y0 + h, medij });
    expect(saSlikama([o(2, 80, 320, 150, 100), o(2, 260, 322, 150, 100, 1)])).toMatchObject([{ medij: 0, w: 150 }, { medij: 1, uRetku: true }]);
    expect(saSlikama([o(2, 80, 320, 30, 20)])).toHaveLength(1);
    expect(saSlikama([o(2, 80, 132, 30, 12)])).toEqual([]);
    expect(saSlikama([1, 2, 3, 4].map((p) => o(p, 72, 20, 60, 45)))).toEqual([]);
    expect(saSlikama([1, 2].map((p) => o(p, 72, 20, 60, 45)))).toHaveLength(2);
    expect(saSlikama([o(3, 0, 0, 595, 842)])).toEqual([]);
    expect(saSlikama([o(3, 0, 0, 595, 842)], [3])).toHaveLength(1);
  });
});

describe('popisi iz PDF-a', () => {
  /** Odlomci s oznakom; `oz` je [oznaka, lijevo, tekst od, praznina, rubovi nastavka]. */
  const popisi = (...o: ([string, number, number, number, number[]?] | string)[]): { niz: NizPopisa[]; tekst: string[]; br: (number | undefined)[] } => {
    const elementi = o.map((q): Extract<Element, { vrsta: 'p' }> => {
      const tekst = typeof q === 'string' ? q : `${q[0]} stavka popisa`;
      const osnova = { vrsta: 'p' as const, dijelovi: [{ t: tekst, font: 'Times New Roman', vel: 12, bold: false, italic: false, indeks: false }], tekst, naslov: 0, sadrzaj: 0, stranicaStavke: '',
        poravnanje: 'both' as const, visecaUvlaka: false, uStupcima: false, novaStranica: false, stranica: 3 };
      return typeof q === 'string' ? osnova : { ...osnova, oznaka: { t: q[0], x: q[1], xt: q[2], praznina: q[3], razmak: 3, vel: 12, bold: false, nastavak: q[4] ?? [] } };
    });
    const niz = oznaciPopise(elementi);
    return { niz, tekst: elementi.map((e) => e.tekst), br: elementi.map((e) => e.popis?.id) };
  };

  it('stavke su Wordov popis s otisnutim brojem, a oznaka vise nije u tekstu', async () => {
    const d = await readZip(await sloziDocx(await slozen()));
    const xml = (ime: string): string => new TextDecoder().decode(d.find((x) => x.name === ime)?.data);
    expect(checkPackageStructure(d)).toEqual([]);
    expect(xml('word/document.xml').match(/<w:numPr>/g)).toHaveLength(6);
    expect(xml('word/document.xml')).not.toMatch(/>(?:•|1\. prikupljanje)/);
    expect(xml('word/numbering.xml')).toMatch(/w:numFmt w:val="bullet".*w:lvlText w:val="•".*w:numFmt w:val="decimal".*w:lvlText w:val="%1\."/);
  });

  it('prekinut niz pocinje nov popis svojim brojem, a uvucene stavke dobivaju razinu', () => {
    expect(popisi(['1.', 18, 36, 9], ['2.', 18, 36, 9], 'Odlomak.', ['1.', 18, 36, 9], ['2.', 18, 36, 9]).niz.map((n) => n.pocetak)).toEqual([1, 1]);
    expect(popisi(['4.', 18, 36, 9], ['5.', 18, 36, 9]).niz).toMatchObject([{ pocetak: 4, oblik: 'decimal', tekst: '%.' }]);
    expect(popisi(['a)', 18, 36, 9], ['b)', 18, 36, 9]).niz).toMatchObject([{ oblik: 'lowerLetter', tekst: '%)' }]);
    expect(popisi(['i)', 18, 36, 9], ['ii)', 18, 36, 9]).niz).toMatchObject([{ oblik: 'lowerRoman', pocetak: 1 }]);
    expect(popisi(['•', 18, 36, 13], ['o', 54, 72, 12], ['•', 18, 36, 13]).niz.map((n) => n.razina)).toEqual([0, 1]);
  });

  it('dvoznamenkast broj s uskim razmakom prati sigurnu stavku ispred sebe', () => {
    expect(popisi(['8.', 18, 36, 9], ['9.', 18, 36, 9], ['10.', 18, 36, 3]).br).toEqual([1, 1, 1]);
  });

  it('utipkan broj, usamljen broj, crtica u recenici i obican tekst ostaju tekst', () => {
    const isto = (...o: Parameters<typeof popisi>): void => expect(popisi(...o)).toMatchObject({ niz: [], tekst: popisi(...o).tekst.map((t) => expect.stringMatching(/^(?:\S+ stavka|Odlomak)/)) });
    isto(['1.', 0, 12, 3], ['2.', 0, 12, 3]);
    isto(['10.', 0, 18, 3], ['11.', 0, 18, 3]);
    isto(['2.', 18, 36, 9], 'Odlomak.');
    isto(['1.', 0, 18, 9], ['2.', 0, 12, 3, [0]]);
    isto(['9.', 18, 36, 9], ['8.', 18, 36, 9]);
    isto(['-', 0, 7, 3], 'Odlomak.');
  });
});

describe('tablice iz PDF-a', () => {
  const pis = (t: string, x: number, y: number): Znak[] => [...t].map((c, i) => ({ c, x0: x + i * 5, x1: x + 5 + i * 5, y, s: 10, f: 0, art: false, rub: false, h: 0 }));
  const vod = (y: number, x0 = 70, x1 = 300): Okvir => ({ x0, x1, y0: y, y1: y + 0.5 });
  const oko = (x: number, y0: number, y1: number): Okvir => ({ x0: x, x1: x + 0.5, y0, y1 });
  type Tab = Extract<Element, { vrsta: 't' }>;
  /** Rad od pet stranica obicne proze; zadane stranice nose uz nju i tablicu. */
  const tablice = (...str: { crte: Okvir[]; tekst: [string, number, number][] }[]): { tab: Tab[]; rad: Rad } => {
    const rad = sloziRad({
      opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }],
      stranice: Array.from({ length: 5 }, (_v, p): SirovaStranica => ({
        w: 595, h: 842, slike: [], crtezi: [], zakrenutih: 0, crte: str[p]?.crte ?? [],
        znakovi: [...(p ? [] : [...Array(10).keys()].flatMap((i) => redak(100 + i * 20))), ...(str[p]?.tekst ?? []).flatMap((t) => pis(...t)),
          ...(str[p + 1] ? [] : [...Array(10).keys()].flatMap((i) => redak(560 + i * 20)))],
      })),
    });
    return { tab: rad.elementi.filter((e): e is Tab => e.vrsta === 't'), rad };
  };
  const mreza = (y0: number, redova: number): Okvir[] => [...[...Array(redova + 1).keys()].map((i) => vod(y0 + i * 20)), ...[70, 180, 300].map((x) => oko(x, y0, y0 + redova * 20))];
  const redovi = (y0: number, ...r: [string, string][]): [string, number, number][] => r.flatMap(([a, b], i): [string, number, number][] => [[a, 75, y0 + 14 + i * 20], [b, 185, y0 + 14 + i * 20]]);

  it('spojene celije postaju gridSpan i vMerge, a obicna mreza nema spojeva', async () => {
    const crte = [vod(400), vod(420), vod(440, 180), vod(460), oko(70, 400, 460), oko(180, 420, 460), oko(300, 400, 460)];
    const { tab, rad } = tablice({ crte, tekst: [['Naslov', 75, 414], ['Grad', 75, 434], ['12', 185, 434], ['34', 185, 454]] });
    expect(tab.map((t) => [t.redovi, t.spojevi])).toEqual([[[['Naslov', ''], ['Grad', '12'], ['', '34']], [{ r: 0, c: 0, sirina: 2, visina: 1 }, { r: 1, c: 0, sirina: 1, visina: 2 }]]]);
    const paket = await readZip(await sloziDocx(rad));
    expect(checkPackageStructure(paket)).toEqual([]);
    const xml = new TextDecoder().decode(paket.find((x) => x.name === 'word/document.xml')?.data);
    expect([xml.match(/<w:gridSpan w:val="2"\/>/g)?.length, xml.match(/<w:vMerge w:val="restart"\/>/g)?.length, xml.match(/<w:vMerge\/>/g)?.length]).toEqual([1, 1, 1]);
    expect(tablice({ crte: mreza(400, 2), tekst: redovi(400, ['Grad', '12'], ['Selo', '34']) }).tab[0].spojevi).toEqual([]);
  });

  it('nastavak preko stranice: ponovljeno zaglavlje jednom, prelomljen red ostaje jedan, a nov red ostaje nov', () => {
    const prva = (b: string) => ({ crte: mreza(700, 3), tekst: redovi(700, ['Pojam', 'Opis'], ['Grad', 'Velik.'], ['Selo', b]) });
    const druga = { crte: mreza(80, 2), tekst: redovi(80, ['Pojam', 'Opis'], ['', 'mjesto']) };
    expect(tablice(prva('Malo'), druga).tab.map((t) => [t.zaglavlje, t.redovi])).toEqual([[1, [['Pojam', 'Opis'], ['Grad', 'Velik.'], ['Selo', 'Malo mjesto']]]]);
    const nov = { crte: mreza(80, 1), tekst: redovi(80, ['Otok', 'Mali.']) };
    expect(tablice(prva('Malo.'), nov).tab.map((t) => [t.zaglavlje, t.redovi.length])).toEqual([[0, 4]]);
  });

  it('tablica s crtom samo ispod zaglavlja trazi bar cetiri stupca; podcrtan redak nad prozom nije tablica', () => {
    const red = (y: number, ...c: string[]): [string, number, number][] => c.map((t, i) => [t, 75 + i * 55, y]);
    const cetiri = [red(414, 'Oznaka', 'Broj', 'Mjera', 'Izvor'), red(434, 'A1', '12', 'km', 'P1'), red(454, 'A2', '15', 'km', 'P2'), red(474, 'A3', '18', 'km', 'P3')].flat();
    expect(tablice({ crte: [vod(419)], tekst: cetiri }).tab.map((t) => t.redovi)).toEqual([[['Oznaka', 'Broj', 'Mjera', 'Izvor'], ['A1', '12', 'km', 'P1'], ['A2', '15', 'km', 'P2'], ['A3', '18', 'km', 'P3']]]);
    expect(tablice({ crte: [vod(419)], tekst: cetiri.filter(([, x]) => x < 180) }).tab).toEqual([]);
    expect(tablice({ crte: [vod(419)], tekst: [['Podcrtan naslov', 75, 414], ['grad i selo dijele istu cestu do mora', 75, 434], ['pa promet raste svake godine ljeti', 75, 454], ['a zimi opada gotovo na polovicu', 75, 474]] }).tab).toEqual([]);
  });

  it('brojevi na istim osnovicama su zasebni redovi, a broj uz tekst u vise redaka nije', () => {
    const tijelo = (b: string[], c: string[]): string[][] => tablice({
      crte: [vod(400), vod(420), vod(480), ...[70, 150, 220, 300].map((x) => oko(x, 400, 480))],
      tekst: [['Izvor', 75, 414], ['F', 155, 414], ['p', 225, 414], ...['Medju', 'Unutar'].map((t, i): [string, number, number] => [t, 75, 434 + i * 14]),
        ...b.map((t, i): [string, number, number] => [t, 155, 434 + i * 14]), ...c.map((t, i): [string, number, number] => [t, 225, 434 + i * 14])],
    }).tab[0].redovi.slice(1);
    expect(tijelo(['1,2', '3,4'], ['0,5', '0,6'])).toEqual([['Medju', '1,2', '0,5'], ['Unutar', '3,4', '0,6']]);
    expect(tijelo(['1,2'], ['opis u', 'dva retka'])).toEqual([['Medju Unutar', '1,2', 'opis u dva retka']]);
  });

  it('rijec prelomljena u uskoj celiji spaja se, a dvije cijele rijeci ostaju dvije', () => {
    const poznate = new Set(['potvrdjena', 'zavisne', 'varijable', 'na']);
    const spojevi = (sirina: number, ...t: string[]): number[] => [...prelomiUsredRijeci(uRetke(t.flatMap((q, i) => pis(q, 75, 100 + i * 14)), [], (v) => v), sirina, (w) => (poznate.has(w) ? 0 : 1))];
    expect(spojevi(42, 'potvrdje', 'na')).toEqual([1]);
    expect(spojevi(32, 'prekom', 'jerno')).toEqual([1]);
    expect(spojevi(17, '3,1', '4')).toEqual([1]);
    expect(spojevi(46, 'zavisne', 'varijable')).toEqual([]);
    expect(spojevi(36, 'zavisne', 'varijable')).toEqual([]);
    expect(spojevi(90, 'potvrdje', 'na')).toEqual([]);
    expect(spojevi(35, 'nadzor', 'Velik')).toEqual([]);
  });
});

describe('adrese iz PDF-a', () => {
  /** Retci od lijevog ruba 72, znak je sirok 6; vraca retke koji nastavljaju adresu iznad. */
  const nastavci = (desno: number, ...t: string[]): number[] => spojiAdrese(uRetke(t.flatMap((q, i) => redak(100 + i * 20, q)), [], (v) => v), desno).flatMap((r, i) => (r.r[0].spojena ? [i] : []));

  it('adresa puna do ruba nastavlja se u iducem retku, i kroz vise redaka', () => {
    expect(nastavci(72 + 24 * 6 + 3, 'https://example.org/abcd', 'efghijklmnopqrstuvwxyzab', 'cd kraj')).toEqual([1, 2]);
  });

  it('iza adrese koja ne puni redak, u kojoj ima mjesta ili za kojom slijedi pristup, ostaje razmak', () => {
    expect(nastavci(72 + 30 * 6, 'https://example.org/abcd', 'nova recenica')).toEqual([]);
    expect(nastavci(72 + 24 * 6 + 3, 'https://example.org/abcd', 'Pristupljeno 3. 5. 2026.')).toEqual([]);
    expect(nastavci(72 + 24 * 6 + 3, 'https://example.org/abcd', 'https://example.org/druga')).toEqual([]);
    expect(nastavci(72 + 24 * 6 + 3, 'promet gradova i mjestaaa', 'raste')).toEqual([]);
  });

  it('oznaka doi na kraju retka cuva razmak iz Worda, a LaTeX je lomi bez razmaka', () => {
    const o = { rijecnik: new Set<string>(), dijeli: false };
    expect(spojRedaka('Promet. doi:', '10.1234/abc', o).razmak).toBe(true);
    expect(spojRedaka('Promet. doi:', '10.1234/abc', { ...o, latex: true }).razmak).toBe(false);
    expect(spojRedaka('https://example.org/a/;', 'https://example.org/b/', o).razmak).toBe(true);
    expect(spojRedaka('https://doi.org/', '10.1234/abc', o).razmak).toBe(false);
  });
});

describe('odlomci naslovnice i vise redaka jednog odlomka', () => {
  /** Rad kojem prva stranica nosi zadane retke [tekst, lijevo, velicina], razmaknute 20 tocaka, a ostale obicnu prozu. */
  const prva = (...r: [string, number, number?][]): string[] => sloziRad({
    opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }],
    stranice: Array.from({ length: 5 }, (_v, p): SirovaStranica => ({
      w: 570, h: 842, crte: [], crtezi: [], zakrenutih: 0, slike: [],
      znakovi: p ? [...Array(30).keys()].flatMap((i) => redak(100 + i * 20)) : r.flatMap(([t, x, s = 12], i) => redak(100 + i * 20, t).map((z) => ({ ...z, x0: z.x0 - 72 + x, x1: z.x1 - 72 + x, s }))),
    })),
  }).elementi.flatMap((e) => (e.vrsta === 'p' && e.stranica === 0 ? [e.tekst] : []));

  it('mentor i student su dva odlomka, a obican redak iza prelomljenog nije nov', () => {
    const mentor = `Mentor: ${'doc. dr. sc. Ivan Horvat '.repeat(3)}`.slice(0, 68);
    expect(prva([mentor, 72], ['Student: Ana Kovac', 72])).toEqual([mentor.trim(), 'Student: Ana Kovac']);
    const puni = PROZA.replace('promet', 'razvoj');
    expect(prva([puni, 72], ['studentima je promet vazan', 72])).toEqual([`${puni} studentima je promet vazan`]);
  });

  it('naslov na istoj sredini ostaje jedan odlomak, a podnaslov velikim slovom ostaje zaseban', () => {
    const prvi = 'PROMET GRADOVA I USLUGE IZVAN SREDISTA MJESTA NAKON VELIKE I DUGE OBNOVE'.slice(0, 69);
    const x = (t: string): number => 285 - t.length * 3;
    expect(prva([prvi, x(prvi), 16], ['PREMA NOVOM PLANU', x('PREMA NOVOM PLANU'), 16])).toEqual([`${prvi} PREMA NOVOM PLANU`]);
    const mali = 'Promet gradova i usluge izvan sredista mjesta nakon velike i duge obnove'.slice(0, 69);
    expect(prva([mali, x(mali), 16], ['Studija ceste', x('Studija ceste'), 16])).toHaveLength(2);
  });

  it('viseci odlomak s punim prvim retkom je jedan, a uvucen odlomak iza kratkog retka je nov', () => {
    expect(prva([PROZA.replace('promet', 'razvoj'), 72], [PROZA.slice(0, 40), 108])).toHaveLength(1);
    expect(prva([`${PROZA.slice(0, 40)}.`, 72], [PROZA.slice(0, 40), 108])).toHaveLength(2);
  });
});

describe('ponovljen red naziva stupaca', () => {
  /** Rad u kojem stranice od druge nadalje pocinju istim retkom u tri stupca, a ispod njega stoji `ispod`. */
  const vrh = (ispod: (y: number, p: number) => Znak[]): string => sloziRad({
    opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }],
    stranice: Array.from({ length: 6 }, (_v, p): SirovaStranica => ({
      w: 570, h: 842, crte: [], crtezi: [], zakrenutih: 0, slike: [],
      znakovi: p ? [...stupci(70, 'Oznaka', 'Naziv', 'Kolicina'), ...ispod(90, p), ...[...Array(28).keys()].flatMap((i) => redak(150 + i * 20))] : [...Array(30).keys()].flatMap((i) => redak(100 + i * 20)),
    })),
  }).elementi.flatMap((e) => (e.vrsta === 'p' ? [e.tekst] : [])).join('\n');
  const stupci = (y: number, ...t: string[]): Znak[] => t.flatMap((q, i) => redak(y, q).map((z) => ({ ...z, x0: z.x0 + i * 150, x1: z.x1 + i * 150 })));

  it('nad stupcima tablice bez crta ostaje u tekstu, a isti redak nad prozom je zaglavlje stranice', () => {
    expect(vrh((y, p) => [...stupci(y, `A${p}`, 'grad', '12'), ...stupci(y + 20, `B${p}`, 'selo', '34')]).split('Kolicina')).toHaveLength(6);
    expect(vrh((y) => [...redak(y), ...redak(y + 20)])).not.toContain('Kolicina');
  });

  it('godina na dnu naslovnice ostaje, a broj stranice na istom mjestu ne', () => {
    const dno = (t: (p: number) => string): string => sloziRad({
      opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }],
      stranice: Array.from({ length: 6 }, (_v, p): SirovaStranica => ({
        w: 570, h: 842, crte: [], crtezi: [], zakrenutih: 0, slike: [], znakovi: [...[...Array(30).keys()].flatMap((i) => redak(100 + i * 20)), ...redak(780, t(p))],
      })),
    }).elementi.flatMap((e) => (e.vrsta === 'p' ? [e.tekst] : [])).join('\n');
    expect(dno((p) => (p ? `${p + 1}` : '2023'))).toContain('2023');
    expect(dno((p) => `${2023 + p}`)).not.toContain('2023');
  });
});

describe('crtica i tocka na granici retka', () => {
  it('crtica koja pripada rijeci ostaje, a rastavljena rijec je gubi', () => {
    const crtica = (a: string, b: string, ...rijeci: string[]): boolean => !spojRedaka(a, b, { rijecnik: new Set(rijeci), dijeli: true }).bezCrtice;
    expect(crtica('promet SAD-', 'a raste', 'sada')).toBe(true);
    expect(crtica('okvir rule-', 'of-law')).toBe(true);
    expect(crtica('okvir prometno-', 'gradskih mreza', 'prometno', 'gradskih')).toBe(true);
    expect(crtica('okvir prome-', 'ta', 'prometa')).toBe(false);
    expect(crtica('okvir automo-', 'bilskih mreza', 'bilskih')).toBe(false);
  });

  it('stavka sadrzaja vraca zavrsnu tocku samo kad je ima i naslov', () => {
    const stavke = (naslov: string): string[] => sloziRad({
      opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }, { ime: 'TimesNewRomanPS-BoldMT', type3: false, sirine: new Map() }],
      stranice: Array.from({ length: 5 }, (_v, p): SirovaStranica => ({
        w: 570, h: 842, crte: [], crtezi: [], zakrenutih: 0, slike: [],
        znakovi: p === 0 ? ['Sadrzaj'.replace('z', 'ž'), '1. Uvod', '2. Promet do 2014', '3. Grad'].flatMap((t, i) => redak(100 + i * 20, i ? t.padEnd(70, '.') + (i + 1) : t))
          : [...redak(100, ['', '1. Uvod', naslov, '3. Grad', 'Prilog'][p]).map((z) => ({ ...z, f: 1, s: 14 })), ...[...Array(28).keys()].flatMap((i) => redak(140 + i * 20))],
      })),
    }).elementi.flatMap((e) => (e.vrsta === 'p' && e.sadrzaj ? [e.tekst] : []));
    expect(stavke('2. Promet do 2014.')).toEqual(['1. Uvod', '2. Promet do 2014.', '3. Grad']);
    expect(stavke('2. Promet do 2014')).toEqual(['1. Uvod', '2. Promet do 2014', '3. Grad']);
  });
});
