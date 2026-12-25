import path from 'node:path';
import { expect, test } from '@playwright/test';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp, cekajKorak } from './app-ready';
import { nalazi, odbijAnalitiku } from './glasovi-mjera';

/** Isti pragovi kao na javnim stranicama, nad tokom rada na `/rad/` (vidi `glasovi-citljivost.spec.ts`). */
const FIXTURE = path.resolve('tests/fixtures/docx-authored/fpzg--final--prijediplomski--neuredan.docx');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('/rad/ prije učitavanja, rezultat i pregled dokumenta', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/rad/');
  await cekajApp(page);
  await odbijAnalitiku(page);
  const sve = await nalazi(page, 'rad');
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await cekajKorak(page, '2');
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 180_000 });
  await expect(page.locator('#resultCockpit')).toHaveAttribute('data-rl-ready', 'true', { timeout: 30_000 });
  sve.push(...await nalazi(page, 'rezultat'));

  const card = page.locator('#resultCockpit [data-rl-card]');
  const jump = card.locator('button[data-finding-jump]');
  const next = card.locator('.rl-nav').last();
  for (let i = 0; i < 40 && !(await jump.isVisible()); i += 1) await next.click();
  await jump.click();
  await expect(page.locator('#previewModal')).toBeVisible();
  sve.push(...await nalazi(page, 'pregled'));
  expect(sve).toEqual([]);
});
