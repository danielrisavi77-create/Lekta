import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LOCAL_DOCUMENT_TTL_MS } from '../src/session/local-document-session';
import { localRetentionText } from '../src/routes/my-work/view-model';

/**
 * ULAZ `/moji-radovi/` IZVRSEN NAD STVARNIM MARKUPOM STRANICE (A-01, A-18).
 *
 * Mjeri se ono sto korisnik dobije u DOM-u nakon pokretanja rute, ne tekst izvora: neprijavljen
 * student mora dobiti poveznicu na `/rad/`, gdje je prijava, a opis pohrane rok iz konstante.
 */

const STRANICA = readFileSync(resolve(__dirname, '..', 'moji-radovi', 'index.html'), 'utf8');
const TIJELO = STRANICA.slice(STRANICA.indexOf('<main'), STRANICA.indexOf('</main>') + '</main>'.length);

async function pokreni(): Promise<void> {
  document.body.innerHTML = TIJELO;
  localStorage.clear();
  vi.resetModules();
  await import('../src/routes/my-work/main');
  await vi.waitFor(() => {
    expect(document.getElementById('accountWork')?.getAttribute('aria-busy')).toBe('false');
  });
}

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('ulaz /moji-radovi/ u DOM-u', () => {
  it('neprijavljen student dobiva poveznicu na /rad/, ne na ulaz bez prijave', async () => {
    await pokreni();
    const racun = document.getElementById('accountWork')!;
    const poveznice = [...racun.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(racun.textContent).toContain('Nisi prijavljen.');
    expect(poveznice).toEqual(['/rad/']);
  });

  it('opis lokalne pohrane nosi rok iz LOCAL_DOCUMENT_TTL_MS', async () => {
    await pokreni();
    expect(document.getElementById('localRetention')?.textContent).toBe(localRetentionText(LOCAL_DOCUMENT_TTL_MS));
  });
});
