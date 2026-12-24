import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { cekajApp, cekajKorak } from './app-ready';
import { potvrdiProfil } from './confirm-profile';

/**
 * MODALI NA MOBITELU (vlasnikov put studenta, 2026-12-24).
 *
 * Na 390 px prozor "Pregled dokumenta" pocinjao je na x=18 (i y=18), a bio je sirok 100vw i visok 100dvh,
 * pa su desni i donji rub izlazili iz ekrana: pozadina je zadrzavala `padding:18px` koji pun ekran ne trpi.
 * Ista mjera vrijedi za sve `.modal-backdrop` prozore: prozor i gumb za zatvaranje unutar ekrana, bez
 * vodoravnog pomicanja u prozoru.
 */
const fixture = path.resolve('tests/fixtures/docx/fer-diplomski-prazni-odlomci.docx');
const ZASLONI = [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
];

async function ucitaj(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/rad/');
  const odbij = page.locator('#analyticsDecline');
  if (await odbij.isVisible().catch(() => false)) await odbij.click();
  await cekajApp(page);
}

/** Opisi prekrsaja za jedan otvoren prozor; prazan popis znaci da stane. */
async function prekrsaji(page: Page, id: string): Promise<string[]> {
  return page.evaluate((id) => {
    const out: string[] = [];
    const w = document.documentElement.clientWidth;
    const h = window.innerHeight;
    const pozadina = document.getElementById(id);
    const modal = pozadina?.querySelector<HTMLElement>('.modal');
    const zatvori = modal?.querySelector<HTMLElement>('.modal-head button');
    if (!modal || !zatvori) return [`${id}: nema prozora ili gumba za zatvaranje`];
    for (const [ime, el] of [['prozor', modal], ['gumb zatvaranja', zatvori]] as const) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) out.push(`${id}: ${ime} nije nacrtan`);
      if (r.left < -0.5 || r.right > w + 0.5 || r.top < -0.5 || r.bottom > h + 0.5) {
        out.push(`${id}: ${ime} x ${Math.round(r.left)}..${Math.round(r.right)}/${w}, y ${Math.round(r.top)}..${Math.round(r.bottom)}/${h}`);
      }
    }
    for (const el of [modal, modal.querySelector<HTMLElement>('.modal-body')]) {
      if (el && el.scrollWidth > el.clientWidth + 1) out.push(`${id}: .${el.classList[0]} se pomice vodoravno za ${el.scrollWidth - el.clientWidth} px`);
    }
    return out;
  }, id);
}

test('pregled dokumenta stane u ekran na mobitelu', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize(ZASLONI[0]);
  await ucitaj(page);
  await page.locator('#fileInput').setInputFiles(fixture);
  await cekajKorak(page, '2');
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 240_000 });
  await page.locator('#resultCockpit [data-cockpit-advanced]').click();
  await page.locator('#tabbtn-issues').click();
  await page.locator('[data-finding-jump]:visible').first().click({ timeout: 30_000 });
  await expect(page.locator('#previewModal')).toBeVisible();
  await expect(page.locator('#previewDoc')).not.toBeEmpty();
  await page.evaluate(async () => { await document.fonts.ready; });
  for (const zaslon of ZASLONI) {
    await page.setViewportSize(zaslon);
    expect(await prekrsaji(page, 'previewModal'), `${zaslon.width}x${zaslon.height}`).toEqual([]);
  }
});

test('ostali prozori stanu u ekran na mobitelu', async ({ page }) => {
  await page.setViewportSize(ZASLONI[0]);
  await ucitaj(page);
  const staticki = await page.locator('.modal-backdrop[id]').evaluateAll((els) => els.map((el) => el.id));
  expect(staticki.length, 'prazan popis prozora ne dokazuje nista').toBeGreaterThan(8);
  // Usporedba popravaka je lijeni modul s vlastitim CSS-om, pa se otvara svojim ulazom.
  await page.evaluate(async () => {
    const modul = '/src/ui/repair-diff.ts';
    const { openRepairDiff } = await import(/* @vite-ignore */ modul);
    const prikaz = { paragraphs: [{ index: 0, text: 'Probni odlomak za usporedbu.' }] };
    openRepairDiff({ before: prikaz, after: prikaz, changelog: ['Poravnanje: lijevo u obostrano'] });
  });
  await expect(page.locator('#repairDiff')).toBeVisible();
  for (const zaslon of ZASLONI) {
    await page.setViewportSize(zaslon);
    const nalazi: string[] = [];
    for (const id of ['repairDiff', ...staticki]) {
      await page.evaluate((id) => {
        for (const el of document.querySelectorAll<HTMLElement>('.modal-backdrop')) el.classList.toggle('hidden', el.id !== id);
      }, id);
      nalazi.push(...(await prekrsaji(page, id)));
    }
    expect(nalazi, `${zaslon.width}x${zaslon.height}`).toEqual([]);
  }
});
