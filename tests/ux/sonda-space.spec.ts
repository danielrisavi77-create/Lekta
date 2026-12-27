import { test, type Page } from '@playwright/test';
import { cekajApp } from './app-ready';

async function priprema(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/rad/');
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
  await cekajApp(page);
  await page.evaluate(() => {
    const w = window as any; w.__d = [];
    for (const t of ['keydown', 'keypress', 'keyup', 'click', 'blur', 'focus', 'cancel', 'change'])
      window.addEventListener(t, (e: any) => {
        const ua = (navigator as any).userActivation;
        w.__d.push([Math.round(performance.now()), t, e.key ?? '', e.target?.id ?? 'win', document.hasFocus(), ua?.isActive].join(':'));
      }, true);
  });
}
async function pritisni(page: Page, tipka: string) {
  await page.locator('#browseBtn').focus();
  const c = page.waitForEvent('filechooser', { timeout: 3_000 }).then(() => true, () => false);
  await page.keyboard.press(tipka);
  return c;
}
const varijante: [string, string[], number][] = [
  ['enter-space', ['Enter', 'Space'], 0],
  ['enter-stanka-space', ['Enter', 'Space'], 1500],
  ['space-sam', ['Space'], 0],
  ['space-enter', ['Space', 'Enter'], 0],
  ['space-space', ['Space', 'Space'], 0],
];
for (const [ime, tipke, stanka] of varijante) for (let n = 0; n < 60; n++)
  test(`sonda ${ime} ${n}`, async ({ page }) => {
    await priprema(page);
    const r: boolean[] = [];
    for (const t of tipke) { if (r.length && stanka) await page.waitForTimeout(stanka); r.push(await pritisni(page, t)); }
    const d = await page.evaluate(() => (window as any).__d.join(' '));
    const ok = r.every(Boolean);
    console.log(`SONDA ${ime} ${ok ? 'OK' : 'PAD'} ${JSON.stringify(r)}${!ok || n === 0 ? ' ' + d : ''}`);
  });
