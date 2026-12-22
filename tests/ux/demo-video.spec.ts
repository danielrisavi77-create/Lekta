import { expect, test } from '@playwright/test';

/**
 * DEMO VIDEO NA /saznaj-vise/ MORA KRENUTI NA KLIK.
 *
 * Gumb je bio vidljiv, a rukovatelj je zivio u modulu koji nijedna stranica nije ucitavala. Mjeri se
 * ishod klika u pregledniku, jer je i HTML i modul za sebe izgledao ispravno.
 */
test('klik na gumb pokrece demo i otkriva kontrole', async ({ page }) => {
  await page.goto('/saznaj-vise/');
  const video = page.locator('.ks-video');
  const play = page.locator('#ksVideoPlay');
  await expect(play).toBeVisible();
  expect(await video.evaluate((v: HTMLVideoElement) => v.controls), 'vlastite kontrole zamjenjuju ugradjene').toBe(false);
  await play.click();
  await expect(play).toBeHidden();
  await expect(page.locator('#ksVctrl')).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(0);
  await page.locator('[data-vc=play]').click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
});

test('poster se ne skida dok je video daleko ispod prvog zaslona', async ({ page }) => {
  const posteri: string[] = [];
  page.on('request', (r) => { if (r.url().includes('demo-poster')) posteri.push(r.url()); });
  await page.goto('/saznaj-vise/');
  await expect(page.locator('#ksVideoPlay')).not.toHaveAttribute('hidden');
  const udaljenost = await page.locator('.ks-video').evaluate((v) => v.getBoundingClientRect().top - window.innerHeight);
  if (udaljenost > 800) expect(posteri).toEqual([]);
  await page.locator('.ks-video').scrollIntoViewIfNeeded();
  await expect.poll(() => posteri.length).toBeGreaterThan(0);
});

test.describe('bez JavaScripta', () => {
  test.use({ javaScriptEnabled: false });
  test('video ima ugradjene kontrole, a gumb bez ucinka je skriven', async ({ page }) => {
    await page.goto('/saznaj-vise/');
    await expect(page.locator('.ks-video')).toHaveAttribute('controls', '');
    await expect(page.locator('#ksVideoPlay')).toBeHidden();
  });
});

for (const width of [320, 390]) {
  test(`kontrole stanu u prozor videa na ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/saznaj-vise/');
    await page.locator('#ksVideoPlay').click();
    await expect(page.locator('#ksVctrl')).toBeVisible();
    const [gumb, prozor] = await page.evaluate(() => ['[data-vc=full]', '.ks-video-stage']
      .map((s) => document.querySelector(s)!.getBoundingClientRect().right));
    expect(gumb).toBeLessThanOrEqual(prozor);
  });
}
