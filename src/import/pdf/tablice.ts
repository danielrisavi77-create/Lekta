/** Tablice iz crta: resetka (Word) i tri vodoravne crte (LaTeX booktabs). Okvir oko teksta nije tablica. */
import { sredinaZnaka, tekstRijeci, uOkviru } from './retci';
import type { Okvir, PdfTablica, Redak, SirovaStranica, Znak } from './tipovi';

const PRIJANJANJE = 3;

function vrijednosti(xs: number[]): number[] {
  const out: number[] = [];
  for (const x of xs.sort((a, b) => a - b)) if (!out.length || x - out[out.length - 1] > PRIJANJANJE) out.push(x);
  return out;
}

/** Povezane skupine crta koje se dodiruju. */
function skupine(crte: Okvir[]): Okvir[][] {
  const roditelj = crte.map((_c, i) => i);
  const korijen = (i: number): number => { while (roditelj[i] !== i) { roditelj[i] = roditelj[roditelj[i]]; i = roditelj[i]; } return i; };
  const poX = crte.map((_c, i) => i).sort((a, b) => crte[a].x0 - crte[b].x0);
  for (let a = 0; a < poX.length; a++) {
    const p = crte[poX[a]];
    for (let b = a + 1; b < poX.length; b++) {
      const q = crte[poX[b]];
      if (q.x0 > p.x1 + PRIJANJANJE) break;
      if (q.y0 <= p.y1 + PRIJANJANJE && q.y1 >= p.y0 - PRIJANJANJE) roditelj[korijen(poX[a])] = korijen(poX[b]);
    }
  }
  const m = new Map<number, Okvir[]>();
  crte.forEach((c, i) => { const k = korijen(i); m.set(k, [...(m.get(k) ?? []), c]); });
  return [...m.values()];
}

const obuhvat = (o: readonly Okvir[]): Okvir => ({
  x0: Math.min(...o.map((c) => c.x0)), y0: Math.min(...o.map((c) => c.y0)),
  x1: Math.max(...o.map((c) => c.x1)), y1: Math.max(...o.map((c) => c.y1)),
});

type UTekst = (z: Znak[]) => string;

function resetka(crte: Okvir[], znakovi: readonly Znak[], uTekst: UTekst): PdfTablica | null {
  const xs = vrijednosti(crte.filter((c) => c.y1 - c.y0 > c.x1 - c.x0).map((c) => (c.x0 + c.x1) / 2));
  const ys = vrijednosti(crte.filter((c) => c.x1 - c.x0 > c.y1 - c.y0).map((c) => (c.y0 + c.y1) / 2));
  // Tablica bez vanjskih okomitih crta: rub joj je kraj vodoravnih.
  const o = obuhvat(crte);
  if (xs.length && xs[0] - o.x0 > 15) xs.unshift(o.x0);
  if (xs.length && o.x1 - xs[xs.length - 1] > 15) xs.push(o.x1);
  if (xs.length < 3 || ys.length < 3 || (xs.length - 1) * (ys.length - 1) > 600) return null;
  const celije: Znak[][][] = ys.slice(1).map(() => xs.slice(1).map(() => []));
  for (const z of znakovi) {
    const [x, y] = sredinaZnaka(z);
    if (!uOkviru(o, x, y)) continue;
    const c = xs.findIndex((g, i) => i > 0 && x < g) - 1;
    const r = ys.findIndex((g, i) => i > 0 && y < g) - 1;
    if (c >= 0 && r >= 0) celije[r][c].push(z);
  }
  const redovi = celije.map((r) => r.map(uTekst)).filter((r) => r.some(Boolean));
  const puno = redovi.flat().filter(Boolean).length;
  const stupaca = xs.slice(1).filter((_x, c) => redovi.some((r) => r[c])).length;
  if (redovi.length < 2 || stupaca < 2 || puno < 0.4 * redovi.length * (xs.length - 1)) return null;
  return { okvir: o, stupci: xs, redovi };
}

/** Najmanje tri jednako siroke vodoravne crte i tekst medju njima poslozen u stupce. */
function crtaste(crte: Okvir[], retci: readonly Redak[]): PdfTablica[] {
  const out: PdfTablica[] = [];
  const v = crte.filter((c) => c.x1 - c.x0 > 80).sort((a, b) => a.y0 - b.y0);
  for (let i = 0; i < v.length;) {
    let j = i;
    while (j + 1 < v.length && Math.abs(v[j + 1].x0 - v[i].x0) < PRIJANJANJE && Math.abs(v[j + 1].x1 - v[i].x1) < PRIJANJANJE) j++;
    const o = obuhvat(v.slice(i, j + 1));
    const redovi = retci.filter((r) => r.y > o.y0 && r.y < o.y1 && r.x0 > o.x0 - 3 && r.x1 < o.x1 + 3);
    if (j - i >= 2 && redovi.length >= 2) {
      // Stupac je pojas koji ni jedan redak ne prelazi prazninom sirom od obicnog razmaka.
      const pojas = new Uint8Array(Math.ceil(o.x1 - o.x0) + 2);
      for (const r of redovi) for (const w of r.r) for (let x = Math.floor(w.x0 - o.x0); x <= w.x1 - o.x0; x++) if (x >= 0) pojas[x] = 1;
      const stupci = [o.x0];
      for (let x = 0, prazno = 0; x < pojas.length; x++) {
        if (!pojas[x]) prazno++;
        else { if (prazno >= 6 && x > prazno) stupci.push(o.x0 + x - prazno / 2); prazno = 0; }
      }
      stupci.push(o.x1);
      const t = redovi.map((r) => stupci.slice(1).map((d, c) => tekstRijeci(r.r.filter((w) => (w.x0 + w.x1) / 2 >= stupci[c] && (w.x0 + w.x1) / 2 < d))));
      if (stupci.length > 2 && t.flat().filter(Boolean).length >= 0.5 * t.length * (stupci.length - 1)) out.push({ okvir: o, stupci, redovi: t });
    }
    i = j + 1;
  }
  return out;
}

export function nadjiTablice(s: SirovaStranica, uTekst: UTekst, retci: () => readonly Redak[]): PdfTablica[] {
  const crte = s.crte.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) > 5);
  // Crtez s tisucama crta nije tablica, a usporedba bi bila skupa.
  if (crte.length < 3 || crte.length > 6000) return [];
  const g = skupine(crte);
  const out: PdfTablica[] = [];
  for (const c of g) if (c.length >= 4) { const t = resetka(c, s.znakovi, uTekst); if (t) out.push(t); }
  const slobodne = g.filter((c) => c.length === 1 && c[0].x1 - c[0].x0 > c[0].y1 - c[0].y0).flat()
    .filter((c) => !out.some((t) => uOkviru(t.okvir, (c.x0 + c.x1) / 2, c.y0, 3)));
  if (slobodne.length >= 3) out.push(...crtaste(slobodne, retci()));
  return out.sort((a, b) => a.okvir.y0 - b.okvir.y0);
}
