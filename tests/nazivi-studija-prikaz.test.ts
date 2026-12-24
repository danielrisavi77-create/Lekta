/**
 * NAZIVI STUDIJA S KVACICAMA NA SVAKOM ISPISU. Katalog ih nosi bez dijakritike jer su KLJUCEVI
 * (`value`, `?smjer=`, spremljeni odabir), pa se dijakritika vraca tek pri ispisu, a kljuc ostaje.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSiteProfileDrawer } from '../src/shared/site-profile-drawer';
import { predodabirFakulteta } from '../src/shared/intake-choice';
import { STORAGE_KEYS, safeStorageSet } from '../src/shared/browser-storage';
import { ubaciStranicu } from './helpers/dom-fixture';

vi.mock('../src/shared/ui-boot', () => ({}));

const KLJUC = 'Diplomski strucni studiji VSITE';
const NAZIV = 'Diplomski stručni studiji VSITE';
/** Opcija ciji je `value` sirovi kljuc; tekst je ono sto korisnik cita. */
const opcija = (sel: string): string | undefined =>
  [...document.querySelectorAll<HTMLOptionElement>(`${sel} option`)].find((o) => o.value === KLJUC)?.textContent ?? undefined;

beforeEach(() => { localStorage.clear(); });

describe('naziv studija', () => {
  it('ladica profila: tekst s kvacicama, vrijednost nepromijenjena', () => {
    document.body.innerHTML = '<button id="t"></button>';
    safeStorageSet(STORAGE_KEYS.preferences, { institution: 'vsite', unit: 'vsite', program: KLJUC, workType: 'graduate' });
    openSiteProfileDrawer(document, document.getElementById('t')!, () => undefined);
    expect(opcija('#siteProfileProgram')).toBe(NAZIV);
    document.querySelector<HTMLDialogElement>('dialog')!.close();
  });

  it('plocica ulaza', () => {
    const p = predodabirFakulteta('', { unit: 'vsite', program: KLJUC, workType: 'graduate' });
    expect(p?.program).toBe(KLJUC);
    expect(p?.natpis).toContain(NAZIV);
  });

  it('/rad/: izbornik i naziv profila', async () => {
    localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({ profileRulesEndpoint: '', analyticsEndpoint: '', errorEndpoint: '' }));
    ubaciStranicu();
    const { initAnalyzerApp } = await import('../src/ui/app');
    initAnalyzerApp(document);
    const postavi = (sel: string, v: string) => {
      const el = document.querySelector<HTMLSelectElement>(sel)!;
      el.value = v; expect(el.value, sel).toBe(v);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    postavi('#institutionSelect', 'vsite');
    postavi('#unitSelect', 'vsite');
    postavi('#programSelect', KLJUC);
    expect(opcija('#programSelect')).toBe(NAZIV);
    await vi.waitFor(() => expect(document.querySelector('#profileNote')!.textContent).toContain(NAZIV));
    expect(document.querySelector('#profileNote')!.textContent).not.toContain('strucni');
  });
});
