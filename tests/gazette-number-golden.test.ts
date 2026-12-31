// @vitest-environment node
// Golden zatecenog ponasanja (src/citations/CLAUDE.md): brojevi na zasebnim zavrsnim recima iza
// potpunog broja glasila ne ulaze u zapis. Zapisi su izmisljeni.
import { describe, expect, it } from 'vitest';
import { extractReferences } from '../src/citations/author-year';

const zapisi = (...redci: string[]): string[] => {
  const odlomci = [{ index: 1, text: 'Literatura', headingLevel: 1 }, ...redci.map((text, i) => ({ index: i + 2, text }))];
  return extractReferences(odlomci, 'hr').entries.map((e: { text: string }) => e.text);
};
const zakon = (kraj: string): string => `Izmišljeni zakon, Narodne novine br. 12/20, ${kraj}`;

describe('broj glasila na kraju popisa literature', () => {
  it.each(['3/21.', '123/21.', '123/2021.', '1234567/2021.'])('zavrsni brojevi iza potpunog broja %s ne ulaze u zapis', (kraj) => {
    expect(zapisi(zakon(kraj), '7', '8')).toEqual([zakon(kraj)]);
  });

  it.each(['123/2021', '123/2.', '/2021.', '123/20215.'])('kraj %s nije potpun broj glasila, pa se redak lijepi na zapis', (kraj) => {
    expect(zapisi(zakon(kraj), '7')).toEqual([`${zakon(kraj)} 7`]);
  });

  // Izraz s \d+ ispred kose crte krece iznova od svake znamenke: 100 000 znamenki trajalo je oko 8 s.
  it('dug niz znamenki cita se u linearnom vremenu', () => {
    const pocetak = performance.now();
    expect(zapisi(zakon('0'.repeat(100_000)), '7')).toHaveLength(1);
    expect(performance.now() - pocetak).toBeLessThan(2000);
  });
});
