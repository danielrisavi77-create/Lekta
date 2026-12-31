/**
 * Vjernost teksta pri uvozu PDF-a: nista ne nestaje na vrhu stranice, a rijeci, adrese, navodi i odlomci ostaju cijeli.
 * Sve stranice su izmisljene i slozene znak po znak. Uz svaki popravak stoje susjedni oblici koje ne smije dirati.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { procitajPdf } from '../src/import/pdf/citac';
import { sloziRad, spojRedaka, type Rad } from '../src/import/pdf/raspored';
import type { Okvir, SirovaStranica, Znak } from '../src/import/pdf/tipovi';

const L = 72;
const R = 523;
const KORAK = 20;

interface R1 { t: string; y: number; x0?: number; x1?: number; s?: number }
/** Znakovi retka; uz `x1` razvuceni su tocno do njega, kao u obostrano poravnatom odlomku. */
const znakovi = ({ t, y, x0 = L, x1, s = 12 }: R1): Znak[] => {
  const w = x1 === undefined ? s * 0.45 : (x1 - x0) / t.length;
  return [...t].map((c, i) => ({ c, x0: x0 + i * w, x1: x0 + (i + 1) * w, y, s, f: 0, art: false, rub: false, h: 0 }));
};
const stranica = (retci: R1[], crte: Okvir[] = []): SirovaStranica => ({ w: 595, h: 842, znakovi: retci.flatMap(znakovi), slike: [], crte, crtezi: [], zakrenutih: 0 });
const slozi = (stranice: SirovaStranica[]): Rad => sloziRad({
  opisPrograma: 'Word', bezZapisa: 0, nevidljivih: 0, fontovi: [{ ime: 'TimesNewRomanPSMT', type3: false, sirine: new Map() }], stranice,
});
const odlomci = (rad: Rad): string[] => rad.elementi.flatMap((e) => (e.vrsta === 'p' ? [e.tekst] : []));

const RIJECI = ['promet', 'gradova', 'opisuje', 'razvoj', 'usluga', 'izvan', 'sredista', 'mjesta', 'nakon', 'obnove', 'mreza', 'cesta', 'prema', 'novom', 'planu', 'uprave'];
/** Redak proze bez interpunkcije, razlicit za svaki redni broj, 58 do 66 znakova. */
const proza = (n: number): string => {
  let t = `r${String.fromCharCode(97 + Math.floor(n / 26), 97 + (n % 26))}`;
  for (let i = 0; t.length < 58; i++) t += ` ${RIJECI[(n * 7 + i * (3 + (n % 5))) % RIJECI.length]}`;
  return t;
};
/** Pun blok proze od retka `n`: svaki redak doseze desni rub. */
const blok = (n: number, koliko: number, y: number): R1[] => Array.from({ length: koliko }, (_, i) => ({ t: proza(n + i), y: y + i * KORAK, x1: R }));
const recenica = (n: number): string => `${proza(n)} kraj.`;
const velika = (n: number): string => `Ovdje ${proza(n)}`;

const vodoravna = (y: number, x0 = L, x1 = R): Okvir => ({ x0, x1, y0: y, y1: y + 0.5 });
const okomita = (x: number, y0: number, y1: number): Okvir => ({ x0: x, x1: x + 0.5, y0, y1 });
const mreza = (y: number): Okvir[] => [y, y + 24, y + 48].map((v) => vodoravna(v)).concat([L, 300, R].map((x) => okomita(x, y, y + 48)));
const celije = (y: number): R1[] => [{ t: 'Grad', y: y + 16, x0: 80 }, { t: 'Broj', y: y + 16, x0: 310 }, { t: 'Sisak', y: y + 40, x0: 80 }, { t: 'sedam', y: y + 40, x0: 310 }];
/** Rad od pet stranica; treca pocinje zadanim retcima i crtama, a ispod njih je proza. */
const saVrhom = (vrh: R1[], crte: Okvir[]): string[] => odlomci(slozi([
  stranica(blok(0, 20, 100)), stranica(blok(20, 20, 100)), stranica([...vrh, ...blok(40, 15, 300)], crte), stranica(blok(60, 20, 100)), stranica(blok(80, 20, 100)),
]));
/** Dvije skupine redaka na trecoj stranici, okruzene punim stranicama. */
const naStranici = (retci: R1[]): string[] => odlomci(slozi([
  stranica(blok(0, 20, 100)), stranica([...blok(20, 20, 100), { t: 'kraj prve cjeline.', y: 500 }]), stranica(retci),
]));
/** Proza koja na svakoj stranici stoji od vrha do dna; zadane su samo stranice od trece nadalje. */
const krozStranice = (...stranice: R1[][]): string[] => odlomci(slozi([
  stranica(blok(0, 20, 100)), stranica([...blok(20, 20, 100), { t: 'kraj prve cjeline.', y: 500 }]), ...stranice.map((r) => stranica(r)),
])).slice(2);

