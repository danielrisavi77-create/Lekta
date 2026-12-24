/** Alat bez JavaScripta ne radi nista; korisnik to mora procitati, ne zakljuciti po mrtvom obrascu. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it.each(['citat.html', 'kartice.html', 'naslovnica.html', 'literatura.html', 'izjava.html', 'rad/index.html'])('%s ima poruku za rad bez JavaScripta na vrhu sadrzaja', (stranica) => {
  const html = readFileSync(resolve(__dirname, '..', stranica), 'utf8');
  const main = html.slice(html.indexOf('<main'));
  expect(main).toMatch(/^<main[^>]*>\s*<noscript>.*zahtijeva JavaScript.*<\/noscript>/);
});
