/** Sud nad numeriranim retcima koji nisu naslov; mutacije su u `tests/gate-mutations-stvarni-radovi.test.ts`. */
import type * as Lines from '../../src/repair/non-heading-lines';

const LEADER = ' .............. ';
export const NOT_HEADINGS = [
  '120 KS (90 kW)', '450 Nm', '1200 40 = 30', '7 Isto', '8 Isto, 45.', '9. Ibid., str. 12',
  '12 Horvatić, I. (2007). Povijest izmišljenog grada. Zagreb: Naklada. 54.',
  '13 „Izmišljeni ustav“, Enciklopedija, mrežno izdanje. Pristup ostvaren: 1.2.2025.',
  '14 Horvatić, Ivana. „Temelji uprave“. Časopis 2.',
];
export const HEADINGS = [
  '1. Uvod', '3 Kriza eura (2010)', '2 Hrvatska, Europa i svijet', '4 Isto i različito u školama', '5. Voltaža i struja',
  '2.1 Napon 220 V u kućanstvu', '6 KS kao mjera snage', '3. W = snaga motora 2 generacije',
];

export function nonHeadingProblems(mod: Pick<typeof Lines, 'isMeasurementLine' | 'isTypedFootnote' | 'brokenTocRows'>): string[] {
  const rejected = (text: string) => mod.isMeasurementLine(text) || mod.isTypedFootnote(text);
  const problems = [...NOT_HEADINGS.filter((t) => !rejected(t)).map((t) => `propušten: ${t}`), ...HEADINGS.filter(rejected).map((t) => `odbijen: ${t}`)];
  const toc = [`1. Uvod${LEADER}1`, '2. Dugačak naslov prvog poglavlja koji se', '', `lomi u dva retka${LEADER}4`, '2.1. Potpoglavlje bez vodilice 5', 'Fakultet I',
    `3. Kraj${LEADER}9`, '1. Uvod', 'Tekst rada.'].map((text) => ({ text }));
  const rows = [...mod.brokenTocRows(toc)].join();
  if (rows !== '1,4') problems.push(`sadržaj: ${rows}`);
  return problems;
}
