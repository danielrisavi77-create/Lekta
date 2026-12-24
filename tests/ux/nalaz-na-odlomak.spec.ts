import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp } from './app-ready';

/**
 * DAN-1653: nalaz na rezultatu vodi na odlomak rada. Mjeri se na 390 px i TIPKOVNICOM: Enter na
 * "Gdje: Odlomak N" otvara pregled, fokus je na odlomku N koji je u kadru i oznacen, a Escape vraca
 * fokus na nalaz. Fixture je izmisljen; model mjesta mjere tests/nalaz-na-odlomak.test.ts i
 * tests/issue-paragraphs.test.ts.
 */
const FIXTURE = path.resolve('tests/fixtures/docx-authored/fpzg--final--prijediplomski--neuredan.docx');

async function doRezultata(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#resultCockpit')).toHaveAttribute('data-rl-ready', 'true', { timeout: 30_000 });
}

test('nalaz s odlomkom: tipkovnicom do odlomka i natrag, na 390 px', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await doRezultata(page);

  const card = page.locator('#resultCockpit [data-rl-card]');
  const jump = card.locator('button[data-finding-jump]');
  const next = card.locator('.rl-nav').last();
  // Nalaz s VISE odlomaka (natpis "i jos N") postoji samo iz `issue.paragraphs`: regex nad opisom ga ne daje.
  for (let i = 0; i < 40 && !/i još \d/.test((await jump.isVisible()) ? await jump.innerText() : ''); i += 1) await next.click();
  const label = (await jump.textContent()) ?? '';
  const paragraph = /Odlomak (\d+)/.exec(label)?.[1];
  expect(paragraph, label).toBeTruthy();
  expect(label).toMatch(/i još \d/);

  await jump.focus();
  await page.keyboard.press('Enter');
  const target = page.locator(`#previewDoc [data-p-index="${paragraph}"]`);
  await expect(page.locator('#previewModal')).toBeVisible();
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(target).toHaveClass(/lekta-flag--active/);
  expect((await target.textContent())?.trim().length).toBeGreaterThan(0);

  if (process.env.LEKTA_SNIMKA) await page.screenshot({ path: process.env.LEKTA_SNIMKA });
  await page.keyboard.press('Escape');
  await expect(page.locator('#previewModal')).toBeHidden();
  await expect(jump).toBeFocused();
});
