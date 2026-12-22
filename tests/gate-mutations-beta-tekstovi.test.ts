// @vitest-environment node
/** Mutacije: tekst o kupnji u besplatnoj beti (`src/ui/billing-copy.ts`) mora oboriti gard. */
import { readFileSync } from 'node:fs';
import esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';

const IZVOR = readFileSync('src/ui/billing-copy.ts', 'utf8').replace(/\r\n?/g, '\n');
type Modul = typeof import('../src/ui/billing-copy');

/** Tekstovi koje student vidi kad naplata NE radi. */
function beta(kod: string): string {
  const modul = { exports: {} as Modul };
  new Function('module', 'exports', esbuild.transformSync(kod, { loader: 'ts', format: 'cjs' }).code)(modul, modul.exports);
  const m = modul.exports;
  return [m.tierMismatchCopy(false), m.paywallCopy(false, () => 'cijena 9,99 €'), m.authIntroCopy(false)].join('\n');
}
const KUPNJA = /kup(i|nj)|cijena|€|paket/i;

describe('mutacije: tekstovi o kupnji u beti', () => {
  it('baseline: beta ne spominje kupnju', () => expect(beta(IZVOR)).not.toMatch(KUPNJA));

  it.each([
    ['nesklad vrste rada', "return live\n    ? 'Odabrana", "return !live\n    ? 'Odabrana"],
    ['402', 'return live\n    ? `<p>Za popravak', 'return !live\n    ? `<p>Za popravak'],
    ['prijava', '${live ? ', '${!live ? '],
  ])('obrnut uvjet za %s pada', (_ime, from, to) => {
    const m = IZVOR.replace(from, to);
    expect(m).not.toBe(IZVOR);
    expect(beta(m)).toMatch(KUPNJA);
  });
});
