/** Znakovi u rijeci i retke: razmaci, rastavljeni dijakritici, indeksi. */
import { jeNaglasak, slozi, type Font } from './fontovi';
import type { Okvir, Redak, Rijec, SirovaStranica, Znak } from './tipovi';

/** Rastavljeni dijakritik (stari LaTeX pise naglasak i slovo zasebno) i đ kao d s crtom. */
export function sloziDijakritike(z: readonly Znak[], crte: readonly Okvir[]): Znak[] {
  const out: Znak[] = [];
  const nad = (a: Znak, b: Znak | undefined): boolean => {
    if (!b || !b.c.trim() || Math.abs(a.y - b.y) > 0.6 * b.s) return false;
    const sredina = (a.x0 + a.x1) / 2;
    return sredina > b.x0 - 0.12 * b.s && sredina < b.x1 + 0.12 * b.s;
  };
  for (let i = 0; i < z.length; i++) {
    const a = z[i];
    if (jeNaglasak(a.c)) {
      const iza = z[i + 1];
      const ispred = out[out.length - 1];
      const s1 = nad(a, iza) ? slozi(iza.c, a.c) : null;
      if (s1) { out.push({ ...iza, c: s1 }); i++; continue; }
      const s2 = nad(a, ispred) ? slozi(ispred.c, a.c) : null;
      if (s2) { out[out.length - 1] = { ...ispred, c: s2 }; continue; }
    }
    out.push(a);
  }
  const kratke = crte.filter((c) => c.x1 - c.x0 < 9 && c.x1 - c.x0 > 2 && c.y1 - c.y0 < 1.5);
  if (!kratke.length) return out;
  return out.map((a) => {
    const [dolje, gore] = a.c === 'd' ? [0.45, 0.72] : a.c === 'D' ? [0.22, 0.5] : [0, 0];
    if (!gore) return a;
    const crta = kratke.some((c) => {
      const visina = (a.y - (c.y0 + c.y1) / 2) / a.s;
      const x = (c.x0 + c.x1) / 2;
      return visina > dolje && visina < gore && x > a.x0 - 0.1 * a.s && x < a.x1 + 0.15 * a.s;
    });
    return crta ? { ...a, c: a.c === 'd' ? 'đ' : 'Đ' } : a;
  });
}

const moda = <K>(m: Map<K, number>): K | undefined => {
  let naj: K | undefined;
  let n = -1;
  for (const [k, v] of m) if (v > n) { naj = k; n = v; }
  return naj;
};
export function najcesce<T, K>(xs: Iterable<T>, kljuc: (x: T) => K, tezina: (x: T) => number = () => 1): K | undefined {
  const m = new Map<K, number>();
  for (const x of xs) m.set(kljuc(x), (m.get(kljuc(x)) ?? 0) + tezina(x));
  return moda(m);
}

/** Znakovi jednog retka u rijeci. Razmak je praznina, ne znak: Word pise razmake i gdje ih nema. */
function uRijeci(znakovi: Znak[], osnovica: number, vel: number): Rijec[] {
  const z = [...znakovi].sort((a, b) => a.x0 - b.x0 || a.x1 - b.x1);
  const out: Rijec[] = [];
  let razmak = false;
  let pret: Znak | null = null;
  for (const a of z) {
    if (!a.c.trim()) { razmak = true; continue; }
    // Isti znak nacrtan dvaput s malim pomakom (umjetno podebljanje).
    if (pret && pret.c === a.c && Math.abs(a.x0 - pret.x0) < 0.1 * a.s && a.c.trim()) { razmak = false; continue; }
    const w = out[out.length - 1];
    const praznina = pret ? a.x0 - pret.x1 : 99;
    const indeks = a.s < vel * 0.85 && osnovica - a.y > 0.12 * vel;
    const novaRijec = !w || praznina > (razmak ? 0.08 : 0.17) * Math.max(a.s, vel * 0.7);
    if (novaRijec || w.indeks !== indeks || w.f !== a.f || w.rub !== a.rub || Math.abs(w.s - a.s) > 0.05 * a.s) {
      out.push({ t: a.c, x0: a.x0, x1: a.x1, y: a.y, s: a.s, f: a.f, rub: a.rub, spojena: !!w && !novaRijec, indeks, prvi: a.x1 - a.x0 });
    } else { w.t += a.c; w.x1 = Math.max(w.x1, a.x1); }
    razmak = false;
    pret = a;
  }
  return out;
}

