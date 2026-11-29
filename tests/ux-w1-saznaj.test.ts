// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { measureSaznajMobile, SCENARIOS } from './helpers/saznaj-mobile';

/**
 * UX val 1 (revizija 2026-11): /saznaj-vise/, /moji-radovi/ i banner privole na /rad/.
 *
 * Stil se mjeri IZVRSENO (izracunati stil i geometrija u Chromiumu, vidi helpers/saznaj-mobile.ts), ne
 * citanjem izvornog CSS-a: zakomentiran mobilni blok i dalje "postoji" kao tekst, a preglednik ga ne primjenjuje.
 * Mutacije su u gate-mutations-saznaj-mobile.test.ts. Ovdje ostaje samo copy, koji je tekst po definiciji.
 */
const ROOT = resolve(__dirname, '..');
const RAD = readFileSync(resolve(ROOT, 'rad/index.html'), 'utf8').replace(/\r\n/g, '\n');

describe('A-12: copy banera privole', () => {
  it('bez razvojnog zargona, s jasnom tvrdnjom o uredaju', () => {
    const banner = /<div class="consent-banner[\s\S]*?<\/div><\/div>/.exec(RAD)![0];
    expect(banner).not.toMatch(/endpoint/i);
    expect(banner).toContain('Možeš dopustiti anonimnu statistiku korištenja. Rad ostaje na uređaju.');
  });
});

describe('izvrseno ponasanje stila (A-12, A-17, B-06, B-07, B-08)', () => {
  it('tablica scenarija pokriva svaku granicu s obje strane', () => {
    const w = (p: string) => new Set(SCENARIOS.filter((s) => s.page === p).map((s) => s.w));
    expect([...w('saznaj-vise/index.html')].sort((a, b) => a - b)).toEqual([390, 601, 1280]);
    expect(w('rad/index.html').has(720)).toBe(true);
  });
  it('cisti baseline: nijedan scenarij ne krsi ocekivanje', async () => {
    expect(await measureSaznajMobile()).toEqual([]);
  }, 120000);
});
