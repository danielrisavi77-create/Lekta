import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp, cekajKorak } from './app-ready';

/**
 * Rad koji nije .docx mora proci cijeli put u PRAVOM pregledniku: lijeni modul, worker za PDF,
 * analiza i faza popravka. Jedinicni testovi rade nad xmldomom i ne vide ucitavanje workera ni CSP.
 */
const fixture = (ime: string) => path.resolve('tests/fixtures', ime);

async function analiziraj(page: Page, datoteka: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const st = document.createElement('style');
    st.textContent = 'html,body,*{scroll-behavior:auto!important}';
    document.documentElement.appendChild(st);
  });
  await page.goto('/rad/');
  const odbij = page.locator('#analyticsDecline');
  if (await odbij.isVisible().catch(() => false)) await odbij.click();
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(datoteka);
  await cekajKorak(page, '2');
  await potvrdiProfil(page);
  // Probni dokumenti su kratki, pa Lekta prvo pita je li to stvarno rad.
  const svejedno = page.locator('[data-confirm-docgate]');
  await expect.poll(async () => await svejedno.isVisible() || await page.locator('#resultView').isVisible(), { timeout: 90_000 }).toBe(true);
  if (await svejedno.isVisible()) await svejedno.click();
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 90_000 });
}

test('LibreOffice .odt prolazi analizu i nudi popravak', async ({ page }) => {
  test.setTimeout(240_000);
  await analiziraj(page, fixture('odt/tablice.odt'));
  await page.locator('#resultCockpit [data-cockpit-action="repair-safe"], #resultCockpit [data-cockpit-action="simulate-repair"]').first().click();
  await expect(page.locator('#repairView')).toBeVisible();
  await expect(page.locator('#repairView .latex-preambula')).toHaveCount(0);
  await expect(page.locator('#repairView')).not.toContainText('učitan kao PDF');
});

test('PDF iz LaTeXa daje analizu i retke za preambulu umjesto popravka', async ({ page }) => {
  test.setTimeout(240_000);
  await analiziraj(page, fixture('pdf/latex-dvostrano.pdf'));
  const ulaz = page.locator('#resultCockpit [data-cockpit-primary]');
  await expect(ulaz).toContainText('Kako ispraviti u LaTeX-u');
  await expect(page.locator('#resultCockpit')).not.toContainText('Prilagodi popravke');
  await ulaz.click();
  await expect(page.locator('#repairView .latex-preambula')).toContainText('\\usepackage');
  await expect(page.locator('#repairView input[type="checkbox"]')).toHaveCount(0);
});

test('skenirani PDF ostaje na ucitavanju s razumljivom porukom', async ({ page }) => {
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(fixture('pdf/sken.pdf'));
  await expect(page.locator('body')).toContainText(/sken/i, { timeout: 60_000 });
});
