import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { cekajApp } from './app-ready';

/**
 * NAPREDAK ODMAH (vlasnik, 2026-12-24): klik na "Provjeri dokument" pokazuje ekran provjere i dok
 * pravila fakulteta jos stizu ili dohvat padne. Analiza ceka pravila, ekran ne. Uz to: klik dok
 * aplikacija cita profil ne smije otvoriti list, a neprepoznat fakultet ili studij otvara list s razlogom.
 *
 * Na razvojnom posluzitelju pravila stizu dinamickim uvozom teskog JSON-a, pa ga ruta usporava ili
 * prekida. Mreznog providera i njegov ponovni pokusaj mjeri `tests/profile-rules-client*.test.ts`.
 */
const FPZG = path.resolve('tests/fixtures/docx/lo-fpzg-zavrsni-neuskladjen.docx');
const BEZ_STUDIJA = path.resolve('tests/fixtures/docx/mef-doktorski-disertacija.docx');
const PRAVILA = '**/verified-profiles-heavy.json*';
const ROK = 100;

async function otvori(page: Page): Promise<void> {
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
}

/** Ucitaj rad i po potrebi rucno odaberi FPZG i studij (bez klika na provjeru). */
async function pripremiRad(page: Page): Promise<void> {
  await page.locator('#fileInput').setInputFiles(FPZG);
  const gumb = page.locator('#analyzeBtn');
  await expect(gumb).toBeEnabled({ timeout: 20_000 });
  if (await page.locator('#programSelect').inputValue()) return;
  await gumb.click();
  const fakultet = page.locator('#unitSelect');
  if (!(await fakultet.inputValue())) {
    await page.locator('#institutionSelect').selectOption('unizg');
    await fakultet.selectOption('fpzg');
  }
  await page.locator('#programSelect').selectOption('Diplomski studij Politologija');
  await page.locator('#profileSheetDone').click();
  await expect(page.locator('#profileSheet')).toBeHidden();
  await expect(gumb).toBeEnabled();
}

/** Stranica sama mjeri: od klika do prvog kadra s vidljivim ekranom provjere. */
async function mjeriDoEkrana(page: Page): Promise<() => Promise<{ ms: number; recenica: string }>> {
  await page.evaluate(() => {
    const w = window as unknown as { __ekran: { klik: number; ms: number; recenica: string } };
    w.__ekran = { klik: 0, ms: -1, recenica: '' };
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('#analyzeBtn')) w.__ekran.klik = performance.now();
    }, true);
    const kadar = (): void => {
      const s = w.__ekran;
      const m = document.querySelector<HTMLElement>('#progressMessage');
      if (s.klik && s.ms < 0 && m && document.querySelector('#progressView')!.getClientRects().length) {
        s.ms = performance.now() - s.klik;
        const r = m.getBoundingClientRect();
        s.recenica = r.width > 1 && r.height > 1 ? m.textContent ?? '' : '';
      }
      requestAnimationFrame(kadar);
    };
    requestAnimationFrame(kadar);
  });
  return async () => {
    await page.waitForFunction(() => (window as unknown as { __ekran: { ms: number } }).__ekran.ms >= 0, null, { timeout: 30_000 });
    return page.evaluate(() => (window as unknown as { __ekran: { ms: number; recenica: string } }).__ekran);
  };
}

for (const [ime, odbij] of [['spor dohvat pravila (5 s)', false], ['odbijen dohvat pravila', true]] as const) {
  test(`${ime}: ekran provjere odmah, s istinitom recenicom, pa rezultat`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.route(PRAVILA, async (route) => {
      await new Promise((r) => setTimeout(r, 5_000));
      if (odbij) await route.abort();
      else await route.continue();
    });
    await otvori(page);
    await pripremiRad(page);
    const mjera = await mjeriDoEkrana(page);
    await page.locator('#analyzeBtn').click();
    const { ms, recenica } = await mjera();
    expect(ms, 'klik -> ekran provjere').toBeLessThanOrEqual(ROK);
    expect(recenica, 'ekran kaze sto ceka').toBe('Dohvaćam pravila fakulteta');
    await expect(page.locator('#resultView')).toBeVisible({ timeout: 60_000 });
    // Kvar dohvata je otvorena opca provjera, nikad tiho bodovan djelomican profil.
    const opca = page.locator('#resultView').getByText(/pravila fakulteta nisu učitana/i).first();
    if (odbij) await expect(opca).toBeAttached();
    else await expect(opca).toHaveCount(0);
  });
}

test('prekid dok se cekaju pravila: analiza ne krene ni kad pravila stignu', async ({ page }) => {
  await page.route(PRAVILA, async (route) => {
    await new Promise((r) => setTimeout(r, 5_000));
    await route.continue();
  });
  await otvori(page);
  await pripremiRad(page);
  await page.locator('#analyzeBtn').click();
  await page.locator('#cancelAnalysisBtn').click();
  await expect(page.locator('#progressView')).toBeHidden();
  await page.waitForTimeout(8_000);
  await expect(page.locator('#resultView')).toBeHidden();
  await expect(page.locator('#progressView')).toBeHidden();
  await expect(page.locator('#analyzeBtn')).toBeEnabled();
});

test('neprepoznat fakultet: klik otvara list profila s razlogom uz polje', async ({ page }) => {
  await otvori(page);
  await page.locator('#fileInput').setInputFiles(BEZ_STUDIJA);
  await expect(page.locator('#analyzeBtn')).toBeEnabled({ timeout: 20_000 });
  await page.locator('#analyzeBtn').click();
  await expect(page.locator('#profileSheet')).toBeVisible();
  await expect(page.locator('#unitSelectError')).toHaveText('Odaberi fakultet');
});

test('dok cita profil: dodir ne otvara list i ne pokrece nista', async ({ page }) => {
  await page.route('**/intake-gate*', async (route) => {
    await new Promise((r) => setTimeout(r, 4_000));
    await route.continue();
  });
  await otvori(page);
  await page.locator('#fileInput').setInputFiles(BEZ_STUDIJA);
  const gumb = page.locator('#analyzeBtn');
  await expect(gumb).toHaveText('Čitam profil…');
  await expect(gumb).toBeDisabled();
  await gumb.click({ force: true });
  await expect(page.locator('#profileSheet')).toBeHidden();
  await expect(page.locator('#progressView')).toBeHidden();
});
