import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp, cekajKorak } from './app-ready';

/**
 * ČITLJIVOST GLASOVA na mobitelu (odluka 24. 12. 2026, dopuna F19 "z7:a").
 *
 *   Instrument Serif  samo naslovi i velike brojke, 20 px i više
 *   Geist             sav ostali tekst sučelja
 *   Geist Mono        samo strojno (kod, naziv datoteke, poravnati brojevi)
 *   Georgia           tekst studentova rada (izuzet iz pragova, to je tuđi dokument)
 *
 * Mjeri se IZRAČUNATI stil svakog vidljivog teksta, ne CSS izvor: kaskada je ono što čitatelj vidi.
 */
const FIXTURE = path.resolve('tests/fixtures/docx-authored/fpzg--final--prijediplomski--neuredan.docx');
const PRAG_SERIF = 20;
const PRAG_TEKST = 13;
/** Mjesta na kojima je mono po naravi stvari. Popis je kratak namjerno. */
const STROJNO = 'code, kbd, samp, pre, .profile-fingerprint, .diff-code';

async function nalazi(page: Page, ime: string): Promise<string[]> {
  await page.evaluate(async () => { await document.fonts.ready; });
  return page.evaluate(([ekran, serifPrag, tekstPrag, strojno]) => {
    const out = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let mjereno = 0;
    const provjeri = (el: Element, tekst: string): void => {
      const stil = getComputedStyle(el);
      const obitelj = stil.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
      if (obitelj === 'Georgia') return;
      const px = Math.round(parseFloat(stil.fontSize) * 100) / 100;
      if (px === 0) return;
      const gdje = `${ekran}: ${el.tagName.toLowerCase()}.${String((el as HTMLElement).className?.toString?.() ?? '').trim().split(/\s+/).join('.')} "${tekst.slice(0, 40)}" ${obitelj} ${px}px`;
      mjereno += 1;
      if (obitelj === 'Instrument Serif') { if (px < (serifPrag as number)) out.add(`SERIF<${serifPrag} ${gdje}`); }
      else if (obitelj === 'Geist Mono') { if (!el.closest(strojno as string)) out.add(`MONO ${gdje}`); }
      else if (obitelj !== 'Geist') out.add(`TREĆI-FONT ${gdje}`);
      if (px < (tekstPrag as number)) out.add(`SITNO ${gdje}`);
    };
    const vidljiv = (el: Element): boolean => {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const r = el.getBoundingClientRect();
      // Sadržaj samo za čitače ekrana (1 px okvir) se ne crta.
      return r.width > 2 && r.height > 2;
    };
    while (walker.nextNode()) {
      const tekst = walker.currentNode.textContent?.trim() ?? '';
      const el = walker.currentNode.parentElement;
      // Sami znakovi (strelice, kvačice, crtice) nisu tekst za čitanje.
      if (!el || !/[\p{L}\p{N}]/u.test(tekst)) continue;
      // `aria-hidden` podstabla su ukrasni crteži (minijature dokumenta i sheme), ne tekst sučelja.
      if (el.closest('script, style, noscript, option, svg, [aria-hidden="true"]')) continue;
      if (vidljiv(el)) provjeri(el, tekst);
    }
    for (const el of document.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
      if (['hidden', 'file', 'checkbox', 'radio', 'range'].includes(el.type)) continue;
      if (vidljiv(el)) provjeri(el, el.value || el.getAttribute('placeholder') || el.name || el.id);
    }
    if (mjereno < 10) out.add(`${ekran}: izmjereno samo ${mjereno} tekstova, gard ne mjeri ništa`);
    return [...out];
  }, [ime, PRAG_SERIF, PRAG_TEKST, STROJNO] as const);
}

async function odbijAnalitiku(page: Page): Promise<void> {
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('naslovnica: glasovi i najmanja veličina', async ({ page }) => {
  await page.goto('/');
  await odbijAnalitiku(page);
  expect(await nalazi(page, 'naslovnica')).toEqual([]);
  expect(await page.evaluate(() => document.fonts.check('400 15px "Geist"'))).toBe(true);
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

/** Ostale javne stranice: isti pragovi. */
for (const put of ['/saznaj-vise/', '/alati.html', '/citat.html', '/kartice.html', '/literatura.html', '/izjava.html', '/naslovnica.html', '/moji-radovi/']) {
  test(`javna stranica ${put}`, async ({ page }) => {
    await page.goto(put);
    await odbijAnalitiku(page);
    expect(await nalazi(page, put)).toEqual([]);
  });
}
