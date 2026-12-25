import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp } from './app-ready';

/**
 * ANALIZA UZIVO (ALIGNMENT Z33) na `/rad/` s pravim .docx-om: ekran provjere dok analiza traje, rok
 * do klikabilnog rezultata, 360 px bez preklapanja i obavijest. Od 2026-12-24 (vlasnik, F31) ekran
 * ne otkriva rezultat: cim analiza zavrsi, preuzima ekran rezultata.
 *
 * Model i prikaz mjeri `tests/analysis-live.test.ts`; ovdje se mjeri ono sto model ne moze: da ga
 * preglednik stvarno crta i koliko rezultat ceka. Snimke idu u `LEKTA_Z33_SNIMKE` ako je zadan.
 */
const FIXTURE = path.resolve('tests/fixtures/docx/fer-diplomski-prazni-odlomci.docx');
// Fixture S AUTOMATSKIM zahvatima (kokpit nudi `repair-safe`, vidi repair-entry-visible.spec.ts).
const FIXTURE_POPRAVAK = path.resolve('tests/fixtures/docx/lo-fpzg-zavrsni-neuskladjen.docx');

async function odbijAnalitiku(page: Page): Promise<void> {
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
}

function snimka(info: TestInfo, ime: string): string {
  const dir = process.env.LEKTA_Z33_SNIMKE;
  if (!dir) return info.outputPath(`${ime}.png`);
  mkdirSync(dir, { recursive: true });
  return path.join(dir, `${info.project.name}-${ime}.png`);
}

/**
 * Tema i lazna Notification (broji trazenja dopustenja i obavijesti) prije ucitavanja. Vraca
 * `pusti`: skripta workera analize stoji dok je test ne pusti (vidi dolje).
 */
async function pripremi(page: Page, tema: 'light' | 'dark'): Promise<() => void> {
  await page.addInitScript((t) => {
    try { localStorage.setItem('lekta.theme', t); } catch { /* privatni prozor */ }
  }, tema);
  await page.addInitScript(() => {
    const w = window as unknown as { __z33: { trazeno: number; obavijesti: string[] }; Notification: unknown };
    w.__z33 = { trazeno: 0, obavijesti: [] };
    class LaznaObavijest {
      static permission: NotificationPermission = 'default';
      static async requestPermission(): Promise<NotificationPermission> {
        w.__z33.trazeno += 1;
        LaznaObavijest.permission = 'granted';
        return 'granted';
      }
      constructor(_naslov: string, opcije?: { body?: string }) { w.__z33.obavijesti.push(opcije?.body ?? ''); }
    }
    w.Notification = LaznaObavijest;
  });
  return zadrziWorker(page);
}

/**
 * Skripta workera STOJI dok je test ne pusti, pa je faza citanja vidljiva dok god test u njoj
 * nesto tvrdi. Fiksno kasnjenje (prije 4 s od zahtjeva) je pucalo cim potvrda profila potraje:
 * spekulativna analiza trazi worker vec pri odabiru datoteke, pa je znala zavrsiti prije
 * potvrde i faza citanja nije ni postojala (Codex Z33-08, sonda nad 58cb5091). Sama analiza
 * ostaje lokalna i nepromijenjena. Kasnija ruta ima prednost, pa novi poziv drzi SLJEDECE ucitavanje.
 */
async function zadrziWorker(page: Page): Promise<() => void> {
  let pusti: () => void = () => {};
  const pusten = new Promise<void>((r) => { pusti = r; });
  await page.route('**/analyze-docx.worker*', async (route) => {
    await pusten;
    await route.continue();
  });
  return pusti;
}

async function pokreni(page: Page, datoteka = FIXTURE): Promise<void> {
  await page.goto('/rad/');
  await cekajApp(page);
  await odbijAnalitiku(page);
  await page.locator('#fileInput').setInputFiles(datoteka);
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });
  await potvrdiProfil(page);
}

const z33 = (page: Page) => page.locator('#progressView .z33');

interface Z33Biljeg { trazeno: number; obavijesti: string[] }
const biljeg = (page: Page): Promise<Z33Biljeg> => page.evaluate(() => (window as unknown as { __z33: Z33Biljeg }).__z33);

