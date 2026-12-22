import { expect, test, type Page } from '@playwright/test';
import { buildDocx } from '../helpers/docx-builder';
import { cekajApp } from './app-ready';
import { klikniBezSkrolUtrke } from './stabilan-skrol';

/** Sintetički rad; `naslovnica` je jedini izvor po kojem se fakultet može prepoznati. */
function rad(name: string, naslovnica: string[] = []) {
  const tekst = [...naslovnica, ...Array.from({ length: 42 }, (_, i) => `Uzorak za provjeru prikaza dokumenta. Odlomak ${i + 1}.`)];
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(buildDocx({ paragraphs: tekst.map((text) => ({ text, font: 'Arial', sizePt: 11 })) })),
  };
}

async function ucitaj(page: Page, datoteka: ReturnType<typeof rad>) {
  await page.locator('#fileInput').setInputFiles(datoteka);
  await expect(page.locator('#selectedName')).toHaveText(datoteka.name);
  await expect(page.locator('#analyzeBtn')).toBeEnabled({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Broji stvarna pokretanja analize u radnom procesu, dakle i spekulativna.
  await page.addInitScript(() => {
    const w = window as Window & { pokretanja?: number };
    w.pokretanja = 0;
    const posalji = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args: unknown[]) {
      if ((args[0] as { settings?: unknown } | null)?.settings) w.pokretanja = (w.pokretanja ?? 0) + 1;
      return Reflect.apply(posalji, this, args);
    };
  });
});

const pokretanja = (page: Page) => page.evaluate(() => (window as Window & { pokretanja?: number }).pokretanja);

test('neprepoznat fakultet se ne imenuje i analiza čeka odabir', async ({ page }, info) => {
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
  await ucitaj(page, rad('Rad.docx'));

  const kartica = page.locator('#analyzeProfile');
  const gumb = page.locator('#analyzeBtn');
  await expect(kartica).toContainText('Fakultet nije prepoznat');
  await expect(kartica).not.toContainText(/političkih|Harvard|Diplomski rad|tehničke provjere/i);
  await expect(kartica.locator('.profile-status')).toHaveCount(0);
  await expect(gumb).toHaveText('Odaberi fakultet →');
  await page.screenshot({ path: info.outputPath('neprepoznat-fakultet.png') });

  await klikniBezSkrolUtrke(page, gumb);
  const list = page.locator('#profileSheet');
  const fakultet = page.locator('#unitSelect');
  await expect(list).toBeVisible();
  await expect(fakultet).toBeFocused();
  await expect(page.locator('#profileNote')).toContainText('Fakultet još nije odabran');
  await page.screenshot({ path: info.outputPath('list-profila.png') });
  await page.locator('#profileSheetDone').click();
  await expect(list).toBeVisible();
  await expect(fakultet).toBeFocused();

  // Sveučilište bez fakulteta nije dovoljno, a prvi fakultet s popisa se ne podmeće.
  await page.locator('#institutionSelect').selectOption('unist');
  await expect(fakultet).toHaveValue('');
  await page.locator('#profileSheetDone').click();
  await expect(list).toBeVisible();
  // Dulje od odgode spekulativnog pokretanja (450 ms nakon promjene obrasca).
  await page.waitForTimeout(900);
  expect(await pokretanja(page)).toBe(0);

  // Tražilica nudi sve fakultete, i izvan odabranog sveučilišta.
  await fakultet.press('Enter');
  await page.locator('.lek-combo-input').fill('elektrotehnike i racunarstva');
  await page.locator('.lek-combo-input').press('Enter');
  await expect(fakultet).toHaveValue('fer');
  await expect(gumb).toHaveText('Odaberi studij →');
  await page.locator('#programSelect').selectOption({ index: 1 });
  await page.locator('#profileSheetDone').click();
  await expect(list).toBeHidden();
  await expect(kartica.locator('.ap-ustanova')).toHaveText('Fakultet elektrotehnike i računarstva');
  await klikniBezSkrolUtrke(page, gumb);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 35_000 });
  expect(await pokretanja(page)).toBeGreaterThan(0);
});

test('zamjena dokumenta ne prenosi neprepoznatost ni tuđi fakultet', async ({ page }) => {
  await page.goto('/rad/');
  await cekajApp(page);
  const kartica = page.locator('#analyzeProfile .ap-ustanova');
  const gumb = page.locator('#analyzeBtn');
  await ucitaj(page, rad('Prvi.docx'));
  await expect(kartica).toHaveText('Fakultet nije prepoznat');
  // Prepoznat fakultet bez studija ostaje na postojećem koraku.
  await ucitaj(page, rad('Drugi.docx', ['Sveučilište u Zagrebu', 'Fakultet elektrotehnike i računarstva']));
  await expect(kartica).toHaveText('Fakultet elektrotehnike i računarstva');
  await expect(gumb).toHaveText('Odaberi studij →');
  await ucitaj(page, rad('Treci.docx'));
  await expect(kartica).toHaveText('Fakultet nije prepoznat');
  await expect(gumb).toHaveText('Odaberi fakultet →');
});

test('zapamćen fakultet i poveznica fakulteta imaju prednost pred neprepoznatim', async ({ page }) => {
  await page.goto('/rad/?unit=fer');
  await cekajApp(page);
  await ucitaj(page, rad('Poveznica.docx'));
  await expect(page.locator('#analyzeProfile .ap-ustanova')).toHaveText('Fakultet elektrotehnike i računarstva');
  await expect(page.locator('#analyzeBtn')).toHaveText('Odaberi studij →');

  await page.evaluate(() => localStorage.setItem('lekta.preferences.v2', JSON.stringify({ unit: 'efzg' })));
  await page.goto('/rad/?work=zavrsni');
  await cekajApp(page);
  await ucitaj(page, rad('Zapamceno.docx'));
  await expect(page.locator('#unitSelect')).toHaveValue('efzg');
  await expect(page.locator('#analyzeBtn')).toHaveText('Odaberi studij →');
});
