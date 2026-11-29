import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hideSessionExpired, showSessionExpired, SESSION_EXPIRED_MESSAGE } from '../src/ui/rad-entry';

const ROOT = resolve(__dirname, '..');
const RAD = readFileSync(resolve(ROOT, 'rad', 'index.html'), 'utf8');
const APP = readFileSync(resolve(ROOT, 'src', 'ui', 'app.ts'), 'utf8');

function mount(): void {
  const body = RAD.slice(RAD.indexOf('<body'));
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '');
}

describe('/rad/: istekla prijava', () => {
  it('traka nosi tocnu poruku i gumb, a po zadanom je skrivena', () => {
    mount();
    const banner = document.querySelector('#sessionExpired');
    expect(banner?.classList.contains('hidden')).toBe(true);
    expect(banner?.textContent).toContain(SESSION_EXPIRED_MESSAGE);
    expect(document.querySelector('#sessionExpiredBtn')).not.toBeNull();
  });

  it('prikaz trake ne dira dokument ni stanje, a gumb pokrece ponovnu prijavu', () => {
    mount();
    const dropzone = document.querySelector('#dropzone') as HTMLElement;
    dropzone.classList.add('has-file');
    const wizard = document.querySelector('#wizardView') as HTMLElement;
    wizard.dataset.step = '3';
    const before = document.querySelector('#wizardView')!.innerHTML;
    const signIn = vi.fn();

    expect(showSessionExpired(document, signIn)).toBe(true);
    expect(document.querySelector('#sessionExpired')!.classList.contains('hidden')).toBe(false);
    expect(document.querySelector('#wizardView')!.innerHTML).toBe(before);
    expect(dropzone.classList.contains('has-file')).toBe(true);
    expect(wizard.dataset.step).toBe('3');

    (document.querySelector('#sessionExpiredBtn') as HTMLButtonElement).click();
    expect(signIn).toHaveBeenCalledTimes(1);

    hideSessionExpired(document);
    expect(document.querySelector('#sessionExpired')!.classList.contains('hidden')).toBe(true);
  });

  it('bez trake na stranici vraca false (pozivatelj otvara obicnu prijavu)', () => {
    document.body.innerHTML = '<main></main>';
    expect(showSessionExpired(document, () => {})).toBe(false);
  });

  it('svaki 401 iz /rad/ ide kroz expireSession, ne kroz golu poruku', () => {
    expect(APP).toContain('expire(openAuth,');
    expect(APP).not.toContain("toast('Prijava je potrebna za puni izvještaj.')");
    expect(APP).not.toContain("toast('Za kupnju paketa potrebna je prijava.')");
  });
});

describe('/rad/: ulaz i dostupnost', () => {
  it('mobilni gumb Profil postoji u tijelu stranice', () => {
    mount();
    expect(document.querySelector('#radProfilBtn')?.textContent).toBe('Profil');
  });

  it('hint dodira je vezan na kontrolu preko aria-describedby', () => {
    mount();
    const ids = (document.querySelector('#browseBtn')!.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toContain('radTouchHint');
    expect(document.getElementById('radTouchHint')).not.toBeNull();
  });

  it('isti koraci imaju isto ime: Dokument, Provjera, Popravak', () => {
    expect(RAD).toContain('Provjeri dokument →');
    expect(RAD).not.toContain('Analiziraj dokument');
    expect(RAD).not.toContain('III. Preciznija provjera');
  });

  it('primjer izvjestaja je oznacen kao primjer', () => {
    mount();
    const ex = document.querySelector('[data-testid="report-example"]');
    expect(ex?.textContent).toContain('nije tvoj rad');
  });
});
