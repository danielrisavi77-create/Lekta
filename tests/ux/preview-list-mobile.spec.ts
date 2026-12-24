import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { cekajApp, cekajKorak } from './app-ready';
import { potvrdiProfil } from './confirm-profile';

/**
 * PREGLED DOKUMENTA NA MOBITELU: gumb "Zatvori" ne smije stajati preko sadrzaja (2026-12-24).
 *
 * `.preview-layout` se uz `min-height:0` stiskao, a sadrzaj se prelijevao ispod donjeg gumba: popis
 * oznacenih mjesta i dio dokumenta bili su iza njega. Sredina prozora sada skrola sama, a gumb ima
 * svoje mjesto ispod nje. Obavijest (3,5 s) stoji iznad gumba, ne preko njega ni preko X-a.
 */
const fixture = path.resolve('tests/fixtures/docx/fer-diplomski-prazni-odlomci.docx');
const ZASLONI = [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
  { width: 360, height: 780 },
];
const NAJMANJI_DOKUMENT = 240;

async function otvoriPregled(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/rad/');
  const odbij = page.locator('#analyticsDecline');
  if (await odbij.isVisible().catch(() => false)) await odbij.click();
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(fixture);
  await cekajKorak(page, '2');
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 240_000 });
  await page.locator('#resultCockpit [data-cockpit-advanced]').click();
  await page.locator('#tabbtn-issues').click();
  await page.locator('[data-finding-jump]:visible').first().click({ timeout: 30_000 });
  await expect(page.locator('#previewModal')).toBeVisible();
  await expect(page.locator('#previewSide .pv-item').first()).toBeAttached();
  await page.evaluate(async () => { await document.fonts.ready; });
}

/** Popis s tocno `n` stavki, umnozen iz prve stvarne stavke. */
async function postaviStavke(page: Page, n: number): Promise<void> {
  await page.evaluate((n) => {
    const side = document.getElementById('previewSide')!;
    const prva = side.querySelector('.pv-item')!;
    const sidro = prva.nextSibling;
    for (const el of side.querySelectorAll('.pv-item')) if (el !== prva) el.remove();
    for (let i = 1; i < n; i++) side.insertBefore(prva.cloneNode(true), sidro);
  }, n);
  await expect(page.locator('#previewSide .pv-item')).toHaveCount(n);
}

/** Prekrsaji jednog stanja prozora; prazan popis znaci da gumb nista ne prekriva i da je sve dohvatljivo. */
async function prekrsaji(page: Page): Promise<string[]> {
  return page.evaluate((najmanji) => {
    const out: string[] = [];
    const gumb = document.getElementById('closePreviewBottom')!;
    /** Vidljivi dio elementa: presjek s ekranom i svim precima koji rezu preljev. */
    const vidljivo = (el: Element) => {
      const r = el.getBoundingClientRect();
      let top = Math.max(r.top, 0);
      let bottom = Math.min(r.bottom, window.innerHeight);
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflowY === 'visible') continue;
        const q = p.getBoundingClientRect();
        top = Math.max(top, q.top);
        bottom = Math.min(bottom, q.bottom);
      }
      return { top, bottom, visina: Math.max(0, bottom - top) };
    };
    const dijelovi = ['.preview-caption', '.preview-legend', '#previewDoc', '#previewSide'];
    const preklapanja = (kada: string) => {
      const g = gumb.getBoundingClientRect();
      for (const s of dijelovi) {
        const v = vidljivo(document.querySelector(s)!);
        if (v.visina > 0 && v.bottom > g.top + 0.5) out.push(`${kada}: ${s} seze do ${Math.round(v.bottom)}, gumb pocinje na ${Math.round(g.top)}`);
      }
      const pogodak = document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2);
      if (pogodak !== gumb) out.push(`${kada}: gumb Zatvori nije dohvatljiv`);
    };
    preklapanja('otvoreno');

    const doc = document.getElementById('previewDoc')!;
    doc.scrollIntoView({ block: 'start' });
    const visinaDoc = vidljivo(doc).visina;
    if (visinaDoc < najmanji) out.push(`dokument ima samo ${Math.round(visinaDoc)} px`);
    preklapanja('na dokumentu');

    const stavke = document.querySelectorAll('#previewSide .pv-item, #previewSide .preview-global li');
    const zadnja = stavke[stavke.length - 1];
    zadnja.scrollIntoView({ block: 'nearest' });
    const r = zadnja.getBoundingClientRect();
    const pogodak = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!pogodak || !zadnja.contains(pogodak)) out.push(`zadnja stavka (y ${Math.round(r.top)}..${Math.round(r.bottom)}) nije dohvatljiva`);
    preklapanja('na zadnjoj stavci');

    // Obavijest: isti DOM oblik koji stvara `toast()`.
    const wrap = document.getElementById('toastWrap')!;
    const t = document.createElement('div');
    t.className = 'toast';
    t.style.animation = 'none';
    t.textContent = 'Prepoznato iz dokumenta: Fakultet političkih znanosti · Prijediplomski studij Novinarstvo · Završni rad.';
    wrap.append(t);
    const o = wrap.getBoundingClientRect();
    if (window.innerWidth <= 760) {
      for (const id of ['closePreview', 'closePreviewBottom']) {
        const c = document.getElementById(id)!.getBoundingClientRect();
        if (o.left < c.right && o.right > c.left && o.top < c.bottom && o.bottom > c.top) out.push(`obavijest prekriva #${id}`);
      }
    }
    t.remove();

    // Vrati na pocetak da sljedece stanje krene kao svjeze otvoreno.
    for (let p: Element | null = zadnja; p; p = p.parentElement) p.scrollTop = 0;
    return out;
  }, NAJMANJI_DOKUMENT);
}

test('gumb Zatvori ne prekriva pregled na mobitelu', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize(ZASLONI[0]);
  await otvoriPregled(page);
  const nalazi: string[] = [];
  let stanja = 0;
  for (const nacin of ['Citljivo', 'Faksimil']) {
    await page.locator(`#previewMode${nacin}`).click();
    await expect(page.locator(nacin === 'Faksimil' ? '#previewDoc .lekta-facsimile' : '#previewDoc .lekta-pv-para').first()).toBeAttached();
    await expect(page.locator('#previewSide .pv-item').first()).toBeAttached();
    for (const n of [1, 20]) {
      await postaviStavke(page, n);
      for (const zaslon of ZASLONI) {
        await page.setViewportSize(zaslon);
        nalazi.push(...(await prekrsaji(page)).map((p) => `${nacin} ${n} ${zaslon.width}x${zaslon.height} ${p}`));
        stanja++;
      }
    }
  }
  expect(stanja).toBe(12);
  expect(nalazi).toEqual([]);
});
