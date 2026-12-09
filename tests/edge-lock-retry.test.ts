// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { izvuciOtiske, jeEsmShOtisak, ocistiPoruku, provjeriSPonavljanjem } from '../scripts/edge-lock-retry.mjs';

// Stvarna poruka iz build-gate (24) loga na #391 (2026-11-29), s ANSI bojama kakve Deno ispisuje u CI-ju.
const ESC = String.fromCharCode(27);
const ESM_SH = `${ESC}[0m${ESC}[31merror:${ESC}[0m Integrity check failed for remote specifier. The source code is invalid, as it does not match the expected hash in the lock file.\n  Specifier: https://esm.sh/tslib@2.8.1/denonext/tslib.mjs`;
const DRUGI_HOST = 'error: Integrity check failed for remote specifier. The source code is invalid, as it does not match the expected hash in the lock file.\n  Specifier: https://deno.land/std@0.224.0/path/mod.ts';
const ZASTARIO = 'error: The lockfile is out of date. Run deno install --frozen=false, or rerun with --frozen=false to update it.';

const pad = (poruka: string) => ({ ok: false, izlaz: 10, poruka });
const prolaz = { ok: true, izlaz: 0, poruka: '' };
const bezCekanja = () => {};

function niz(rezultati: Array<{ ok: boolean; izlaz: number; poruka: string }>) {
  const pozivi: boolean[] = [];
  const pokreni = (reload: boolean) => {
    pozivi.push(reload);
    return rezultati[Math.min(pozivi.length - 1, rezultati.length - 1)];
  };
  return { pokreni, pozivi };
}

describe('edge lock: ponovni pokusaj samo za esm.sh otisak', () => {
  it('prepoznaje esm.sh integrity gresku i uz ANSI boje', () => {
    expect(jeEsmShOtisak(ESM_SH)).toBe(true);
  });

  it('negativne kontrole: drugi host, zastario lock i prazna poruka nisu esm.sh otisak', () => {
    expect(jeEsmShOtisak(DRUGI_HOST)).toBe(false);
    expect(jeEsmShOtisak(ZASTARIO)).toBe(false);
    expect(jeEsmShOtisak('')).toBe(false);
    expect(jeEsmShOtisak('Specifier: https://esm.sh/x.mjs')).toBe(false);
  });

  it('prolaz iz prve: jedan poziv, bez reloada', () => {
    const { pokreni, pozivi } = niz([prolaz]);
    expect(provjeriSPonavljanjem(pokreni, { cekaj: bezCekanja })).toMatchObject({ ok: true, pokusaji: 1 });
    expect(pozivi).toEqual([false]);
  });

  it('esm.sh varijanta pa ispravan sadrzaj: prolazi u drugom pokusaju s reloadom', () => {
    const { pokreni, pozivi } = niz([pad(ESM_SH), prolaz]);
    expect(provjeriSPonavljanjem(pokreni, { cekaj: bezCekanja })).toMatchObject({ ok: true, pokusaji: 2 });
    expect(pozivi).toEqual([false, true]);
  });

  it('trajno pogresan esm.sh sadrzaj pada nakon zadnjeg pokusaja, uz stanku prije svakog ponavljanja', () => {
    const { pokreni, pozivi } = niz([pad(ESM_SH)]);
    const stanke: number[] = [];
    expect(provjeriSPonavljanjem(pokreni, { pokusaji: 3, cekaj: (ms: number) => stanke.push(ms) })).toMatchObject({ ok: false, izlaz: 10, pokusaji: 3 });
    expect(pozivi).toEqual([false, true, true]);
    expect(stanke).toEqual([15000, 45000]);
  });

  it('otisak drugog hosta i zastario lock padaju odmah, bez ponavljanja', () => {
    for (const poruka of [DRUGI_HOST, ZASTARIO]) {
      const { pokreni, pozivi } = niz([pad(poruka), prolaz]);
      expect(provjeriSPonavljanjem(pokreni, { cekaj: bezCekanja })).toMatchObject({ ok: false, pokusaji: 1 });
      expect(pozivi).toEqual([false]);
    }
  });

  it('check-edge-lock.mjs stvarnu provjeru vodi kroz ponavljanje, a selftest ne', () => {
    const izvor = readFileSync(join(import.meta.dirname, '..', 'scripts', 'check-edge-lock.mjs'), 'utf8').replace(/\r/g, '');
    expect(izvor).toMatch(/^import \{ provjeriSPonavljanjem, ocistiPoruku, izvuciOtiske \} from '\.\/edge-lock-retry\.mjs';$/m);
    expect(izvor).toMatch(/^const stvarni = provjeriSPonavljanjem\(\(reload\) => provjeri\(LOCK, reload\)/m);
    expect(izvor).toMatch(/^  const mutiran = provjeri\(kopija\);$/m);
  });
});

describe('edge lock: dijagnostika neuspjeha', () => {
  // CI #415/#416: 800 znakova ispisa pojeli su Download retci, pa se nije vidio ni Specifier.
  const downloadi = Array.from({ length: 12 }, (_, i) => `${ESC}[0m${ESC}[32mDownload${ESC}[0m https://esm.sh/@supabase/pkg${i}@2.110.2/denonext/pkg.mjs`).join('\n');
  const PUNA = `${downloadi}\n${ESM_SH}\n  Actual: ${'a'.repeat(64)}\n  Expected: ${'b'.repeat(64)}`;

  it('ocistiPoruku izbacuje Download retke i ANSI, a gresku ostavlja', () => {
    const cisto = ocistiPoruku(PUNA);
    expect(cisto).not.toMatch(/Download/);
    expect(cisto).toMatch(/Specifier: https:\/\/esm\.sh\/tslib@2\.8\.1/);
    expect(cisto.length).toBeLessThan(800);
  });

  it('izvuciOtiske cita specifier, stvarni i ocekivani otisak', () => {
    expect(izvuciOtiske(PUNA)).toEqual({ specifier: 'https://esm.sh/tslib@2.8.1/denonext/tslib.mjs', actual: 'a'.repeat(64), expected: 'b'.repeat(64) });
    expect(izvuciOtiske(ZASTARIO)).toEqual({ specifier: '', actual: '', expected: '' });
  });
});
