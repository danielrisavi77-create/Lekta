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
  const problemi: string[] = [];
  /* Vrsta pokazivaca se namece argumentima Blinka (primaryPointerType: 2 = coarse, 4 = fine), ne
     ovisi o uredjajima stroja: CI Linux i lokalni Windows inace javljaju razlicito. */
  const stanja = [
    { ime: 'dodir', pokazivac: 2, lebdenje: 1, hint: false, dodir: true },
    { ime: 'mis', pokazivac: 4, lebdenje: 4, hint: true, dodir: false },
  ];
  for (const s of stanja) {
    const preglednik = await chromium.launch({
      args: [`--blink-settings=primaryPointerType=${s.pokazivac},availablePointerTypes=${s.pokazivac},primaryHoverType=${s.lebdenje},availableHoverTypes=${s.lebdenje}`],
    });
    try {
      const page = await preglednik.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent(`<style>${css}</style><div>${akcijaMarkup()}</div>`);
      const vidljivo = await page.evaluate(() => {
        const v = (q: string): boolean => {
          const el = document.querySelector<HTMLElement>(q);
          return !!el && getComputedStyle(el).display !== 'none';
        };
        return { hint: v('.intake-hint'), dodir: v('.intake-hint-dodir'), coarse: matchMedia('(pointer: coarse)').matches };
      });
      if (vidljivo.coarse !== (s.pokazivac === 2)) problemi.push(`${s.ime}: preglednik nije prihvatio vrstu pokazivaca`);
      if (vidljivo.hint !== s.hint) problemi.push(`${s.ime}: .intake-hint vidljiv=${vidljivo.hint}, ocekivano ${s.hint}`);
      if (vidljivo.dodir !== s.dodir) problemi.push(`${s.ime}: .intake-hint-dodir vidljiv=${vidljivo.dodir}, ocekivano ${s.dodir}`);
    } finally {
      await preglednik.close();
    }
  }
  return problemi;
}
