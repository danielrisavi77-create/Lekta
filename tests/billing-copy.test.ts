/** Tekst o kupnji i cijena smiju se pojaviti samo kad je naplata ukljucena. */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { authIntroCopy, paywallCopy, tierMismatchCopy } from '../src/ui/billing-copy';

const KUPNJA = /kup(i|nj|it)|paket|cijen|€|\bEUR\b/i;

describe('tekstovi o kupnji', () => {
  it('besplatna beta: nijedan ne spominje kupnju, a cijena se ne slaze', () => {
    const ploca = vi.fn(() => '<b>9,99 €</b>');
    for (const t of [tierMismatchCopy(false), paywallCopy(false, ploca), authIntroCopy(false)]) expect(t).not.toMatch(KUPNJA);
    expect(ploca).not.toHaveBeenCalled();
  });

  it('naplata ukljucena: put do kupnje postoji', () => {
    for (const t of [tierMismatchCopy(true), paywallCopy(true, () => '<b>9,99 €</b>'), authIntroCopy(true)]) expect(t).toMatch(KUPNJA);
  });

  it('app.ts salje stvarno stanje naplate i nema vlastite recenice o kupnji', () => {
    const app = readFileSync('src/ui/app.ts', 'utf8');
    for (const poziv of ['tierMismatchCopy(paidOffersLive())', 'paywallCopy(paidOffersLive(),', 'authIntroCopy(paidOffersLive())']) expect(app).toContain(poziv);
    expect(/Kupi ispravnu|potrebna kupnja/.test(app)).toBe(false);
  });
});
