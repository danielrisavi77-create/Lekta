// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { bindSectionScenes } from '../src/shared/section-scenes';

// Stvarni markup /saznaj-vise/, ne fixture: gard pada ako stranica izgubi scene ili ozicenje.
const html = readFileSync('saznaj-vise/index.html', 'utf8').replace(/\r/g, '');
const body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));

describe('sekcijske scene na /saznaj-vise/', () => {
  beforeEach(() => {
    document.body.innerHTML = body.replace(/^<body[^>]*>/, '');
    bindSectionScenes(document);
  });

  it('gumb Rucna usluga mijenja nacin privatnosti i aria-pressed', () => {
    const root = document.querySelector<HTMLElement>('.ks-priv')!;
    const [auto, man] = [...root.querySelectorAll<HTMLButtonElement>('.ks-priv-btn')];
    expect(root.getAttribute('data-mode')).toBe('auto');
    man.click();
    expect(root.getAttribute('data-mode')).toBe('manual');
    expect(man.getAttribute('aria-pressed')).toBe('true');
    expect(auto.getAttribute('aria-pressed')).toBe('false');
  });

  it('koraci Kako radi i komentari dokumenta mijenjaju scenu', () => {
    const kako = document.querySelector<HTMLElement>('.ks-kako')!;
    const koraci = [...kako.querySelectorAll<HTMLElement>('.ks-step')];
    expect(koraci.length).toBeGreaterThan(1);
    koraci[koraci.length - 1].click();
    expect(kako.getAttribute('data-scene')).toBe(koraci[koraci.length - 1].dataset.k);

    const grid = document.querySelector<HTMLElement>('.ks-doc-grid')!;
    const di = [...grid.querySelectorAll<HTMLElement>('.ks-di')];
    expect(di.length).toBeGreaterThan(1);
    di[1].click();
    expect(grid.getAttribute('data-issue')).toBe(di[1].dataset.k);
  });

});
