import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp, cekajKorak } from './app-ready';

/**
 * ZAGLAVLJE REZULTATA: presuda i prsten stoje jedan uz drugi, bez preklapanja, na svakoj sirini i u
 * ispisu. Do ovog popravka je recenica o dokazima profila rastezala stupac prstena, pa je presuda na
 * 900 do 1920 px pala na dvjestotinjak piksela. Mjeri se geometrija, ne CSS, na JEDNOJ analizi.
 */
const fixture = path.resolve('tests/fixtures/docx/lo-fpzg-zavrsni-neuskladjen.docx');

async function doRezultata(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/rad/');
  const odbij = page.locator('#analyticsDecline');
  if (await odbij.isVisible().catch(() => false)) await odbij.click();
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(fixture);
  await cekajKorak(page, '2');
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.cockpit-mark__explanation'), 'recenica koja je lomila raspored mora biti tu').toBeVisible();
}

const mjere = (page: Page) => page.evaluate(() => {
  const r = (sel: string) => {
    const b = document.querySelector(sel)!.getBoundingClientRect();
    return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width };
  };
  const wrap = document.querySelector<HTMLElement>('.cockpit-ring-wrap')!;
  // Sadrzaj stupca prstena, ne samo njegov okvir: oznake su prelazile preko sazetka.
  const djeca = [...wrap.querySelectorAll<HTMLElement>('.cockpit-ring, .cockpit-ring__label, .cockpit-marks > *')].map((e) => e.getBoundingClientRect());
  return {
    list: r('.cockpit-sheet'), presuda: r('.cockpit-sheet__lead'), sazetak: r('.cockpit-sheet__lead .fsum'), prsten: r('.cockpit-ring-wrap'),
    sadrzajL: Math.min(...djeca.map((d) => d.left)), sadrzajR: Math.max(...djeca.map((d) => d.right)),
    prelijevanje: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});

test('presuda i prsten se ne sudaraju od 390 do 1920 px ni u ispisu', async ({ page }) => {
  test.setTimeout(240_000);
  await doRezultata(page);
  const provjeri = async (ime: string, uspravno: boolean): Promise<void> => {
    const m = await mjere(page);
    expect(m.prelijevanje, `${ime}: vodoravno prelijevanje`).toBeLessThanOrEqual(1);
    expect(m.sadrzajR, `${ime}: oznake izlaze iz lista`).toBeLessThanOrEqual(m.list.r + 1);
    expect(m.sazetak.w, `${ime}: sazetak je stisnut`).toBeGreaterThanOrEqual(uspravno ? m.list.w * 0.8 : m.list.w * 0.5);
    if (uspravno) expect(m.prsten.t, `${ime}: prsten mora biti ispod presude`).toBeGreaterThanOrEqual(m.presuda.b - 1);
    else expect(m.sadrzajL, `${ime}: stupac prstena prelazi preko presude`).toBeGreaterThanOrEqual(Math.max(m.presuda.r, m.sazetak.r) - 1);
  };
  for (const w of [390, 780, 900, 1024, 1366, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    await provjeri(`${w} px`, w <= 780);
  }
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.emulateMedia({ media: 'print', reducedMotion: 'reduce' });
  await provjeri('ispis', false);
});
