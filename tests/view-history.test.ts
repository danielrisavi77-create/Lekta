/**
 * "Natrag" na /rad/: plan -> rezultat -> priprema, naprijed obrnuto, jedan zapis po razini.
 * Lazna povijest je asinkrona kao prava: `go` se izvrsi tek u sljedecem taktu.
 */
import { describe, expect, it } from 'vitest';
import { createViewHistory, type ViewLevel } from '../src/routes/workspace/view-history';

function lazniPreglednik(pocetak: Array<{ state: unknown; url: string }> = [{ state: null, url: '/' }, { state: null, url: '/rad/' }]) {
  const zapisi = [...pocetak];
  let i = zapisi.length - 1;
  let slusac: ((e: PopStateEvent) => void) | null = null;
  let izasao = false;
  const cekaju: Array<() => void> = [];
  const skok = (d: number): void => {
    const cilj = i + d;
    if (cilj < 0 || cilj >= zapisi.length) return;
    i = cilj;
    if (zapisi[i]!.url === '/') { izasao = true; return; }
    slusac?.({ state: zapisi[i]!.state } as PopStateEvent);
  };
  const history = {
    get state() { return zapisi[i]!.state; },
    pushState(state: unknown, _t: string, url: string) { zapisi.splice(i + 1); zapisi.push({ state: structuredClone(state), url }); i += 1; },
    replaceState(state: unknown, _t: string, url: string) { zapisi[i] = { state: structuredClone(state), url }; },
    go(d: number) { cekaju.push(() => skok(d)); },
    back() { cekaju.push(() => skok(-1)); },
  };
  const location = { get pathname() { return zapisi[i]!.url.split('#')[0]!; }, search: '', get hash() { const h = zapisi[i]!.url.split('#')[1]; return h ? `#${h}` : ''; } };
  const win = {
    history, location,
    addEventListener: (_: string, f: (e: PopStateEvent) => void) => { slusac = f; },
    removeEventListener: () => { slusac = null; },
  } as unknown as Window;
  const miruj = (): void => { while (cekaju.length) cekaju.shift()!(); };
  return {
    win, miruj, zapisi,
    get url() { return zapisi[i]!.url; }, get izasao() { return izasao; },
    natrag() { skok(-1); miruj(); }, naprijed() { skok(1); miruj(); },
    sidro(id: string) { zapisi.splice(i + 1); zapisi.push({ state: null, url: `/rad/#${id}` }); i += 1; slusac?.({ state: null } as PopStateEvent); miruj(); },
  };
}

function ruta(b: ReturnType<typeof lazniPreglednik>) {
  const s = { prikaz: 0 as ViewLevel, rezultat: false, crtanja: 0 };
  const h = createViewHistory(b.win, {
    available: (l) => l === 0 || s.rezultat,
    show: (l) => { if (l === 2) idi(1); idi(l); s.crtanja += 1; },
  });
  function idi(l: ViewLevel): void { s.prikaz = l; h.viewChanged(l); }
  b.miruj();
  return { s, h, idi: (l: ViewLevel) => { if (l === 1) s.rezultat = true; idi(l); b.miruj(); } };
}

describe('povijest radne povrsine', () => {
  it('natrag: plan -> rezultat -> priprema -> izlaz; naprijed obrnuto', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    r.h.viewChanged(null); // analiza traje: nema zapisa
    r.idi(1); r.idi(2);
    expect(b.zapisi).toHaveLength(4);
    b.natrag(); expect(r.s.prikaz).toBe(1);
    b.natrag(); expect(r.s.prikaz).toBe(0);
    b.naprijed(); expect(r.s.prikaz).toBe(1);
    b.naprijed(); expect(r.s.prikaz).toBe(2);
    expect(b.zapisi).toHaveLength(4);
    b.natrag(); b.natrag(); expect(b.izasao).toBe(false);
    b.natrag(); expect(b.izasao).toBe(true);
  });

  it('gumbi sucelja ne gomilaju zapise ni nakon vise krugova', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    for (let k = 0; k < 5; k += 1) { r.idi(1); r.idi(1); r.idi(2); r.idi(1); r.idi(2); r.idi(0); r.idi(0); }
    expect(b.zapisi.length).toBeLessThanOrEqual(4);
    expect(r.s.prikaz).toBe(0);
    b.natrag(); expect(b.izasao).toBe(true);
  });

  it('prikaz popravljenog izvjestaja (plan -> priprema -> rezultat u istom taktu) ostavlja jedan rezultat', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    r.idi(1); r.idi(2);
    r.h.viewChanged(0); r.s.prikaz = 1; r.h.viewChanged(1); b.miruj();
    expect(b.zapisi).toHaveLength(3);
    b.natrag(); expect(r.s.prikaz).toBe(0);
  });

  it('naprijed na rezultat kojeg vise nema ne mijenja ekran i ne ostavlja krivi zapis', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    r.idi(1); b.natrag();
    r.s.rezultat = false; // odabran je drugi dokument
    b.naprijed();
    expect(r.s.prikaz).toBe(0);
    r.idi(1);
    expect(b.zapisi).toHaveLength(3);
    b.natrag(); expect(r.s.prikaz).toBe(0);
  });

  it('osvjezavanje na planu krece od pripreme, a jedan "natrag" izlazi', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    r.idi(1); r.idi(2); r.h.dispose();
    const poslije = ruta(b); // isti zapisi, nova stranica
    expect(poslije.s.crtanja).toBe(0);
    b.naprijed(); expect(poslije.s.prikaz).toBe(0);
    b.natrag(); expect(b.izasao).toBe(true);
  });

  it('adresa sesije vrijedi i na ranijem zapisu, pa osvjezavanje nakon "natrag" cuva dokument', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    r.idi(1); r.h.replaceUrl('/rad/#session=novi'); r.idi(2);
    expect(b.url).toBe('/rad/#session=novi');
    b.natrag(); b.natrag();
    expect(b.url).toBe('/rad/#session=novi');
  });

  it('sidro na stranici ne mijenja prikaz i ne kvari povratak', () => {
    const b = lazniPreglednik(); const r = ruta(b);
    r.idi(1); b.sidro('main'); r.idi(2); r.idi(0);
    expect(r.s.prikaz).toBe(0);
    b.natrag(); expect(b.izasao).toBe(true);
  });
});
