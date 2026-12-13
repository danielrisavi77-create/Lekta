import { expect, test } from '@playwright/test';
import { buildDocx } from '../helpers/docx-builder';
import { cekajApp } from './app-ready';

function sample(name: string) {
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(buildDocx({ paragraphs: Array.from({ length: 42 }, (_, i) => ({
      text: `Uzorak za provjeru prikaza dokumenta. Odlomak ${i + 1}.`, font: 'Arial', sizePt: 11,
    })) })),
  };
}

test('seminar bez naslovnice traži studij i čuva vrstu rada', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?unit=fpzg&work=seminarski');
  await expect(page.locator('[data-intake-fakultet]')).toHaveText('FPZG · Sem.');
  await page.locator('#intakeFile').setInputFiles(sample('Seminar.docx'));
  await page.waitForURL(/\/rad\//);
  await cekajApp(page);
  const next = page.locator('#analyzeBtn');
  await expect(next).toBeEnabled();
  await expect(next).toHaveText(/Odaberi studij/);
  await expect(page.locator('#unitSelect')).toHaveValue('fpzg');
  await expect(page.locator('#programSelect')).toHaveValue('');
  await expect(page.locator('#workType')).toHaveValue('seminar');
  await next.click();
  await expect(page.locator('#resultView')).toBeHidden();
  await expect(page.locator('#programSelect')).toBeVisible();
  await page.locator('#programSelect').selectOption('Diplomski studij Politologija');
  await expect(page.locator('#workType')).toHaveValue('seminar');
  await page.locator('#profileSheetDone').click();
  await next.click();
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 35_000 });
  await expect(page.locator('[aria-current="step"]:visible')).toHaveCount(1);
  await expect(page.locator('[data-site-chrome-step="payment"]')).toBeHidden();
  await page.goto('/moji-radovi/');
  const row = page.locator('#localWork .mw-item');
  await expect(row).toContainText('ponovi provjeru');
  await row.locator('a').click();
  await expect(page.locator('#analyzeBtn')).toHaveText(/Ponovi provjeru/);
  await expect(page.locator('#programSelect')).toHaveValue('Diplomski studij Politologija');
});

test('brisanje lokalne kopije traži potvrdu i ne dira drugi dokument', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const name of ['Prvi.docx', 'Drugi.docx']) {
    await page.goto('/rad/');
    await cekajApp(page);
    await page.locator('#fileInput').setInputFiles(sample(name));
    await expect(page.locator('#analyzeBtn')).toBeEnabled();
    await expect(page).toHaveURL(/#.+/);
  }
  await page.goto('/moji-radovi/');
  const rows = page.locator('#localWork .mw-item');
  await expect(rows).toHaveCount(2);
  const first = rows.filter({ hasText: 'Prvi.docx' });
  const href = await first.locator('a').getAttribute('href');
  expect(href).toBeTruthy();
  page.once('dialog', (dialog) => dialog.dismiss());
  await first.locator('[data-local-remove]').click();
  await expect(rows).toHaveCount(2);
  page.once('dialog', (dialog) => dialog.accept());
  await first.locator('[data-local-remove]').click();
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Drugi.docx');
  await page.goto(href!);
  await expect(page.locator('#workspace-status')).toContainText('obrisana');
  await expect(page.locator('#selectedName')).not.toContainText('Prvi.docx');
});

test('Moji radovi ostaju čitljivi nakon promjene teme, a poveznica istječe nakon 24 sata', async ({ page }) => {
  const start = Date.UTC(2026, 11, 12, 9);
  const day = 24 * 60 * 60 * 1000;
  await page.clock.setFixedTime(new Date(start));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(sample('Dugi_naziv_sintetičkog_dokumenta_bez_razmaka_za_provjeru.docx'));
  await expect(page.locator('#analyzeBtn')).toBeEnabled();
  await expect(page).toHaveURL(/#.+/);
  await page.clock.setFixedTime(new Date(start + day - 1));
  await page.goto('/moji-radovi/');
  const row = page.locator('#localWork .mw-item');
  await expect(row).toHaveCount(1);
  const url = await row.locator('a').getAttribute('href');
  expect(url).toBeTruthy();
  const themes = new Set<string>();
  for (let i = 0; i < 2; i++) {
    await page.setViewportSize({ width: 1366, height: 900 });
    if (i) await page.locator('#themeBtn').click();
    await page.reload();
    await expect(row).toBeVisible();
    themes.add(await page.locator('html').getAttribute('data-theme') ?? '');
    await row.locator('a').focus();
    await page.keyboard.press('Tab');
    await expect(row.locator('button')).toBeFocused();
    await expect(row.locator('button')).toHaveCSS('outline-style', 'solid');
    for (const width of [320, 390, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      const ratios = await row.evaluate((el) => {
        function luminance(rgb: string): number {
          const channels = rgb.match(/[\d.]+/g)?.map(Number);
          if (!channels || channels.length !== 3 || !rgb.startsWith('rgb(')) throw new Error(rgb);
          const [r, g, b] = channels.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        const bg = luminance(getComputedStyle(el).backgroundColor);
        return ['.mw-item-name', '.mw-item-meta', '.mw-remove'].map((selector) => {
          const ink = luminance(getComputedStyle(el.querySelector(selector)!).color);
          return (Math.max(ink, bg) + 0.05) / (Math.min(ink, bg) + 0.05);
        });
      });
      expect(Math.min(...ratios), String(width)).toBeGreaterThanOrEqual(4.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  expect([...themes].sort()).toEqual(['dark', 'light']);
  await page.clock.setFixedTime(new Date(start + day));
  await page.reload();
  await expect(page.locator('#localWork')).toContainText('Nemaš radova otvorenih na ovom uređaju.');
  await page.goto(url!);
  await expect(page.locator('#workspace-status')).toContainText('istekla');
  await expect(page.locator('#selectedName')).not.toContainText('Dugi_naziv');
});
