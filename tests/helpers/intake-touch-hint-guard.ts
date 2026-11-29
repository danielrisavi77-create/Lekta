import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

/**
 * GARD A-09: zamjena natpisa na ulazu MJERI SE U PREGLEDNIKU (izracunati stil), ne nad izvorom.
 * Isto kao `tests/ux/intake-entry.spec.ts`, ali nad zadanim CSS-om pa mutant (izvor stila) moze pasti.
 * Vraca popis problema; prazan je cisto. Kontekst s dodirom (`hasTouch` + `isMobile`) daje
 * `(pointer: coarse)`, obican kontekst `(pointer: fine)`.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const ULAZ_CSS = (): string => readFileSync(resolve(ROOT, 'src/routes/intake/intake.css'), 'utf8').replace(/\r/g, '');

function akcijaMarkup(): string {
  const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8').replace(/\r/g, '');
  const od = html.indexOf('<span class="intake-akcija">');
  const kraj = html.indexOf('</span>\n          </div>', od);
  if (od < 0 || kraj < 0) throw new Error('intake-akcija nije pronaden u index.html');
  return html.slice(od, kraj) + '</span>';
}

export async function provjeriZamjenuNatpisa(css: string): Promise<string[]> {
  const preglednik = await chromium.launch();
  const problemi: string[] = [];
  try {
    const stanja = [
      { ime: 'dodir', opcije: { hasTouch: true, isMobile: true }, hint: false, dodir: true },
      { ime: 'mis', opcije: {}, hint: true, dodir: false },
    ];
    for (const s of stanja) {
      const ctx = await preglednik.newContext({ viewport: { width: 390, height: 844 }, ...s.opcije });
      const page = await ctx.newPage();
      await page.setContent(`<style>${css}</style><div>${akcijaMarkup()}</div>`);
      const vidljivo = await page.evaluate(() => {
        const v = (q: string): boolean => {
          const el = document.querySelector<HTMLElement>(q);
          return !!el && getComputedStyle(el).display !== 'none';
        };
        return { hint: v('.intake-hint'), dodir: v('.intake-hint-dodir') };
      });
      if (vidljivo.hint !== s.hint) problemi.push(`${s.ime}: .intake-hint vidljiv=${vidljivo.hint}, ocekivano ${s.hint}`);
      if (vidljivo.dodir !== s.dodir) problemi.push(`${s.ime}: .intake-hint-dodir vidljiv=${vidljivo.dodir}, ocekivano ${s.dodir}`);
      await ctx.close();
    }
  } finally {
    await preglednik.close();
  }
  return problemi;
}
