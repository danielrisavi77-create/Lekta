// @vitest-environment node
/** Profil bez potvrdjene vrijednosti margina: neobicna margina je vidljiva napomena, nikad bodovana. */
import { describe, expect, it } from 'vitest';
import { evaluateMargins } from '../src/scoring/evaluate/margins';

const profil = { checkMargins: false, margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 } };
const ocijeni = (left: number, right: number) =>
  evaluateMargins([{ margins: { top: 2.5, bottom: 2.5, left, right } }] as never, profil, 0.12).check;

describe('neobicne margine bez potvrdjenog pravila', () => {
  it('1,5 i 4 cm daju informativan nalaz s izmjerenim stranama, bez bodova', () => {
    const c = ocijeni(1.5, 4);
    expect(c).toMatchObject({ max: 0, scored: false, issue: { severity: 'info' } });
    expect(c.issue?.detail).toContain('desno 4,00 cm; 1. sekcija: lijevo 1,50 cm');
  });

  it.each([[2, 2], [2.54, 2.54], [3.5, 2.5]])('NEGATIVNA KONTROLA: uobicajene %s i %s cm ne daju nalaz', (l, r) => {
    expect(ocijeni(l, r).issue).toBeNull();
  });
});
