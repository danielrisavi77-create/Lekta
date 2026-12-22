/**
 * TEMA SE PAMTI I NA SAMOSTALNIM STRANICAMA (pravne, pokrivenost, 404).
 *
 * One ne ucitavaju `ui-boot`, pa odabranu temu moze primijeniti jedino pre-paint skripta iz glavnih
 * stranica. CSP je dopusta samo po hashu, dakle mora biti bajt-identicna. Pravne i pokrivenost
 * nastaju generatorom, pa se ovdje mjeri zajednicka oznaka i da je oba generatora ugrade; gotove
 * stranice u dist/ provjerava `verify-deploy-dist.mjs` (hash svake inline skripte).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error cisti JS modul bez tipova
import { themeBootFrom, themeBootTag } from '../scripts/lib/theme-boot.mjs';

const ROOT = resolve(__dirname, '..');
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8').split('\r\n').join('\n');
const hash = (s: string): string => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

describe('tema na samostalnim stranicama', () => {
  it('404.html nosi istu skriptu, prije stila', () => {
    const s = read('public/404.html');
    expect(themeBootFrom(s)).toBe(themeBootFrom(read('index.html')));
    expect(s.indexOf('<script>')).toBeLessThan(s.indexOf('<style>'));
  });

  it('CSP dopusta oznaku koju generatori ugradjuju', () => {
    const tijelo = (themeBootTag(ROOT) as string).replace(/^<script>|<\/script>$/g, '');
    expect(read('public/_headers')).toContain(hash(tijelo));
  });

  it.each(['scripts/generate-legal-pages.mjs', 'scripts/generate-coverage-page.mjs'])('%s ugradjuje oznaku u zaglavlje prije stila', (p) => {
    const s = read(p);
    const oznaka = s.indexOf('${themeBootTag(ROOT)}');
    expect(oznaka).toBeGreaterThan(-1);
    expect(oznaka).toBeLessThan(s.indexOf('<style>${PAGE_STYLE}</style>'));
  });

  it('NEGATIVNA KONTROLA: stranica bez prekidaca teme ili s dvije skripte se odbija', () => {
    expect(() => themeBootFrom('<head></head>')).toThrow(/theme-boot/);
    expect(() => themeBootFrom(read('index.html') + '<script>x()</script>')).toThrow(/theme-boot/);
  });
});