export const tekstRijeci = (r: readonly Rijec[]): string => r.map((w, i) => (i && !w.spojena ? ' ' : '') + w.t).join('');

export function uRetke(znakovi: readonly Znak[], fontovi: readonly Font[], zaokruzi: (s: number) => number): Redak[] {
  // Pramen je skup znakova iste osnovice; indeksi i formule pripadaju najduzem pramenu pokraj sebe.
  const poY = [...znakovi].filter((z) => z.c.trim()).sort((a, b) => a.y - b.y);
  const prameni: Znak[][] = [];
  for (const z of poY) {
    const p = prameni[prameni.length - 1];
    if (p && z.y - p[p.length - 1].y < 0.09 * z.s) p.push(z);
    else prameni.push([z]);
  }
  interface Red { z: Znak[]; y: number; s: number }
  const redovi: Red[] = [];
  const tezina = (p: Znak[]): number => p.reduce((a, z) => a + z.s, 0);
  for (const p of prameni.sort((a, b) => tezina(b) - tezina(a))) {
    const s = najcesce(p, (z) => Math.round(z.s * 10) / 10) ?? p[0].s;
    const y = p[0].y;
    const dom = redovi.filter((r) => Math.abs(r.y - y) < 0.55 * r.s && s <= r.s * 1.3)
      .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))
      .find((r) => {
        const sudar = p.filter((z) => r.z.some((q) => Math.abs(q.y - z.y) < 0.45 * Math.min(q.s, z.s) + 0.3 * Math.max(0, q.s - z.s * 1.2) && Math.min(q.x1, z.x1) - Math.max(q.x0, z.x0) > 0.4 * (z.x1 - z.x0 || 1))).length;
        return sudar <= p.length * 0.3;
      });
    if (dom) dom.z.push(...p);
    else redovi.push({ z: [...p], y, s });
  }
  // Znak razmaka pripada retku iste osnovice i nosi samo podatak da razmak postoji.
  for (const z of znakovi) {
    if (z.c.trim()) continue;
    redovi.find((r) => Math.abs(r.y - z.y) < 0.09 * r.s)?.z.push(z);
  }
  return redovi.sort((a, b) => a.y - b.y).map(({ z, y, s }) => sloziRedak(uRijeci(z, y, s), y, s, fontovi, zaokruzi, z));
}

function sloziRedak(r: Rijec[], y: number, s: number, fontovi: readonly Font[], zaokruzi: (s: number) => number, z: readonly Znak[]): Redak {
  const tekst = r.filter((w) => !fontovi[w.f]?.matematika);
  const osnova = tekst.length ? tekst : r;
  const f = najcesce(osnova, (w) => w.f, (w) => w.t.length) ?? 0;
  const slova = osnova.filter((w) => /[\p{L}\d]/u.test(w.t));
  const ukupno = slova.reduce((a, w) => a + w.t.length, 0);
  const bold = slova.reduce((a, w) => a + (fontovi[w.f]?.bold || w.rub ? w.t.length : 0), 0);
  return {
    r, t: tekstRijeci(r), x0: r[0].x0, x1: r[r.length - 1].x1, y,
    s: zaokruzi(najcesce(osnova, (w) => w.s, (w) => w.t.length) ?? s), f, bold: ukupno > 0 && bold >= 0.8 * ukupno,
    art: z.every((q) => q.art), h: Math.max(...z.map((q) => q.h)),
  };
}

/** Dio retka: samo zadane rijeci. */
export const izrezi = (r: Redak, rijeci: Rijec[]): Redak => ({ ...r, r: rijeci, t: tekstRijeci(rijeci), x0: rijeci[0].x0, x1: rijeci[rijeci.length - 1].x1 });

export const uOkviru = (o: Okvir, x: number, y: number, rub = 1): boolean =>
  x >= o.x0 - rub && x <= o.x1 + rub && y >= o.y0 - rub && y <= o.y1 + rub;

/** Sredina znaka, za pripadnost tablici ili slici. */
export const sredinaZnaka = (z: Znak): [number, number] => [(z.x0 + z.x1) / 2, z.y - 0.3 * z.s];

export function bezOkvira(s: SirovaStranica, okviri: readonly Okvir[]): Znak[] {
  if (!okviri.length) return s.znakovi;
  return s.znakovi.filter((z) => { const [x, y] = sredinaZnaka(z); return !okviri.some((o) => uOkviru(o, x, y)); });
}
