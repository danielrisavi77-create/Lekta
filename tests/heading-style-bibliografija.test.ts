/**
 * `heading-style-fixer`: zapis literature ne smije postati naslov (audit placenog popravka 2026-12-09).
 *
 * Odlomci su prepisani iz `tests/fixtures/docx-authored/effectus--seminar--diplomski--*.docx`, gdje
 * je popravak zapise "N. Prezime, Ime. ... godina." pretvarao u Heading1. GOLDEN biljezi koje je
 * kandidate detektor predodabirao prije popravka.
 */
import { describe, expect, it } from 'vitest';
import { detectHeadingStructure, type HeadingStructureParagraph } from '../src/analysis/heading-structure';

const body = (index: number, text: string): HeadingStructureParagraph => ({ index, text, runs: [{ text, size: 12 }] });
const heading = (index: number, text: string, level: number): HeadingStructureParagraph => ({ index, text, headingLevel: level, runs: [{ text, size: 14, bold: true }] });

/** Literatura s Word Heading stilom (effectus "uskladjen" i "word"). */
export const S_HEADING_LITERATURA: HeadingStructureParagraph[] = [
  heading(1, '1. Uvod', 1),
  body(2, 'Rad ispituje financijsku transparentnost malih drustava i njezine granice u praksi izvjestavanja.'),
  heading(3, 'Literatura', 1),
  body(4, '1. Akerlof, George A. „The Market for »Lemons«: Quality Uncertainty and the Market Mechanism”. The Quarterly Journal of Economics 84, br. 3 (1970): 488-500.'),
  body(5, '2. Bariše, Nikola. Financijsko izvješćivanje i povjerenje tržišta. Zagreb: Naklada Kolarić, 2019.'),
  body(6, '5. Freeman, R. Edward. Strategic Management: A Stakeholder Approach. Boston: Pitman, 1984.'),
  body(7, '6. Grgić, Luka. Financijska analiza za pravnike. Zagreb: Naklada Kolarić, 2023.'),
];

/** Isti zapisi bez ikakvog stila; naslov "Literatura" je samo podebljan (effectus "neuredan"). */
export const S_RUCNA_LITERATURA: HeadingStructureParagraph[] = [
  { index: 1, text: '1. Uvod', runs: [{ text: '1. Uvod', size: 14, bold: true }] },
  body(2, 'Rad ispituje financijsku transparentnost malih drustava i njezine granice u praksi izvjestavanja.'),
  { index: 3, text: '2. Teorijski okvir', runs: [{ text: '2. Teorijski okvir', size: 14, bold: true }] },
  body(4, 'Teorija agencije objasnjava zasto uprava ima poticaj objavljivati vise od propisanog minimuma.'),
  { index: 5, text: 'Literatura', runs: [{ text: 'Literatura', size: 14, bold: true }] },
  body(6, '2. Bariše, Nikola. Financijsko izvješćivanje i povjerenje tržišta. Zagreb: Naklada Kolarić, 2019.'),
  body(7, '6. Grgić, Luka. Financijska analiza za pravnike. Zagreb: Naklada Kolarić, 2023.'),
  body(8, '9. Kovačević, Sanja. Pravni okvir računovodstvenoga izvještavanja. Zagreb: Institut za poslovno pravo, 2018.'),
];

const selected = (paragraphs: HeadingStructureParagraph[]) =>
  detectHeadingStructure(paragraphs, { maxLevel: 3 }).candidates.filter((c) => c.selectedByDefault).map((c) => `${c.paragraphIndex} ${c.text.slice(0, 30)}`);

describe('heading-style-fixer: zapisi literature', () => {
  it('GOLDEN: zateceno ponasanje prije popravka (2026-12-09)', () => {
    expect(selected(S_HEADING_LITERATURA)).toEqual([
      '5 2. Bariše, Nikola. Financijsko',
      '6 5. Freeman, R. Edward. Strateg',
      '7 6. Grgić, Luka. Financijska an',
    ]);
    expect(selected(S_RUCNA_LITERATURA)).toEqual([
      '1 1. Uvod',
      '3 2. Teorijski okvir',
      '6 2. Bariše, Nikola. Financijsko',
      '7 6. Grgić, Luka. Financijska an',
      '8 9. Kovačević, Sanja. Pravni ok',
    ]);
  });
});
