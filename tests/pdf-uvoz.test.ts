/**
 * Uvoz PDF-a (LaTeX, LibreOffice i ostali). Svi PDF-ovi su izmisljeni i nastali su iz izvora s poznatim
 * mjerama: `latex-stari-dijakritici` (report, 10 pt, 3 cm, \onehalfspacing, OT1 s rastavljenim naglascima,
 * fusnote ispocetka po poglavlju), `latex-dvostrano` (Times, 12 pt, rubovi 3,5 i 2 cm, prored 1,5) i
 * `libreoffice` (Arial 11, 1,5, rubovi 2,5/2/2,5/3 cm).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { ZipReader } from '../src/docx/parser';
import { PDF_GRANICE, pdfToDocx, PdfUvozGreska, type PdfImport } from '../src/import/pdf';
import { pdfToDocxUPozadini } from '../src/import/pdf/pdf-uvoz-client';
import { opisiFont, prepoznajProgram, slozi, velicina } from '../src/import/pdf/fontovi';
import { nemjerljivoZaRad, NEMJERLJIVO_UVIJEK } from '../src/import/pdf/nemjerljivo';
import { izracunajProred, oznaciNaslove, sloziRad, spojRedaka, type Element, type Rad } from '../src/import/pdf/raspored';
import { sloziDijakritike, uRetke } from '../src/import/pdf/retci';
import { nadjiTablice, tekstCelije } from '../src/import/pdf/tablice';
import type { Okvir, PdfTablica, SirovaStranica, Znak } from '../src/import/pdf/tipovi';
import { allCheckIds } from '../src/scoring/check-id-registry';

const pdf = (ime: string): Uint8Array => new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'pdf', `${ime}.pdf`)));
const spremno = new Map<string, Promise<PdfImport>>();
const uvoz = (ime: string): Promise<PdfImport> => {
  if (!spremno.has(ime)) spremno.set(ime, pdfToDocx(pdf(ime)));
  return spremno.get(ime) as Promise<PdfImport>;
};
const dio = async (p: PdfImport, ime: string): Promise<string> => new ZipReader(p.docxBytes.slice().buffer as ArrayBuffer).text(ime);
const tekst = (xml: string): string => [...xml.matchAll(/<w:p>.*?<\/w:p>/gs)].map((m) => [...m[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join('')).join('\n');
const naslovi = (xml: string): string[] => [...xml.matchAll(/<w:p><w:pPr><w:pStyle w:val="Heading(\d)"\/>.*?<\/w:p>/gs)].map((m) => `${m[1]} ${tekst(m[0])}`);
const broj = (xml: string, uzorak: RegExp): number => (xml.match(uzorak) ?? []).length;
const tekstTablice = (t: PdfTablica): string[][] => t.redovi.map((r) => r.map(tekstCelije));
const margine = (xml: string): number[] => ['top', 'right', 'bottom', 'left'].map((k) => Number(new RegExp(`w:${k}="(\\d+)"`).exec(/<w:pgMar[^>]*>/.exec(xml)?.[0] ?? '')?.[1]) / 567);
const greska = async (obecanje: Promise<unknown>): Promise<string> => obecanje.then(() => 'bez greske', (e: unknown) => (e instanceof PdfUvozGreska ? e.kod : String(e)));

describe('uvoz PDF-a: LaTeX', () => {
  it('slaze rastavljene dijakritike i ligature', async () => {
    const t = tekst(await dio(await uvoz('latex-stari-dijakritici'), 'word/document.xml'));
    expect(t).toContain('čita li uvoz naša slova: čaša, ćuk, đak, šuma i žaba');
    expect(t).toContain('afirmacija i flota');
    expect(t).not.toMatch(/[ˇ´¯ﬁﬂ]/u);
  });

  it('mjeri font, velicinu i prored', async () => {
    const p = await uvoz('latex-stari-dijakritici');
    const stilovi = await dio(p, 'word/styles.xml');
    expect(p.producer).toBe('latex');
    expect(p.pages).toBe(6);
    expect(stilovi).toContain('w:ascii="Latin Modern"');
    expect(stilovi).toContain('<w:sz w:val="20"/>');
    expect(stilovi).toContain('w:line="360"');
    // Matematika nema vlastiti font pa ne ulazi u udio osnovnog fonta.
    expect(await dio(p, 'word/document.xml')).not.toMatch(/CMMI|CMSY/);
  });

  it('prepoznaje naslove, sadrzaj, natuknice i tablicu s tri crte', async () => {
    const xml = await dio(await uvoz('latex-stari-dijakritici'), 'word/document.xml');
    expect(naslovi(xml)).toEqual(['1 Sadržaj', '1 1. Uvod', '1 2. Čuđa', '2 2.1 Čuđa u vodi', '1 3. Uvod dva', '1 Literatura']);
    expect(broj(xml, /w:val="TOC\d"/g)).toBe(4);
    expect(tekst(xml)).toContain('\nprva natuknica\ndruga natuknica');
    expect(broj(xml, /<w:numPr>/g)).toBe(2);
    expect(broj(xml, /<w:tbl>/g)).toBe(1);
    expect(broj(xml, /<w:tr>/g)).toBe(3);
  });

  it('fusnote koje pocinju ispocetka dobivaju jedinstven broj, a stavke sadrzaja nisu fusnote', async () => {
    const p = await uvoz('latex-stari-dijakritici');
    expect([...(await dio(p, 'word/document.xml')).matchAll(/footnoteReference w:id="(\d+)"/g)].map((m) => m[1])).toEqual(['1', '2', '3']);
    expect(tekst(await dio(p, 'word/footnotes.xml'))).toMatch(/Ana i Nina\.\n.*Nina i Ana\.\n.*Ana ina\./);
  });

  it('dvostrani slog: rubovi neparne stranice, metricki Times, okvir nije tablica', async () => {
    const p = await uvoz('latex-dvostrano');
    const xml = await dio(p, 'word/document.xml');
    [2.5, 2, 2.5, 3.5].forEach((m, i) => expect(margine(xml)[i]).toBeCloseTo(m, 1));
    expect(await dio(p, 'word/styles.xml')).toContain('w:ascii="Times New Roman"');
    expect(broj(xml, /<w:tbl>/g)).toBe(0);
    expect(tekst(xml)).toContain('Ovaj okvir nije tablica.');
    expect(tekst(xml)).toContain('međusobnim');
    // Rijec prelomljena crticom ponovno je cijela.
    expect(tekst(xml)).not.toMatch(/\p{Ll}- ?\n?\p{Ll}{2}/u);
    expect(await dio(p, 'word/footer1.xml')).toContain('PAGE');
    expect(xml).toContain('w:fmt="decimal" w:start="2"');
  });
});

describe('uvoz PDF-a: LibreOffice kroz postojecu analizu', () => {
  it('mjere i struktura odgovaraju izvornom dokumentu', async () => {
    const p = await uvoz('libreoffice');
    const xml = await dio(p, 'word/document.xml');
    expect(p.producer).toBe('libreoffice');
    [2.5, 2, 2.5, 3].forEach((m, i) => expect(margine(xml)[i]).toBeCloseTo(m, 1));
    expect(naslovi(xml)).toEqual(['1 1. Uvod', '1 2. Razrada', '2 2.1. Šira slika', '1 3. Zaključak']);
    expect(broj(xml, /<w:tbl>/g)).toBe(1);
    expect(broj(xml, /<w:footnoteReference/g)).toBe(2);
    expect(await dio(p, 'word/footer1.xml')).toContain('w:jc w:val="right"');

    const r = await analyzeFixture(new File([p.docxBytes as BlobPart], 'interni.docx'), { profileId: 'pmf-fizika-graduate' }) as { checks: { id: string; status: string; detail: string }[] };
    const nalaz = (id: string): { status: string; detail: string } | undefined => r.checks.find((c) => c.id === id);
    expect(nalaz('format.font.dominant')?.detail).toContain('Arial');
    expect(nalaz('format.size.body')?.detail).toContain('11 pt');
    expect(nalaz('format.spacing.body')?.status).toBe('pass');
    expect(nalaz('format.justify.body')?.status).toBe('pass');
    expect(nalaz('page.numbers.present')?.status).toBe('pass');
    expect(nalaz('element.table.caption')?.status).toBe('pass');
  });

  it('isti ulaz daje iste bajtove i ne dira predani spremnik', async () => {
    const ulaz = pdf('libreoffice');
    const duljina = ulaz.length;
    const a = await pdfToDocx(ulaz);
    expect(ulaz.length).toBe(duljina);
    expect(Buffer.from((await pdfToDocx(ulaz)).docxBytes).equals(Buffer.from(a.docxBytes))).toBe(true);
  });
});

describe('uvoz PDF-a: jasno odbijanje', () => {
  it('sken, sifriran, ostecen i datoteka koja nije PDF', async () => {
    expect(await greska(pdfToDocx(pdf('sken')))).toBe('skeniran');
    expect(await greska(pdfToDocx(pdf('sifriran')))).toBe('sifriran');
    expect(await greska(pdfToDocx(pdf('libreoffice').slice(0, 3000)))).toBe('ostecen');
    expect(await greska(pdfToDocx(new TextEncoder().encode('PK obican tekst')))).toBe('nije-pdf');
    await expect(pdfToDocx(pdf('sken'))).rejects.toThrow('skeniran');
  });

  it('granice stranica, velicine, teksta i vremena te prekid', async () => {
    const p = pdf('libreoffice');
    expect(await greska(pdfToDocx(p, { granice: { stranica: 2 } }))).toBe('previse-stranica');
    expect(await greska(pdfToDocx(p, { granice: { bajtova: 100 } }))).toBe('prevelik');
    expect(await greska(pdfToDocx(p, { granice: { znakova: 50 } }))).toBe('prevelik');
    expect(await greska(pdfToDocx(p, { granice: { milisekundi: -1 } }))).toBe('isteklo');
    expect(await greska(pdfToDocx(p, { signal: AbortSignal.abort() }))).toBe('prekinuto');
  });
});

describe('uvoz PDF-a: radnik u pozadini', () => {
  let ugasenih = 0;
  /** Radnik koji na poruku odgovara zadanim; bez odgovora stoji, kao zaglavljen PDF. */
  const podmetni = (odgovor?: (w: { onmessage?: (e: { data: unknown }) => void; onerror?: (e: { preventDefault: () => void }) => void }) => void): void => {
    ugasenih = 0;
    vi.stubGlobal('Worker', class {
      onmessage = undefined;
      onerror = undefined;
      postMessage(): void { if (odgovor) queueMicrotask(() => odgovor(this)); }
      terminate(): void { ugasenih++; }
    });
  };
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('prosljedjuje napredak i rezultat pa gasi radnika', async () => {
    const napredak: number[] = [];
    podmetni((w) => { w.onmessage?.({ data: { type: 'progress', udio: 0.5 } }); w.onmessage?.({ data: { type: 'result', result: { pages: 3 } } }); });
    expect(await pdfToDocxUPozadini(new Blob(['%PDF-1.7']), { onProgress: (u) => napredak.push(u) })).toEqual({ pages: 3 });
    expect([napredak, ugasenih]).toEqual([[0.5], 1]);
  });

  it('greska, pad, prekid i istek vremena odbijaju poziv i gase radnika', async () => {
    podmetni((w) => w.onmessage?.({ data: { type: 'error', kod: 'sifriran', message: 'PDF je zaštićen lozinkom.' } }));
    expect([await greska(pdfToDocxUPozadini(new Blob(['a']))), ugasenih]).toEqual(['sifriran', 1]);
    podmetni((w) => w.onerror?.({ preventDefault: () => undefined }));
    await expect(pdfToDocxUPozadini(new Blob(['a']))).rejects.toThrow('u ovom pregledniku');
    podmetni();
    const prekid = new AbortController();
    const ceka = greska(pdfToDocxUPozadini(new Blob(['a']), { signal: prekid.signal }));
    setTimeout(() => prekid.abort(), 5);
    expect([await ceka, ugasenih]).toEqual(['prekinuto', 1]);
    vi.useFakeTimers();
    podmetni();
    const istek = greska(pdfToDocxUPozadini({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) } as Blob));
    await vi.advanceTimersByTimeAsync(PDF_GRANICE.milisekundi + 1);
    expect([await istek, ugasenih]).toEqual(['isteklo', 1]);
  });
});