for (const tema of ['dark', 'light'] as const) {
  test(`Z33 tok na /rad/ (${tema}): citanje, pa rezultat odmah`, async ({ page }, info) => {
    test.setTimeout(150_000);
    const pusti = await pripremi(page, tema);
    await pokreni(page);

    await expect(z33(page)).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: snimka(info, `${tema}-citanje`), fullPage: true });

    // Stari zaslon provjere je zamijenjen, ne nadopunjen.
    await expect(page.locator('#progressView .pscan')).toBeHidden();
    await expect(page.locator('#progressView > h3')).toBeHidden();
    await expect(z33(page).locator('.z33-row')).toHaveCount(8);
    await expect(page.locator('#progressView #cancelAnalysisBtn')).toBeVisible();
    expect(await page.locator('#progressView').innerText(), 'postotak se ne smije vratiti').not.toMatch(/\d+\s*%/);
    // Dok analiza traje nema ocjene, nalaza ni presude.
    await expect(z33(page).locator('button')).toHaveCount(1);
    expect(await z33(page).innerText()).not.toMatch(/ocjena|nalaz|presuda|Preskoči/i);

    // Dopustenje za obavijest TEK na klik.
    expect((await biljeg(page)).trazeno).toBe(0);
    await z33(page).locator('[data-z33="notify"]').click();
    await expect(z33(page).locator('[data-z33="notify"]')).toHaveText('Javit ću ti kad bude gotovo ✓');
    expect((await biljeg(page)).trazeno).toBe(1);

    pusti();
    await expect(page.locator('#resultView')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#progressView')).toBeHidden();
    await page.screenshot({ path: snimka(info, `${tema}-rezultat`), fullPage: true });
    await expect(page.locator('#resultView')).toHaveAttribute('data-result-ready', '1', { timeout: 30_000 });
    await expect(page.locator('#resultCockpit [data-cockpit-action="repair-safe"]')).toHaveCount(1);
    const b = await biljeg(page);
    expect(b.obavijesti).toHaveLength(1);
    expect(b.obavijesti[0]).toMatch(/^Provjera je gotova: /);
  });
}

test('Z33 na 360 px: ekran provjere se ne preklapa i nema vodoravnog skrola', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 360, height: 780 });
  const pusti = await pripremi(page, 'dark');
  await pokreni(page);
  await expect(z33(page)).toBeVisible({ timeout: 20_000 });
  const mjere = await z33(page).evaluate((root) => {
    const blokovi = ['.z33-col', '.z33-profile', '.z33-rows', '.z33-notify'].map((s) => {
      const r = root.querySelector(s)!.getBoundingClientRect();
      return { s, l: r.left, t: r.top, r: r.right, b: r.bottom };
    });
    const preklapanja: string[] = [];
    for (let i = 0; i < blokovi.length; i += 1) {
      for (let j = i + 1; j < blokovi.length; j += 1) {
        const a = blokovi[i], b = blokovi[j];
        if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) preklapanja.push(`${a.s} x ${b.s}`);
      }
    }
    return { preklapanja, sirina: document.documentElement.scrollWidth, prozor: innerWidth };
  });
  expect(mjere.preklapanja).toEqual([]);
  expect(mjere.sirina).toBeLessThanOrEqual(mjere.prozor);
  pusti();
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 30_000 });
});

/**
 * REZULTAT NE CEKA UKRAS (vlasnik 2026-12-24, uz F31): od gotove analize (ili klika, ako je analiza
 * u pozadini gotova prije njega) do vidljivog i klikabilnog rezultata najvise 300 ms. Mjeri STRANICA:
 * poruka `result` workera i prvi kadar u kojem je primarni gumb kokpita na svom sredistu doista on.
 * Mjeri se DRUGO ucitavanje u istoj kartici: prvo na razvojnom posluzitelju prevodi lijene module, sto
 * je trosak posluzitelja, ne ekrana.
 */
test('rezultat je vidljiv i klikabilan najvise 300 ms nakon gotove analize', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __mjera: { pocetak: number; rezultat: number } };
    w.__mjera = { pocetak: 0, rezultat: 0 };
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(u: string | URL, o?: WorkerOptions) {
        super(u, o);
        if (String(u).includes('analyze-docx')) {
          this.addEventListener('message', (e) => { if ((e as MessageEvent).data?.type === 'result') w.__mjera.pocetak = performance.now(); });
        }
      }
    };
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('#analyzeBtn')) w.__mjera.pocetak = performance.now();
    }, true);
    const kadar = (): void => {
      const g = document.querySelector<HTMLElement>('#resultCockpit [data-cockpit-primary]');
      if (w.__mjera.pocetak && !w.__mjera.rezultat && g && g.getClientRects().length) {
        g.scrollIntoView({ block: 'center', behavior: 'auto' });
        const r = g.getBoundingClientRect();
        const na = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (na && g.contains(na)) w.__mjera.rezultat = performance.now();
      }
      requestAnimationFrame(kadar);
    };
    requestAnimationFrame(kadar);
  });
  const mjera = () => page.evaluate(() => (window as unknown as { __mjera: { pocetak: number; rezultat: number } }).__mjera);
  const gotov = () => page.waitForFunction(() => (window as unknown as { __mjera: { rezultat: number } }).__mjera.rezultat > 0, null, { timeout: 60_000 });
  await pokreni(page, FIXTURE_POPRAVAK);
  await gotov();
  await expect(page.locator('#resultView')).toHaveAttribute('data-result-ready', '1', { timeout: 30_000 });
  // Ista kartica, svjez dokument: moduli su vec prevedeni, mjeri se samo aplikacija.
  await pokreni(page, FIXTURE_POPRAVAK);
  await gotov();
  const m = await mjera();
  expect(m.rezultat - m.pocetak, 'rezultat ceka nakon gotove analize').toBeLessThanOrEqual(300);
});