describe('vjernost uvoza PDF-a: zateceno ponasanje koje ostaje', () => {
  it('tekst izmisljenih radova', async () => {
    const zlatni = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'pdf', 'tekst.golden.json'), 'utf8')) as Record<string, string[]>;
    expect(Object.keys(zlatni)).toEqual(['latex-stari-dijakritici', 'latex-dvostrano', 'libreoffice']);
    for (const [ime, ocekivano] of Object.entries(zlatni)) {
      const rad = sloziRad(await procitajPdf(new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'pdf', `${ime}.pdf`)))));
      expect(ocekivano.length).toBeGreaterThan(10);
      expect(rad.elementi.map((e) => (e.vrsta === 'p' ? `${e.naslov}|${e.sadrzaj}|${e.stranica}|${e.tekst}` : e.vrsta))).toEqual(ocekivano);
    }
  });

  it('zaglavlje s crtom i dalje nije tekst rada, ni kad je ispod njega tablica', () => {
    const zaglavlje: R1 = { t: 'Drugo poglavlje o prometu', y: 60, x0: 200 };
    for (const crte of [[vodoravna(66)], [vodoravna(66), ...mreza(100)]]) {
      expect(saVrhom([zaglavlje, ...(crte.length > 1 ? celije(100) : [])], crte).join(' ')).not.toContain('Drugo poglavlje');
    }
  });

  it('crtica i adresa: rastavljena rijec, stanka, ispusteni dio slozenice i tekst iza adrese', () => {
    const o = { rijecnik: new Set(['neformalne']), dijeli: false };
    expect(spojRedaka('oblici nefor-', 'malne prakse', o)).toEqual({ razmak: false, bezCrtice: true });
    expect(spojRedaka('gradovi -', 'Sisak i Zadar', o).razmak).toBe(true);
    expect(spojRedaka('u razdoblju \u2013', '2019. godine', o).razmak).toBe(true);
    expect(spojRedaka('od 10-', 'do 20-godišnjih', o).razmak).toBe(true);
    expect(spojRedaka('https://example.org/zbirka-', '(pristupljeno 3. 5. 2026.)', o).razmak).toBe(true);
  });

  it('prave stavke popisa ostaju zasebne, i iza zatvorene zagrade', () => {
    expect(naStranici([
      { t: `${proza(40)} (Horvat, 2010: 18)`, y: 100, x1: R }, { t: '1) prva stavka', y: 120 }, { t: '2) druga stavka', y: 140 }, { t: 'a) treca stavka', y: 160 }, ...blok(41, 12, 220),
    ]).slice(2, 6)).toEqual([`${proza(40)} (Horvat, 2010: 18)`, '1) prva stavka', '2) druga stavka', 'a) treca stavka']);
  });

  it('odlomak s neporavnatim desnim rubom i recenica usred odlomka ostaju cijeli', () => {
    // Prvi redak zavrsava recenicu tocno na rubu, bez veceg razmaka: isti odlomak.
    const pun = [{ t: recenica(40), y: 100, x1: R }, { t: velika(41), y: 120, x1: R }, { t: 'i kraj.', y: 140 }];
    expect(naStranici([...pun, ...blok(43, 12, 200)])[2]).toBe(`${recenica(40)} ${velika(41)} i kraj.`);
    // Prvi redci ne dosezu rub, pa ni kratak redak s tockom nije dokaz kraja.
    const lijevo = [{ t: proza(40), y: 100, x1: R - 20 }, { t: recenica(41), y: 120, x1: R - 12 }, { t: velika(42), y: 140, x1: R - 9 }];
    expect(naStranici([...lijevo, ...blok(43, 12, 200)])[2]).toBe(`${proza(40)} ${recenica(41)} ${velika(42)}`);
  });

  it('na prijelomu stranice novi odlomak iza kratkog retka ostaje nov', () => {
    const kraj: R1 = { t: 'Zadnji redak odlomka je kratak.', y: 500 };
    expect(krozStranice([...blok(40, 20, 100), kraj], [{ t: velika(60), y: 100, x1: R }, ...blok(61, 19, 120)])).toHaveLength(2);
  });
});
