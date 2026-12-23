// @vitest-environment happy-dom
/**
 * SLOJ DUBINE NE SMIJE CRTATI BEZ PRESTANKA.
 *
 * Do 2026-12 je `frame()` trazio novi kadar dokle god je hero u vidnom polju, pa je otvorena
 * naslovnica na mobitelu stalno okretala WebGL i praznila bateriju. Mjeri se stvaran broj
 * zatrazenih kadrova, ne tekst izvora.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let mediji: Record<string, boolean> = {};
let vidljivo: (isIntersecting: boolean) => void = () => {};
let kadrova = 0;
const cekaju = new Map<number, () => void>();
let iduci = 0;
let sada = 1000;
let skriven = false;
/** `document` prezivi izmedju testova, pa bi slusaci ranijeg uvoza modula crtali svoje kadrove. */
let slusaci: Array<[string, EventListenerOrEventListenerObject]> = [];

/** Protekne `ms` uz 60 kadrova u sekundi; vraca koliko je kadrova stvarno nacrtano. */
function protekni(ms: number): number {
  const prije = kadrova;
  for (let t = 0; t < ms; t += 16) {
    sada += 16;
    const red = [...cekaju.values()];
    cekaju.clear();
    for (const f of red) { kadrova += 1; f(); }
  }
  return kadrova - prije;
}

function pomak(): void {
  const e = new Event('pointermove', { bubbles: true }) as Event & { pointerType: string; clientX: number; clientY: number };
  Object.assign(e, { pointerType: 'mouse', clientX: 40, clientY: 40 });
  document.getElementById('paperCover')!.dispatchEvent(e);
}

async function ucitaj(): Promise<void> {
  document.body.innerHTML = '<section id="paperCover"></section>';
  const host = document.getElementById('paperCover')!;
  host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  await import('../src/ui/hero-depth');
}

beforeEach(() => {
  mediji = {}; kadrova = 0; cekaju.clear(); sada = 1000; skriven = false;
  vi.resetModules();
  const dodaj = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((tip: string, f: EventListenerOrEventListenerObject) => {
    slusaci.push([tip, f]);
    dodaj(tip, f);
  });
  vi.spyOn(performance, 'now').mockImplementation(() => sada);
  vi.stubGlobal('matchMedia', (upit: string) => ({ matches: mediji[upit] === true }));
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => { iduci += 1; cekaju.set(iduci, f); return iduci; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { cekaju.delete(id); });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { vidljivo = (v) => cb([{ isIntersecting: v }]); }
    observe(): void {}
  });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => skriven });
});
afterEach(() => {
  for (const [tip, f] of slusaci) document.removeEventListener(tip, f);
  slusaci = [];
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('hero-depth: potrosnja kadrova', () => {
  it('na racunalu stane nakon kratke neaktivnosti i nastavi na pomak', async () => {
    await ucitaj();
    expect(protekni(1000), 'sentinel: dok traje aktivnost petlja mora raditi').toBeGreaterThan(50);
    protekni(5000);
    expect(protekni(10_000), 'nakon mirovanja ni jedan kadar').toBe(0);
    pomak();
    expect(protekni(1000), 'pomak nastavlja petlju punom brzinom').toBeGreaterThan(50);
    protekni(5000);
    expect(protekni(10_000)).toBe(0);
  });

  it('na dodirnom zaslonu nema petlje', async () => {
    mediji['(pointer: coarse)'] = true;
    await ucitaj();
    expect(document.querySelector('.hero-atmos'), 'mirni kadar i dalje postoji').not.toBeNull();
    expect(protekni(10_000)).toBe(0);
  });

  it('uz prefers-reduced-motion nema petlje ni nakon pomaka', async () => {
    mediji['(prefers-reduced-motion: reduce)'] = true;
    await ucitaj();
    pomak();
    expect(protekni(5000)).toBe(0);
  });

  it('skrivena kartica stoji, a povratak ne pali petlju za hero izvan vidnog polja', async () => {
    await ucitaj();
    skriven = true; document.dispatchEvent(new Event('visibilitychange'));
    pomak();
    expect(protekni(1000)).toBe(0);
    vidljivo(false);
    skriven = false; document.dispatchEvent(new Event('visibilitychange'));
    expect(protekni(1000), 'hero je odskrolan').toBe(0);
    vidljivo(true);
    expect(protekni(1000)).toBeGreaterThan(50);
  });
});
