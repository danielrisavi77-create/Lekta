import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp, cekajKorak } from './app-ready';
import { cekajMirovanjeSkrola } from './stabilan-skrol';

/**
 * ISTA STVAR PISE SE JEDNOM (prituzba s mobitela: "teksta ima previse").
 *
 * Na 390x844 student redom vidi: koliko nalaza i sto s njima, glavni gumb, ocjenu, prvi nalaz. Broje se VIDLJIVI
 * tekstovi (checkVisibility, bez sr-only), a ne izvor ni textContent. Pravila fakulteta se namjerno ne ucitaju
 * (posluzitelj pravila ne odgovara), jer je to najbucnije stanje i ono u kojem upozorenje mora ostati vidljivo.
 */
const fixture = path.resolve('tests/fixtures/docx-authored/fpzg--final--prijediplomski--neuredan.docx');
const IME = path.basename(fixture);

/** Vidljivi tekst stranice u jednom nizu, mala slova. */
async function vidljivo(page: Page): Promise<string> {
  return page.evaluate(() => {
    const out: string[] = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const el = w.currentNode.parentElement!;
      const t = w.currentNode.textContent!.replace(/\s+/g, ' ');
      if (!t.trim() || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION'].includes(el.tagName)) continue;
      if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('.sr-only, .skip-link, .toast, .consent-banner')) continue;
      out.push(t);
    }
    return out.join('').toLowerCase();
  });
}

const broj = (tekst: string, dio: string): number => tekst.split(dio.toLowerCase()).length - 1;

async function otvori(page: Page, bezPravila: boolean): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (bezPravila) {
    // Posluzitelj pravila ne odgovara. `supabaseUrl` se mijenja uz endpoint, inace dev koristi lokalnog providera.
    await page.addInitScript(() => localStorage.setItem('lekta.production.v2.1', JSON.stringify({ profileRulesEndpoint: 'https://pravila.invalid/rules', supabaseUrl: 'https://pravila.invalid' })));
    await page.route('https://pravila.invalid/**', (r) => r.abort());
  }
  await page.goto('/rad/');
  const odbij = page.locator('#analyticsDecline');
  if (await odbij.isVisible().catch(() => false)) await odbij.click();
  await cekajApp(page);
}

for (const bezPravila of [true, false]) test(`mobitel: svaka stvar pise jednom, a prvi nalaz je unutar 1,5 ekrana (${bezPravila ? 'pravila ne stizu' : 'provjeren profil'})`, async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-chromium', 'viewport se postavlja izravno; jedan mobilni projekt je dovoljan');
  test.setTimeout(300_000);
  await otvori(page, bezPravila);

  // Prije analize: formati i privatnost po jednom, gumb ne tvrdi da prima samo .docx.
  const ulaz = await vidljivo(page);
  expect.soft(broj(ulaz, 'Word, LibreOffice ili PDF'), 'formati na ulazu').toBe(1);
  expect.soft(broj(ulaz, 'na tvom uređaju') + broj(ulaz, 'na ovom uređaju'), 'privatnost na ulazu').toBeGreaterThanOrEqual(1);
  expect.soft(broj(ulaz, 'Odaberi .docx'), 'gumb prima i .odt i .pdf').toBe(0);

  await page.locator('#fileInput').setInputFiles(fixture);
  await cekajKorak(page, '2');
  expect.soft(broj(await vidljivo(page), 'Lokalno na ovom uređaju'), 'potvrda profila: znacka privatnosti').toBe(1);

  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 240_000 });
  await expect(page.locator('#resultCockpit[data-rl-ready="true"]')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => { await document.fonts.ready; });
  await cekajMirovanjeSkrola(page);
  const tekst = await vidljivo(page);
  await test.info().attach('vidljivi-tekst', { body: `${tekst.length}\n${tekst}`, contentType: 'text/plain' });

  expect.soft(broj(tekst, IME.slice(0, 24)), 'naziv datoteke').toBe(1);
  expect.soft(broj(tekst, 'Lokalno na ovom uređaju'), 'znacka privatnosti').toBe(1);
  if (bezPravila) {
    expect.soft(broj(tekst, 'opća provjera'), 'opca provjera: tocno jedna ograda').toBe(1);
    expect.soft(broj(tekst, 'opće provjere'), 'opca provjera drugim rijecima').toBe(0);
    expect.soft(broj(tekst, 'pravila fakulteta nisu učitana'), 'razlog opce provjere').toBe(1);
    expect.soft(broj(tekst, 'popravci nalaza nisu potvrđeni') + broj(tekst, 'potvrđenih automatskih popravaka'), 'nepotvrdeni popravci').toBe(1);
  } else {
    expect.soft(broj(tekst, 'provjereni fakultetski izvor') + broj(tekst, 'pravila provjerena') + broj(tekst, 'pravila potvrđeni'), 'izvor pravila tvrdi se jednom').toBe(1);
  }
  expect.soft(broj(tekst, 'ostaju ovdje'), 'uvod u detalje').toBe(0);
  expect.soft(broj(tekst, 'Detalji provjere'), 'prazan naslov detalja').toBe(0);
  expect.soft(broj(tekst, 'Nije provjereno u cijelosti'), 'sto nije provjereno').toBe(1);

  const ograda = page.locator('#resultCockpit [data-cockpit-caveat]');
  await expect.soft(ograda, 'ograda je vidljiva bez klika').toBeVisible();

  const mjere = await page.evaluate(() => {
    const vrh = (s: string) => document.querySelector(s)!.getBoundingClientRect().top + window.scrollY;
    return {
      sazetak: vrh('#resultCockpit .fsum-naslov'), gumb: vrh('#resultCockpit [data-cockpit-primary]'),
      ocjena: vrh('#resultCockpit .cockpit-ring'), nalaz: vrh('#resultCockpit [data-rl-slot]'),
      visina: document.documentElement.scrollHeight,
    };
  });
  expect.soft([mjere.sazetak, mjere.gumb, mjere.ocjena, mjere.nalaz], 'redoslijed').toEqual(
    [mjere.sazetak, mjere.gumb, mjere.ocjena, mjere.nalaz].slice().sort((a, b) => a - b));
  expect.soft(mjere.nalaz, 'prvi nalaz pocinje unutar 1,5 ekrana').toBeLessThanOrEqual(844 * 1.5);
});
