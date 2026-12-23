import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { cekajApp, cekajKorak } from './app-ready';
import { potvrdiProfil } from './confirm-profile';
import { klikniBezSkrolUtrke } from './stabilan-skrol';

const fixture = path.resolve('tests/fixtures/docx/fer-diplomski-prazni-odlomci.docx');
const studijEfzg = 'Prijediplomski studiji Ekonomskog fakulteta (zavrsni rad)';

async function otvoriProfil(page: Page) {
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
  await page.locator('#fileInput').setInputFiles(fixture);
  await cekajKorak(page, '2');
  await expect(page).toHaveURL(/#session=/, { timeout: 20_000 });
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });
  await klikniBezSkrolUtrke(page, page.locator('[data-change-profile]'));
  // Dokument nema naslovnicu, pa fakultet nije zadan; popis fakulteta se puni po sveučilištu.
  await page.locator('#institutionSelect').selectOption('unizg');
}

test('DAN-1615 · doktorski rad bez preporuke ne preuzima stil prethodnog fakulteta', async ({ page }) => {
  await otvoriProfil(page);
  const stil = page.locator('#citationStyle');
  const fakultet = page.locator('#unitSelect');
  const studij = page.locator('#programSelect');
  await fakultet.selectOption('fpzg');
  await studij.selectOption('Diplomski studij Politologija');
  await expect(stil).toHaveValue('fpzg');
  await expect(page.locator('#citationScoring')).toBeHidden();
  await fakultet.selectOption('arh');
  await studij.selectOption('Doktorski studij Arhitektonskog fakulteta');
  await expect(page.locator('#workType')).toHaveValue('doctoral');
  await page.locator('#profileSheetDone').click();
  const kartica = page.locator('#analyzeProfile .ap-kartica');
  await expect(kartica).toContainText('Doktorski studij Arhitektonskog fakulteta');
  await expect(kartica).toContainText('Harvard / autor-godina');
  await expect(stil).toHaveValue('harvard');
});

test('DAN-1615 · promjena stila vrijedi za jedan rad i jedan profil', async ({ page }) => {
  await otvoriProfil(page);
  const stil = page.locator('#citationStyle');
  const ukljuci = page.locator('#scoreCitationStyle');
  await page.locator('#unitSelect').selectOption('efzg');
  await page.locator('#programSelect').selectOption(studijEfzg);
  await page.locator('#workType').selectOption('final');
  await expect(stil).toBeVisible();
  await expect(stil).toHaveValue('harvard');
  await expect(ukljuci).not.toBeChecked();
  await stil.selectOption('vancouver');
  await expect(ukljuci).toBeChecked();
  await page.locator('#programSelect').selectOption('Sveučilišni specijalistički studiji');
  // Izričit odabir vrste ostaje i na drugom studiju. Potvrda stila ne prenosi se.
  await expect(page.locator('#workType')).toHaveValue('final');
  await expect(ukljuci).not.toBeChecked();
  await page.locator('#workType').selectOption('specialist');
  await expect(page.locator('#workType')).toHaveValue('specialist');
  await expect(ukljuci).not.toBeChecked();
  await expect(stil).toHaveValue('harvard');
  await page.locator('#profileSheetDone').click();
  await expect(page.locator('#radDocSave')).toHaveAttribute('data-save-state', 'saved');
  await page.reload();
  await cekajApp(page);
  await cekajKorak(page, '2');
  await klikniBezSkrolUtrke(page, page.locator('[data-change-profile]'));
  await expect(page.locator('#workType')).toHaveValue('specialist');
  await expect(ukljuci).not.toBeChecked();
  await stil.selectOption('apa7');
  await expect(ukljuci).toBeChecked();
  await page.locator('#profileSheetDone').click();
  await expect(page.locator('#radDocSave')).toHaveAttribute('data-save-state', 'saved');
  await page.reload();
  await cekajApp(page);
  await cekajKorak(page, '2');
  await expect(stil).toHaveValue('apa7');
  await expect(ukljuci).toBeChecked();
  const prije = page.url();
  await page.locator('#radDocNewVersionInput').setInputFiles(path.resolve('tests/fixtures/docx/fer-diplomski-uskladjen.docx'));
  await expect(page).not.toHaveURL(prije);
  await expect(ukljuci).not.toBeChecked();
  await expect(stil).toHaveValue('harvard');
});

test('DAN-1615 · korisnik potvrđuje već ponuđeni stil, a opoziv mijenja zahtjev workeru', async ({ page }) => {
  // Izvorni worker i analiza uvijek rade. Bilježe se samo postavke i način bodovanja,
  // bez teksta rada, naziva datoteke ili identifikatora sesije.
  await page.addInitScript(() => {
    const posalji = Worker.prototype.postMessage;
    const odabiri: unknown[] = [];
    Object.assign(window, { odabiri });
    Worker.prototype.postMessage = function (poruka, ...args) {
      const s = poruka?.settings;
      if (s?.citationStyle) {
        const key = [s.citationChoiceProfileId, s.citationStyle, s.citationStyleExplicit];
        odabiri.push(key);
        this.addEventListener('message', function provjeri(e: MessageEvent) {
          if (e.data?.type !== 'result') return;
          const c = e.data.result.checks.find((x: { id: string }) => x.id === 'citation.recognized');
          if (c) odabiri.push([...key, c.scored, c.max]);
          this.removeEventListener('message', provjeri);
        });
      }
      return Reflect.apply(posalji, this, [poruka, ...args]);
    };
  });
  const odabiri = () => page.evaluate(() => (window as Window & { odabiri?: unknown[] }).odabiri);
  await otvoriProfil(page);
  await page.locator('#unitSelect').selectOption('efzg');
  await page.locator('#programSelect').selectOption(studijEfzg);
  await page.locator('#workType').selectOption('final');
  const ukljuci = page.getByRole('checkbox', { name: 'Uključi provjere odabranog stila u ocjenu' });
  await expect(page.locator('#citationScoreNote')).toContainText('savjete bez bodova');
  await expect(page.locator('#citationStyle')).toHaveValue('harvard');
  await ukljuci.check();
  await page.locator('#profileSheetDone').click();
  await expect(page.locator('#analyzeProfile')).toContainText('stil ulazi u ocjenu');
  await expect(page.locator('#radDocSave')).toHaveAttribute('data-save-state', 'saved');
  await page.reload();
  await cekajApp(page);
  await cekajKorak(page, '2');
  await expect.poll(odabiri, { timeout: 30_000 }).toContainEqual(['efzg-zavrsni', 'harvard', true, true, 3]);
  await klikniBezSkrolUtrke(page, page.locator('[data-change-profile]'));
  await expect(ukljuci).toBeChecked();
  await ukljuci.uncheck();
  await page.locator('#profileSheetDone').click();
  await expect(page.locator('#analyzeProfile')).toContainText('savjeti bez bodova');
  await potvrdiProfil(page);
  await expect.poll(odabiri, { timeout: 30_000 }).toContainEqual(['efzg-zavrsni', 'harvard', false, false, 0]);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 90_000 });
});
