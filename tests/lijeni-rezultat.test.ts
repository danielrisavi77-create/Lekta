/**
 * KOD REZULTATA DOLAZI LIJENO, A NJEGOV PAD NE GUBI RAD.
 *
 * Od 2026-12-22 `/rad/` rezultat i popravak dohvaca tek kad korisnik posegne za datotekom. Time je
 * nastao nov nacin pada: analiza gotova, a kod koji je prikazuje ne stigne (mreza ili nova objava).
 * Ovdje se tvrdi da tada postoji poruka s ponovnim pokusajem i da on prikaze VEC IZRACUNAT rezultat.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/shared/browser-storage';
import { ubaciStranicu } from './helpers/dom-fixture';

vi.mock('../src/shared/ui-boot', () => ({}));

const DOCX = readFileSync(resolve(__dirname, 'fixtures/docx/lo-fpzg-zavrsni-neuskladjen.docx'));

describe('dohvat lijenog dijela', () => {
  beforeEach(() => { vi.resetModules(); document.body.innerHTML = '<div id="dropzone"></div><div id="dropError" class="hidden"></div>'; });

  it('uspjeh se dijeli, a neuspjeh se ne pamti', async () => {
    const { createPartLoader } = await import('../src/ui/result-parts-loader');
    let zove = 0;
    const dio = createPartLoader(async () => { zove += 1; if (zove === 1) throw new Error('mreza'); return zove; });
    dio.prefetch();
    await expect(dio.load()).rejects.toThrow('mreza');
    expect(await Promise.all([dio.load(), dio.load()])).toEqual([2, 2]);
    expect(await dio.load()).toBe(2);
  });

  it('prvi pad nudi ponovni pokusaj, a ponovljeni i osvjezavanje; uspjeh to vraca na pocetak', async () => {
    const { showPartFailure, partLoaded } = await import('../src/ui/result-parts-loader');
    const okvir = document.getElementById('dropError')!;
    const ponovi = vi.fn();
    const osvjezavanje = () => okvir.querySelector('[data-part-reload]');
    showPartFailure('Poruka.', ponovi);
    expect(okvir.textContent).toContain('Poruka.');
    expect(okvir.classList.contains('hidden')).toBe(false);
    expect(osvjezavanje()).toBeNull();
    const gumb = okvir.querySelector<HTMLButtonElement>('[data-part-retry]')!;
    gumb.focus();
    gumb.click();
    gumb.click();
    expect(ponovi, 'drugi klik dok pokusaj traje ne pokrece novi').toHaveBeenCalledTimes(1);
    expect(okvir.classList.contains('hidden'), 'znak ucitavanja ostaje vidljiv').toBe(false);
    expect(okvir.textContent).toContain('Ponovno učitavam');
    expect(document.activeElement).toBe(gumb);
    showPartFailure('Poruka.', ponovi);
    expect(osvjezavanje()).not.toBeNull();
    partLoaded();
    showPartFailure('Poruka.', ponovi);
    expect(osvjezavanje()).toBeNull();
  });
});

describe('analiza na /rad/ kad kod rezultata ne stigne', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules(); vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('bez mreze'); })); });
  afterEach(() => { vi.doUnmock('../src/ui/result-parts'); vi.unstubAllGlobals(); localStorage.clear(); document.body.innerHTML = ''; });

  it('poruka, isti rad i isti rezultat nakon ponovnog pokusaja, bez druge analize', async () => {
    localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({ profileRulesEndpoint: '', supabaseUrl: '', analyticsEndpoint: '', errorEndpoint: '' }));
    vi.doMock('../src/ui/result-parts', () => { throw new Error('komad ne postoji'); });
    const klijent = await import('../src/analysis/analyze-docx-client');
    const analiza = vi.spyOn(klijent, 'analyzeDocxOffThread');
    ubaciStranicu();
    const { initAnalyzerApp } = await import('../src/ui/app');
    initAnalyzerApp(document);
    const input = document.querySelector<HTMLInputElement>('#fileInput')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([DOCX], 'rad.docx')] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const btn = document.querySelector<HTMLButtonElement>('#analyzeBtn')!;
    await vi.waitFor(() => expect(document.querySelector('#wizardView')!.getAttribute('data-step')).not.toBe('1'), 15_000);
    for (const [sel, v] of [['#institutionSelect', 'unizg'], ['#unitSelect', 'fpzg'], ['#programSelect', 'Prijediplomski studij Novinarstvo'], ['#workType', 'final']] as const) {
      const el = document.querySelector<HTMLSelectElement>(sel)!;
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const ponovi = () => document.querySelector<HTMLButtonElement>('#dropError [data-part-retry]');
    await vi.waitFor(() => {
      if (ponovi()) return;
      if (!btn.disabled) btn.click();
      throw new Error('poruka jos nije prikazana');
    }, { timeout: 40_000, interval: 500 });
    expect(document.querySelector('#dropError')!.textContent).toContain('Rad je i dalje ovdje');
    expect(document.querySelector('#selectedName')!.textContent).toBe('rad.docx');
    expect(document.querySelector('#resultView')!.classList.contains('hidden')).toBe(true);
    expect(localStorage.getItem(STORAGE_KEYS.history)).toBeNull();

    const analizaDoPada = analiza.mock.calls.length;
    expect(analizaDoPada).toBeGreaterThan(0);
    vi.doUnmock('../src/ui/result-parts');
    ponovi()!.click();
    await vi.waitFor(() => expect(document.querySelector('#resultView')!.classList.contains('hidden')).toBe(false), 20_000);
    expect(analiza.mock.calls.length).toBe(analizaDoPada);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.history) ?? '[]')).toHaveLength(1);
  }, 120_000);
});
