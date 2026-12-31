/**
 * Gard `heading-style-fixer`a nad laznim kandidatima (audit placenog popravka, 2026-12-09).
 *
 * Tablica scenarija nad `detectHeadingStructure`: zapisi literature, stavke rucnog sadrzaja nakon
 * sto je tabulator postao razmak, vodilice od tocaka i nastavak zapisa koji pocinje godinom ne
 * smiju biti predodabrani, a stvarni naslovi uz njih moraju ostati. Vraca popis problema; prazan
 * je cisto. Mutacije su u `tests/gate-mutations-repair-fixeri.test.ts`.
 */
import type { HeadingStructureParagraph, HeadingStructureResult } from '../../src/analysis/heading-structure';

export type DetectHeadingStructure = (paragraphs: HeadingStructureParagraph[], rules?: { maxLevel?: number }) => HeadingStructureResult;

const body = (index: number, text: string): HeadingStructureParagraph => ({ index, text, runs: [{ text, size: 12 }] });
const bold = (index: number, text: string): HeadingStructureParagraph => ({ index, text, runs: [{ text, size: 14, bold: true }] });
const heading = (index: number, text: string, level: number): HeadingStructureParagraph => ({ index, text, headingLevel: level, runs: [{ text, size: 14, bold: true }] });

export interface GuardScenario { name: string; paragraphs: HeadingStructureParagraph[]; selected: string[] }

