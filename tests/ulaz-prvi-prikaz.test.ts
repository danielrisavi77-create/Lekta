/**
 * PRVI PRIKAZ PRIJE JAVASCRIPTA: sto HTML kaze i skida dok modul jos nije stigao.
 * Kvar (2026-12-22): poster promo videa skidao se odmah iako je ispod prvog zaslona, a `/rad/` je na
 * tren pokazivao proslu akademsku godinu i kupnju paketa koje u beti nema.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPromoVideo } from '../src/routes/intake/promo-video';
import { authIntroCopy } from '../src/ui/billing-copy';

const read = (f: string): string => readFileSync(resolve(__dirname, '..', f), 'utf8').replace(/\r/g, '');
function dom(html: string): Document {
  const doc = document.implementation.createHTMLDocument('izvor');
  doc.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  return doc;
}

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('poster promo videa', () => {
  const POSTER = '/assets/promo-poster-5f9a0ac6.webp';
  // happy-dom ne reflektira svojstvo `poster` u atribut.
  const poster = (v: HTMLVideoElement): string | null => v.getAttribute('poster') ?? (v.poster || null);
  function montiraj(): HTMLVideoElement {
    document.body.innerHTML = dom(read('index.html')).querySelector('[data-intake-promo]')!.outerHTML;
    mountPromoVideo(document);
    return document.querySelector<HTMLVideoElement>('[data-promo-video]')!;
  }

  it('HTML ga ne skida, a stize tek kad je okvir blizu', () => {
    let javi: (e: Array<{ isIntersecting: boolean }>) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof javi) { javi = cb; } observe() {} disconnect = disconnect; });
    const video = montiraj();
    expect(poster(video)).toBeNull();
    javi([{ isIntersecting: false }]);
    expect(poster(video)).toBeNull();
    javi([{ isIntersecting: true }]);
    expect(poster(video)).toBe(POSTER);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('bez IntersectionObservera poster se ipak pokaze', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    expect(poster(montiraj())).toBe(POSTER);
  });
});

describe('staticni tekst /rad/ ne tvrdi nista sto JavaScript kasnije ispravlja', () => {
  const doc = dom(read('rad/index.html'));
  it('bez upisane akademske godine u izborniku FPZG-a', () => {
    for (const id of ['fpzgCohortField', 'fpzgDeadlineField']) {
      expect(doc.getElementById(id)!.textContent, id).not.toMatch(/20\d\d/);
    }
  });
  it('prijava prije JavaScripta kaze isto sto i u beti, bez kupnje', () => {
    expect(doc.querySelector('#authModal .history-privacy')!.textContent).toBe(authIntroCopy(false));
  });
});

it('ulaz montira traku napretka citanja', () => {
  const main = read('src/routes/intake/main.ts');
  expect(main).toMatch(/import \{ mountReadingProgress \} from '\.\.\/\.\.\/ui\/reading-progress'/);
  expect(main).toMatch(/^\s+mountReadingProgress\(\);$/m);
});
