// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Kanon demoa (revizija A-02..A-05). Ponasanje se mjeri na izvedenom DOM-u sva tri zaslona; CSS se
 * parsira po deklaracijama (demo ima vlastiti list tokena, pa ga globalni gardovi ne hvataju).
 */
const css = readFileSync(join(process.cwd(), 'src/demo/demo.css'), 'utf8');

const ZABRANJENO = ['PROVJERENO', 'Tvoj rad nije izgubljen', 'pažljivo pregledati', 'TEHNIČKA OCJENA'];

function tekstEkrana(): string {
  return document.querySelector('#demoApp')?.textContent ?? '';
}

function klik(selector: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error('Nema elementa ' + selector);
  el.click();
}

describe('demo: istinit copy i sljedeci korak (A-02, A-05)', () => {
  it('svaki zaslon je bez obecanja koja nemaju pokrice, a rezultat ima jedan primarni CTA na /#top', async () => {
    vi.resetModules();
    document.body.innerHTML = '<main id="demoApp"></main>';
    await import('./main');

    const upload = tekstEkrana();
    klik('[data-action="start"]');
    const analiza = tekstEkrana();
    klik('[data-action="skip"]');
    const rezultat = tekstEkrana();
    klik('[data-action="toggle-advanced"]');
    const napredno = tekstEkrana();

    for (const tekst of [upload, analiza, rezultat, napredno]) {
      for (const fraza of ZABRANJENO) expect(tekst).not.toContain(fraza);
    }
    expect(rezultat).toContain('DEMO PRIMJER');
    expect(napredno).toContain('Izmišljen broj');

    // Jedan primarni gumb po zaslonu; to je poveznica na analizator, ne ponavljanje demoa.
    const primarni = document.querySelectorAll('#demoApp .result-view .primary-action');
    expect(primarni).toHaveLength(1);
    const cta = primarni[0] as HTMLAnchorElement;
    expect(cta.tagName).toBe('A');
    expect(cta.hasAttribute('data-analyzer-cta')).toBe(true);
    expect(cta.getAttribute('href')).toBe('/#top');
    expect(cta.textContent).toContain('Provjeri svoj rad');

    // Presuda nalaza ide u tocku, ne u rub kartice.
    const tocke = [...document.querySelectorAll('.finding-card .severity-dot')].map((t) => t.className);
    expect(tocke).toEqual(['severity-dot dot-important', 'severity-dot dot-warning', 'severity-dot dot-info']);
  });
});

describe('demo.css: kanon Korektorskog stola (A-03, A-04)', () => {
  it('nema border-left akcenta', () => {
    expect(css).not.toMatch(/border-left\s*:/);
  });

  it('nijedan radius u pikselima nije veci od 2px', () => {
    const vrijednosti = [...css.matchAll(/border-radius\s*:\s*([^;}]+)/g)].map((m) => m[1]);
    expect(vrijednosti.length).toBeGreaterThan(0);
    for (const v of vrijednosti) {
      for (const px of v.matchAll(/(\d+(?:\.\d+)?)px/g)) expect(Number(px[1]), v).toBeLessThanOrEqual(2);
    }
  });

  it('zelena i ruzicasta ne postoje izvan presude: nema --green ni --red-soft', () => {
    expect(css).not.toMatch(/--green|--red-soft|#7bb889|123,\s*184,\s*137/);
  });

  it('logo i gumb "Počni ispočetka" imaju metu od najmanje 44px', () => {
    expect(css).toMatch(/\.demo-brand\{[^}]*min-height:44px/);
    expect(css).toMatch(/\.restart-button\{[^}]*min-height:44px/);
  });

  it('em u naslovu je brand crvena', () => {
    expect(css).toMatch(/\.view-intro h1 em,\.result-heading h1 em\{color:var\(--red\)/);
  });
});