/** Tekstovi su prepisani iz fixtura na kojima je audit izmjerio kvar. */
export const HEADING_GUARD_SCENARIOS: GuardScenario[] = [
  {
    name: 'effectus: literatura s Heading stilom',
    paragraphs: [
      heading(1, '1. Uvod', 1),
      body(2, 'Rad ispituje financijsku transparentnost malih drustava i njezine granice u praksi izvjestavanja.'),
      heading(3, 'Literatura', 1),
      body(4, '1. Akerlof, George A. „The Market for »Lemons«: Quality Uncertainty and the Market Mechanism”. The Quarterly Journal of Economics 84, br. 3 (1970): 488-500.'),
      body(5, '2. Bariše, Nikola. Financijsko izvješćivanje i povjerenje tržišta. Zagreb: Naklada Kolarić, 2019.'),
      body(6, '5. Freeman, R. Edward. Strategic Management: A Stakeholder Approach. Boston: Pitman, 1984.'),
      body(7, '6. Grgić, Luka. Financijska analiza za pravnike. Zagreb: Naklada Kolarić, 2023.'),
      // Zapis bez oblika "Prezime, Ime.": odbacuje ga samo polozaj u odjeljku literature.
      bold(8, '7. Hrvatska enciklopedija mrezno izdanje'),
    ],
    selected: [],
  },
  {
    name: 'zapis "Prezime, Ime." pod naslovom koji nije prepoznat kao literatura',
    paragraphs: [
      bold(1, '1. Uvod'),
      body(2, 'Rad ispituje financijsku transparentnost malih drustava i njezine granice u praksi izvjestavanja.'),
      bold(3, 'Korištena djela'),
      body(4, '2. Bariše, Nikola. Financijsko izvješćivanje i povjerenje tržišta. Zagreb: Naklada Kolarić, 2019.'),
    ],
    selected: ['1 1. Uvod'],
  },
  {
    name: 'effectus: rucna literatura bez stila',
    paragraphs: [
      bold(1, '1. Uvod'),
      body(2, 'Rad ispituje financijsku transparentnost malih drustava i njezine granice u praksi izvjestavanja.'),
      bold(3, '2. Teorijski okvir'),
      body(4, 'Teorija agencije objasnjava zasto uprava ima poticaj objavljivati vise od propisanog minimuma.'),
      bold(5, 'Literatura'),
      body(6, '2. Bariše, Nikola. Financijsko izvješćivanje i povjerenje tržišta. Zagreb: Naklada Kolarić, 2019.'),
      body(7, '6. Grgić, Luka. Financijska analiza za pravnike. Zagreb: Naklada Kolarić, 2023.'),
    ],
    selected: ['1 1. Uvod', '3 2. Teorijski okvir'],
  },
  {
    name: 'rucni sadrzaj nakon prvog prolaza (tabulator je razmak)',
    paragraphs: [
      // Prazni odlomci prekidaju niz stavki: odbacuje samo pravilo istoimenog naslova.
      bold(1, 'Pregled poglavlja'),
      body(2, '1. Uvod 3'),
      body(3, ''),
      body(4, '2. Razrada 7'),
      body(5, ''),
      body(6, '2.1. Pojmovni okvir 9'),
      heading(7, '1. Uvod', 1),
      body(8, 'Uvodni odlomak rada koji je dovoljno dug da bude tijelo teksta, a ne naslov poglavlja.'),
      heading(9, 'Razrada', 1),
      heading(10, 'Pojmovni okvir', 2),
    ],
    selected: [],
  },
  {
    name: 'vodilice od tocaka i godina kao broj',
    paragraphs: [
      bold(1, '1. UVOD..............................................................'),
      bold(2, '2.1. Naslov ……………………………………………..3'),
      body(3, '1995. Acta Theriologica, 44, 67-75.'),
      bold(4, '2. Agenda 2030'),
      body(5, 'Odlomak tijela koji je dovoljno dug da ne bude kandidat za naslov ni po jednom kriteriju.'),
    ],
    selected: ['4 2. Agenda 2030'],
  },
  {
    // manual-toc nakon prvog prolaza: izmedu "Sadrzaj" i stavki stoje TOC polje i umetnuti
    // obvezni dijelovi, pa stavke prepoznaje samo niz s rastucim brojevima stranica.
    name: 'rucni sadrzaj odvojen od naslova Sadrzaj',
    paragraphs: [
      bold(1, 'Sadrzaj'),
      body(2, 'Sadrzaj se azurira u Wordu: kartica Reference > Azuriraj tablicu.'),
      heading(3, 'sažetak / abstract', 1),
      heading(4, 'ključne riječi / keywords', 1),
      body(5, '1. Uvod 1'),
      body(6, '2. Pregled literature 3'),
      body(7, '2.1. Metode 7'),
      body(8, '3. Zakljucak 21'),
      heading(9, '1. Uvod', 1),
      body(10, 'Tijelo rada ispod rucnog sadrzaja, dovoljne duljine da ne prodje kao naslov poglavlja.'),
      bold(11, '2. Agenda 2030'),
      body(12, 'Drugi odlomak tijela, takodjer dovoljno dug da ne bude kandidat za naslov poglavlja.'),
      bold(13, '3. Strategija 2050'),
    ],
    selected: ['11 2. Agenda 2030', '13 3. Strategija 2050'],
  },
  {
    // Provjera Word stilova pitanja upitnika ne broji, pa ih ni popravak ne smije upisati kao Heading 1.
    // Hijerarhijski podnaslov u upitniku i poglavlje iza sljedeceg priloga ostaju naslovi.
    name: 'pitanja i rasponi odgovora u upitniku',
    paragraphs: [
      heading(1, 'Prilog 1. Anketni upitnik', 1),
      heading(2, 'A. Opci podaci', 2),
      body(3, '1. Spol'),
      body(4, 'zenski'),
      body(5, '2. Udaljenost od knjiznice'),
      body(6, '150 – 300 km'),
      body(7, '1.100 – 1.200 km'),
      bold(8, '2.1. Upute za ispunjavanje'),
      heading(9, 'Prilog 2. Dodatna analiza', 1),
      body(10, '1. Postupak'),
      body(11, 'Odlomak tijela koji je dovoljno dug da ne bude kandidat za naslov ni po jednom kriteriju.'),
    ],
    selected: ['8 2.1. Upute za ispunjavanje', '10 1. Postupak'],
  },
  {
    // Redak sadrzaja "Prilog 1. Anketni upitnik 45" ne otvara upitnik: inace bi sva poglavlja ispala.
    name: 'upitnik naveden u rucnom sadrzaju prije poglavlja',
    paragraphs: [
      body(1, 'Prilog 1. Anketni upitnik 45'),
      bold(2, '1. Uvod'),
      body(3, 'Odlomak tijela koji je dovoljno dug da ne bude kandidat za naslov ni po jednom kriteriju.'),
      bold(4, '2. Metoda'),
      body(5, 'Drugi odlomak tijela, takodjer dovoljno dug da ne bude kandidat za naslov poglavlja.'),
      heading(6, 'Prilog 1. Anketni upitnik', 1),
      body(7, '1. Spol'),
      body(8, 'zenski'),
    ],
    selected: ['2 1. Uvod', '4 2. Metoda'],
  },
  {
    name: 'upitnik ponovljen u popisu priloga na kraju rada',
    paragraphs: [
      bold(1, 'Prilog 1. Anketni upitnik'),
      body(2, '1. Spol'),
      body(3, 'zenski'),
      heading(4, 'Popis priloga', 1),
      body(5, 'Prilog 1. Anketni upitnik'),
    ],
    selected: [],
  },
];

export const selectedOf = (detect: DetectHeadingStructure, paragraphs: HeadingStructureParagraph[]): string[] =>
  detect(paragraphs, { maxLevel: 3 }).candidates.filter((c) => c.selectedByDefault).map((c) => `${c.paragraphIndex} ${c.text}`);

export function headingGuardProblems(detect: DetectHeadingStructure): string[] {
  return HEADING_GUARD_SCENARIOS.flatMap((s) => {
    const got = selectedOf(detect, s.paragraphs);
    return JSON.stringify(got) === JSON.stringify(s.selected) ? [] : [`${s.name}: ocekivano ${JSON.stringify(s.selected)}, dobiveno ${JSON.stringify(got)}`];
  });
}