describe('uvoz PDF-a: nemjerljivo', () => {
  const rad = { fontNepoznat: false, rubSiguran: true } as Rad;
  it('svaki identitet postoji u registru i ima razlog', () => {
    const sve = { ...nemjerljivoZaRad({ ...rad, fontNepoznat: true, rubSiguran: false }, true) };
    expect(Object.keys(sve).filter((id) => !allCheckIds().includes(id))).toEqual([]);
    expect(Object.values(sve).every((r) => r.length > 20)).toBe(true);
  });
  it('font, velicina, prored i margine ostaju mjerljivi kad su izmjereni', () => {
    expect(Object.keys(nemjerljivoZaRad(rad, false))).toEqual(Object.keys(NEMJERLJIVO_UVIJEK));
    for (const id of ['format.font.dominant', 'format.size.body', 'format.spacing.body', 'page.margins', 'page.numbers.present']) {
      expect(NEMJERLJIVO_UVIJEK).not.toHaveProperty([id]);
    }
  });
  it('rad bez punih stranica nema mjerljive margine', async () => {
    expect((await uvoz('latex-stari-dijakritici')).unmeasurable).toContain('page.margins');
    expect((await uvoz('latex-dvostrano')).unmeasurable).not.toContain('page.margins');
  });
});

describe('uvoz PDF-a: pravila', () => {
  const z = (c: string, x0: number, y = 100, s = 10, w = 5): Znak => ({ c, x0, x1: x0 + w, y, s, f: 0, art: false, rub: false, h: 0 });
  const font = [{ ime: 'Arial', bold: false, italic: false, matematika: false, nepoznat: false }];
  const redak = (t: string, x: number, y: number): Znak[] => [...t].map((c, i) => z(c, x + i * 5, y));

  it('naglasak se slaze samo sa slovom ispod sebe', () => {
    expect(sloziDijakritike([z('ˇ', 10), z('c', 10)], []).map((q) => q.c)).toEqual(['č']);
    expect(sloziDijakritike([z('ˇ', 10), z('c', 40)], []).map((q) => q.c)).toEqual(['ˇ', 'c']);
    expect(slozi('d', '¯')).toBe('đ');
    expect(slozi('+', 'ˇ')).toBeNull();
    const crta: Okvir = { x0: 11, x1: 15, y0: 94, y1: 94.4 };
    expect(sloziDijakritike([z('d', 10)], [crta])[0].c).toBe('đ');
    expect(sloziDijakritike([z('d', 10)], [{ ...crta, y0: 101, y1: 101.4 }])[0].c).toBe('d');
  });

  it('crtica na kraju retka: spaja prelomljenu rijec, cuva složenicu', () => {
    const o = { rijecnik: new Set(['neformalne', 'društveno-politički']), dijeli: false };
    expect(spojRedaka('oblici nefor-', 'malne prakse', o)).toEqual({ razmak: false, bezCrtice: true });
    expect(spojRedaka('okvir društveno-', 'politički', o)).toEqual({ razmak: false, bezCrtice: false });
    expect(spojRedaka('jedan dva', 'tri', o)).toEqual({ razmak: true, bezCrtice: false });
    expect(spojRedaka('https://example.org/zbirka/', 'rad.html', o).razmak).toBe(false);
    expect(spojRedaka('https://example.org/zbirka', '(pristupljeno 3. 5. 2026.)', o).razmak).toBe(true);
  });

  it('naslov nije stavka popisa, redak tablice, komad adrese ni podebljan uvod recenice', () => {
    const odlomak = (...dijelovi: [string, boolean, number?][]): Element => ({
      vrsta: 'p', tekst: dijelovi.map(([t]) => t).join(''), dijelovi: dijelovi.map(([t, bold, vel = 12]) => ({ t, bold, vel })),
      naslov: 0, sadrzaj: 0, stranica: 3, poravnanje: 'left', uStupcima: false,
    } as unknown as Element);
    const obican = (): Element => odlomak(['Običan odlomak koji razdvaja naslove i zato je dovoljno dug da ne liči ni na što drugo.', false]);
    const redci: Element[] = [odlomak(['1. Uvod', true, 14]), obican(), odlomak(['Tehnički SEO', true, 11]), obican(),
      odlomak(['4. zastrašivanje stanovništva', true, 14]), obican(), odlomak(['III. završna', true]), obican(),
      odlomak(['170 Synchrotron', true, 14]), obican(), odlomak(['3 Cijev 1 ST 2 Postolje 1 St 37', false, 14]), obican(),
      odlomak(['of-Fixing-Defects [Pristupano 29.07.2024.]', true, 14]), obican(), odlomak(['Brzo odbacujuće prototipiranje ', true], ['koristi se', false]), obican(),
      odlomak(['3.1. Prednosti', true])];
    oznaciNaslove(redci, 12);
    expect(redci.flatMap((e) => (e.vrsta === 'p' && e.naslov ? [`${e.naslov} ${e.tekst}`] : []))).toEqual(['1 1. Uvod', '2 Tehnički SEO', '2 3.1. Prednosti']);
  });

  it('tablica prekinutih crta je jedna, dvije tablice s natpisom ostaju dvije, a prelomljena celija je jedan red', () => {
    const pis = (t: string, x: number, y: number): Znak[] => [...t].map((c, i) => z(c, x + i * 5, y));
    const vodoravna = (y: number, x1 = 300): Okvir => ({ x0: 70, x1, y0: y, y1: y + 0.5 });
    const okomita = (x: number, y0: number, y1: number): Okvir => ({ x0: x, x1: x + 0.5, y0, y1 });
    const komad = (y: number): Okvir[] => [vodoravna(y), vodoravna(y + 20), vodoravna(y + 40), okomita(70, y, y + 40), okomita(180, y, y + 40), okomita(300, y, y + 40)];
    const redci = (y: number): Znak[] => [...pis('Da', 80, y + 14), ...pis('12', 200, y + 14), ...pis('Ne', 80, y + 34), ...pis('7', 200, y + 34)];
    const nadji = (medju: string): string[][][] => {
      const s: SirovaStranica = { w: 595, h: 842, znakovi: [...redci(100), ...pis(medju, 75, 155), ...redci(165)], slike: [], crte: [...komad(100), ...komad(165)], crtezi: [], zakrenutih: 0 };
      return nadjiTablice(s, (znakovi) => uRetke(znakovi, [], (v) => v), () => uRetke(s.znakovi, [], (v) => v)).map(tekstTablice);
    };
    expect(nadji('Je li skrb potrebna?')).toEqual([[['Da', '12'], ['Ne', '7'], ['Je li skrb potrebna?', ''], ['Da', '12'], ['Ne', '7']]]);
    expect(nadji('Tablica 2. Druga')).toHaveLength(2);

    // Opis u sest redaka: vecina "redaka" ima samo jednu celiju, a crta dijeli svaki red tablice.
    const opis = ['jedan', 'dva', 'tri', 'cetiri', 'pet', 'sest'];
    const red = (naziv: string, y: number): Znak[] => [...pis(naziv, 75, y), ...opis.flatMap((t, i) => pis(t, 160, y + i * 12)), ...pis('P4', 270, y)];
    const znakovi = [...pis('Pojam', 75, 110), ...pis('Opis', 160, 110), ...pis('Br', 270, 110), ...red('Medij', 130), ...red('Izvor', 210)];
    const s: SirovaStranica = { w: 595, h: 842, znakovi, slike: [], crte: [100, 116, 196, 276].map((y) => vodoravna(y)), crtezi: [], zakrenutih: 0 };
    expect(nadjiTablice(s, () => [], () => uRetke(znakovi, [], (v) => v)).map(tekstTablice)).toEqual([[['Pojam', 'Opis', 'Br'], ['Medij', opis.join(' '), 'P4'], ['Izvor', opis.join(' '), 'P4']]]);
  });

  it('pitanja iz ankete i ispis koda nisu poglavlja, a pravo poglavlje izvan sadrzaja ostaje', () => {
    const p = (tekst: string, vel = 12, sadrzaj = 0, stranica = 5): Element => ({
      vrsta: 'p', tekst, naslov: 0, sadrzaj, stranicaStavke: '', poravnanje: 'left', visecaUvlaka: false, uStupcima: false, novaStranica: false, stranica,
      dijelovi: [{ t: tekst, font: '', vel, bold: vel > 12, italic: false, indeks: false }],
    });
    const rad: Element[] = [
      ...['1. Uvod', '2. Metode', 'Literatura'].map((t) => p(t, 12, 1, 1)),
      p('1. Uvod', 14), p('Obican tekst.'), p('2. Metode', 14), p('Obican tekst.'), p('3. Rezultati', 14), p('Obican tekst.'),
      p('CREATE VIEW Prikaz AS', 13), p('FROM Komponenta', 13), p('Obican tekst.'),
      p('Literatura', 14), p('Obican tekst.'), p('4. Spol', 14), p('Obican tekst.'), p('2. Koliko cesto recikliras?', 14),
    ];
    oznaciNaslove(rad, 12);
    expect(rad.flatMap((e) => (e.vrsta === 'p' && e.naslov ? [e.tekst] : []))).toEqual(['1. Uvod', '2. Metode', '3. Rezultati', 'Literatura']);
  });

  it('podcrtana poveznica u fusnoti nije crta iznad fusnota, a literatura s podnaslovom je numerirana', () => {
    const slova = (t: string, y: number, s: number): Znak[] => [...t].map((c, i) => z(c, 72 + i * s * 0.45, y, s, s * 0.45));
    const stranica = (redci: [string, number, number][], crte: Okvir[] = []): SirovaStranica => ({
      w: 595, h: 842, znakovi: redci.flatMap(([t, y, s]) => slova(t, y, s)), slike: [], crte, crtezi: [], zakrenutih: 0,
    });
    const tekst = Array.from({ length: 12 }, (_, i): [string, number, number] => [`Ovo je obican redak teksta rada koji ispunjava cijelu sirinu stranice ${'abcdefghijkl'[i]}`, 100 + i * 20, 12]);
    const rad = sloziRad({
      opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }],
      stranice: [
        stranica(tekst), stranica([...tekst, ['1 Autor A, Prvo djelo, Zagreb, 2020.', 700, 10], ['2 Autor B, Drugo djelo, dostupno na:', 712, 10], ['https://hrcak.srce.hr/clanak', 724, 10], ['3 Autor C, Trece djelo, Split, 2021.', 736, 10]],
          [{ x0: 72, x1: 198, y0: 726, y1: 726.5 }]),
        stranica([['Literatura', 100, 16], ['Knjige i clanci', 130, 12], ['1. Autor, A. (2020). Prvo djelo. Zagreb.', 150, 12], ['2. Autor, B. (2021). Drugo djelo. Split.', 170, 12]]),
      ],
    });
    expect(rad.fusnote.map((f) => f.dijelovi.map((d) => d.t).join('').trim().slice(0, 7))).toEqual(['Autor A', 'Autor B', 'Autor C']);
    const odlomci = rad.elementi.flatMap((e) => (e.vrsta === 'p' ? [e.tekst] : []));
    expect(odlomci.slice(-4)).toEqual(['Literatura', 'Knjige i clanci', '1. Autor, A. (2020). Prvo djelo. Zagreb.', '2. Autor, B. (2021). Drugo djelo. Split.']);
  });

  it('prored: Wordov visekratnik i LaTeXov baselineskip', () => {
    expect(izracunajProred(20.7, 12, 12, false, 1.149)).toBe(1.5);
    expect(izracunajProred(13.8, 12, 12, false, 1.149)).toBe(1);
    expect(izracunajProred(14.45, 11.955, 12, true, 1.15)).toBe(1);
    expect(izracunajProred(17.93, 11.955, 12, true, 1.15)).toBe(1.5);
    expect(izracunajProred(21.67, 11.955, 12, true, 1.15)).toBe(1.5);
    expect([velicina(10.909, true), velicina(11.955, true), velicina(11.04, false)]).toEqual([11, 12, 11]);
  });

  it('font bez imena prepoznaje po sirinama, a nepoznat ne pogadja', () => {
    const f = (ime: string, w: Record<string, number>) => ({ ime, type3: false, sirine: new Map(Object.entries(w)) });
    const times = { a: 444, e: 444, i: 278, n: 500, o: 500, s: 389, r: 333 };
    expect(opisiFont(f('CIDFont+F1', times))).toMatchObject({ ime: 'Times New Roman', bold: false, nepoznat: false });
    expect(opisiFont(f('CIDFont+F1', { a: 700, e: 700, i: 700, n: 700, o: 700, s: 700, r: 700 })).nepoznat).toBe(true);
    expect(opisiFont(f('NimbusRomNo9L-Medi', {}))).toMatchObject({ ime: 'Times New Roman', bold: true });
    expect(opisiFont(f('CMMI10', {})).matematika).toBe(true);
    // Rad kojem je pretvornik prebrisao metapodatke odaju LaTeXovi fontovi.
    expect(prepoznajProgram({ opisPrograma: 'GPL Ghostscript', fontovi: [f('CharterBT-Roman', {}), f('CMMI10', {}), f('CMSY8', {})] })).toBe('latex');
    expect(prepoznajProgram({ opisPrograma: 'GPL Ghostscript', fontovi: [f('CharterBT-Roman', {})] })).toBe('drugo');
  });

  it('tablica trazi mrezu s tekstom; okvir oko teksta nije tablica', () => {
    const v = (y: number): Okvir => ({ x0: 50, x1: 250, y0: y, y1: y + 0.5 });
    const o = (x: number): Okvir => ({ x0: x, x1: x + 0.5, y0: 80, y1: 140 });
    const znakovi = [...redak('aa', 60, 100), ...redak('bb', 160, 100), ...redak('cc', 60, 130), ...redak('dd', 160, 130)];
    const s = (crte: Okvir[]): SirovaStranica => ({ w: 595, h: 842, znakovi, slike: [], crte, crtezi: [], zakrenutih: 0 });
    const trazi = (crte: Okvir[]) => nadjiTablice(s(crte), (q) => uRetke(q, font, (x) => x), () => uRetke(znakovi, font, (x) => x));
    expect(tekstTablice(trazi([v(80), v(110), v(140), o(50), o(150), o(250)])[0])).toEqual([['aa', 'bb'], ['cc', 'dd']]);
    expect(trazi([v(80), v(140), o(50), o(250)])).toEqual([]);
  });
});
