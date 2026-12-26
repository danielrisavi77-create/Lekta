import type { Page } from '@playwright/test';

const PRAG_SERIF = 20;
const PRAG_TEKST = 13;
/** Mjesta na kojima je mono po naravi stvari. Popis je kratak namjerno. */
const STROJNO = 'code, kbd, samp, pre, .profile-fingerprint, .diff-code';

export async function nalazi(page: Page, ime: string): Promise<string[]> {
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

export async function odbijAnalitiku(page: Page): Promise<void> {
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
}
