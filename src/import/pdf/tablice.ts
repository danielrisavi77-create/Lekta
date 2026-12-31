/** Tablice iz crta: resetka (Word) i tri vodoravne crte (LaTeX booktabs). Okvir oko teksta nije tablica. */
import { izrezi, sredinaZnaka, uOkviru } from './retci';
import { RUB, type Celija, type Crta, type Okvir, type PdfTablica, type Redak, type SirovaStranica, type SpojCelija, type Znak } from './tipovi';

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

type URetke = (z: Znak[]) => Redak[];
export const tekstCelije = (c: Celija): string => c.map((r) => r.t).join(' ');

const vodoravna = (c: Okvir): boolean => c.x1 - c.x0 > c.y1 - c.y0;
/** Prekriva li niz odsjecaka vecinu duljine od `od` do `dok`. */
function pokriveno(d: [number, number][], od: number, dok: number): boolean {
  let zbroj = 0;
  let kraj = od;
  for (const [a, b] of d.sort((p, q) => p[0] - q[0])) { const p = Math.max(a, kraj); const k = Math.min(b, dok); if (k > p) { zbroj += k - p; kraj = k; } }
  return zbroj > 0.6 * (dok - od);
}

/** Crta na lijevom rubu polja (r, c), odnosno na gornjem; zadnji stupac i red drze desni i donji rub mreze. */
interface CrteMreze { lijeva: boolean[][]; gornja: boolean[][] }
function crteMreze(crte: readonly Okvir[], xs: readonly number[], ys: readonly number[]): CrteMreze {
  const okomite = crte.filter((c) => c.y1 - c.y0 > c.x1 - c.x0);
  const vodoravne = crte.filter(vodoravna);
  return {
    lijeva: ys.slice(1).map((d, r) => xs.map((x) => pokriveno(okomite.filter((o) => Math.abs((o.x0 + o.x1) / 2 - x) <= PRIJANJANJE + 1).map((o) => [o.y0, o.y1]), ys[r], d))),
    gornja: ys.map((y) => xs.slice(1).map((d, c) => pokriveno(vodoravne.filter((o) => Math.abs((o.y0 + o.y1) / 2 - y) <= PRIJANJANJE + 1).map((o) => [o.x0, o.x1]), xs[c], d))),
  };
}
const ruboviMreze = ({ lijeva, gornja }: CrteMreze): number[][] => lijeva.map((red, r) => red.slice(1).map((desna, c) =>
  (gornja[r][c] ? RUB.gore : 0) + (red[c] ? RUB.lijevo : 0) + (gornja[r + 1][c] ? RUB.dolje : 0) + (desna ? RUB.desno : 0)));

/**
 * Vodoravne crte tablice bez mreze. Crta pripada granici izmedju redova iznad i ispod sebe, i to samo stupcima koje
 * prekriva. Podcrtana rijec nije crta tablice: stoji tik ispod teksta i siroka je koliko i on.
 */
function ruboviRedova(redovi: readonly Celija[][], stupci: readonly number[], okvir: Okvir, crte: readonly Crta[]): number[][] {
  const y = redovi.map((r) => r.flat().map((q) => q.y));
  const rijeci = redovi.flat(2).flatMap((q) => q.r);
  const podcrtano = (c: Okvir): boolean => {
    const iznad = rijeci.filter((w) => c.y0 - w.y > -0.1 * w.s && c.y0 - w.y < 0.25 * w.s);
    return c.x1 - c.x0 < 0.95 * (okvir.x1 - okvir.x0) && iznad.some((w) => Math.abs(w.x0 - c.x0) < 2) && iznad.some((w) => Math.abs(w.x1 - c.x1) < 2);
  };
  const granice = [...redovi, null].map((): [number, number][] => []);
  for (const c of crte) {
    if (c.bijela || !vodoravna(c) || c.y0 < okvir.y0 - 1 || c.y1 > okvir.y1 + 1 || c.x1 < okvir.x0 || c.x0 > okvir.x1 || podcrtano(c)) continue;
    const g = y.filter((r) => Math.max(...r) < c.y0).length;
    // Crta usred reda ne dijeli nijedan red.
    if (g === y.length || Math.min(...y[g]) > c.y0) granice[g].push([c.x0, c.x1]);
  }
  const ima = granice.map((g) => stupci.slice(1).map((d, c) => pokriveno(g, stupci[c], d)));
  return redovi.map((_r, r) => stupci.slice(1).map((_d, c) => (ima[r][c] ? RUB.gore : 0) + (ima[r + 1][c] ? RUB.dolje : 0)));
}

/**
 * Spojene celije: polja medju kojima nema crte, a izvana su zatvorena crtama u pravokutnik. Tablica bez unutarnjih
 * okomitih ili vodoravnih crta nije spojena, pa granica koju nijedan drugi red (stupac) nema ne govori nista.
 */
function nadjiSpojeve({ lijeva, gornja }: CrteMreze): SpojCelija[] {
  const [nr, nc] = [lijeva.length, gornja[0].length];
  const out: SpojCelija[] = [];
  const zauzeto = lijeva.map(() => gornja[0].map(() => false));
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
    if (zauzeto[r][c]) continue;
    let sirina = 1;
    while (c + sirina < nc && !lijeva[r][c + sirina] && !zauzeto[r][c + sirina]) sirina++;
    let visina = 1;
    while (r + visina < nr && gornja[r + visina].slice(c, c + sirina).every((g) => !g)
      && lijeva[r + visina].slice(c + 1, c + sirina).every((g) => !g)) visina++;
    if (sirina * visina === 1) continue;
    const retci = [...Array(visina).keys()].map((i) => r + i);
    const stupci = [...Array(sirina).keys()].map((i) => c + i);
    const zatvoreno = retci.every((i) => (c === 0 || lijeva[i][c]) && (c + sirina === nc || lijeva[i][c + sirina]))
      && stupci.every((i) => gornja[r][i] && gornja[r + visina][i]);
    if (!zatvoreno || sirina * visina === nr * nc) continue;
    for (const i of retci) for (const k of stupci) zauzeto[i][k] = true;
    out.push({ r, c, sirina, visina });
  }
  return out;
}

function resetka(crte: Crta[], znakovi: readonly Znak[], uRetke: URetke, prije: readonly number[]): PdfTablica | null {
  const xs = vrijednosti(crte.filter((c) => c.y1 - c.y0 > c.x1 - c.x0).map((c) => (c.x0 + c.x1) / 2));
  const ys = vrijednosti(crte.filter((c) => c.x1 - c.x0 > c.y1 - c.y0).map((c) => (c.y0 + c.y1) / 2));
  // Tablica bez vanjskih okomitih crta: rub joj je kraj vodoravnih.
  const o = obuhvat(crte);
  if (xs.length && xs[0] - o.x0 > 15) xs.unshift(o.x0);
  if (xs.length && o.x1 - xs[xs.length - 1] > 15) xs.push(o.x1);
  // Ostatak tablice s prethodne stranice smije imati i samo jedan red.
  const nastavak = prije.length === xs.length && prije.every((x, i) => Math.abs(x - xs[i]) < 5);
  if (xs.length < 3 || ys.length < (nastavak ? 2 : 3) || (xs.length - 1) * (ys.length - 1) > 600) return null;
  const sve = crteMreze(crte, xs, ys);
  const spojevi = nadjiSpojeve(sve);
  const vidljive = crte.filter((c) => !c.bijela);
  const rubovi = ruboviMreze(vidljive.length < crte.length ? crteMreze(vidljive, xs, ys) : sve);
  const celije: Znak[][][] = ys.slice(1).map(() => xs.slice(1).map(() => []));
  for (const z of znakovi) {
    const [x, y] = sredinaZnaka(z);
    if (!uOkviru(o, x, y)) continue;
    const c = xs.findIndex((g, i) => i > 0 && x < g) - 1;
    const r = ys.findIndex((g, i) => i > 0 && y < g) - 1;
    if (c < 0 || r < 0) continue;
    const s = spojevi.find((q) => r >= q.r && r < q.r + q.visina && c >= q.c && c < q.c + q.sirina);
    celije[s?.r ?? r][s?.c ?? c].push(z);
  }
  const svi = celije.map((r) => r.map(uRetke));
  const ostaje = svi.map((r) => r.some((c) => c.length));
  const redovi = svi.filter((_r, i) => ostaje[i]);
  const prijeReda = (r: number): number => ostaje.slice(0, r).filter(Boolean).length;
  const sazeti = spojevi.map((q) => ({ ...q, r: prijeReda(q.r), visina: prijeReda(q.r + q.visina) - prijeReda(q.r) })).filter((q) => q.sirina * q.visina > 1);
  const puno = redovi.flat().filter((c) => c.length).length + sazeti.reduce((a, q) => a + q.sirina * q.visina - 1, 0);
  const stupaca = xs.slice(1).filter((_x, c) => redovi.some((r) => r[c].length)).length;
  if (redovi.length < (nastavak ? 1 : 2) || (stupaca < 2 && !nastavak) || puno < (nastavak ? 0.2 : 0.4) * redovi.length * (xs.length - 1)) return null;
  return { okvir: o, stupci: xs, ...razdvojiBrojcane(redovi, sazeti, rubovi.filter((_r, i) => ostaje[i])) };
}

const NOVA_CJELINA = /^(?:Tablica|Tabela|Slika|Grafikon|Graf|Shema|Table|Figure|Izvor|Source|Napomena)\b/;

/** Redak u celije po stupcima. */
const uCelije = (r: Redak, stupci: readonly number[]): Celija[] => stupci.slice(1).map((d, c) => {
  const w = r.r.filter((q) => (q.x0 + q.x1) / 2 >= stupci[c] && (q.x0 + q.x1) / 2 < d);
  return w.length ? [izrezi(r, w)] : [];
});

/** Stupac je pojas koji ni jedan redak ne prelazi prazninom sirom od obicnog razmaka. */
function nadjiStupce(redovi: readonly Redak[], o: Okvir): number[] {
  const pojas = new Uint8Array(Math.ceil(o.x1 - o.x0) + 2);
  for (const r of redovi) for (const w of r.r) for (let x = Math.floor(w.x0 - o.x0); x <= w.x1 - o.x0; x++) if (x >= 0) pojas[x] = 1;
  const stupci = [o.x0];
  for (let x = 0, prazno = 0; x < pojas.length; x++) {
    if (!pojas[x]) prazno++;
    else { if (prazno >= 6 && x > prazno) stupci.push(o.x0 + x - prazno / 2); prazno = 0; }
  }
  return [...stupci, o.x1];
}

const punih = (r: readonly Celija[]): number => r.filter((c) => c.length).length;
const spoji = (a: Celija[], b: readonly Celija[]): void => { a.forEach((c, i) => c.push(...b[i])); };

/**
 * Retci u redove tablice bez crta medju redovima. Redak s bar pola stupaca pocinje red; ostali su prelomljen tekst
 * celije samo kad su primaknuti gusce nego sto stoje redovi, inace su zaseban red (medjunaslov).
 */
function uRedove(retci: readonly Redak[], stupci: readonly number[], krajZaglavlja: number): Celija[][] {
  const r = retci.map((q) => ({ q, c: uCelije(q, stupci), sidro: q.y > krajZaglavlja && punih(uCelije(q, stupci)) * 2 >= stupci.length - 1 }));
  const sidra = r.filter((x) => x.sidro);
  const razmaci = sidra.slice(1).map((x, i) => x.q.y - sidra[i].q.y).sort((a, b) => a - b);
  const obican = razmaci[razmaci.length >> 1] ?? 0;
  const out: Celija[][] = [];
  let ispred: Celija[] | null = null;
  r.forEach((x, i) => {
    const pret = r[i - 1];
    const gore = pret ? x.q.y - pret.q.y : Infinity;
    const dolje = r[i + 1] ? r[i + 1].q.y - x.q.y : Infinity;
    const gusto = (d: number): boolean => d <= 1.25 * x.q.s && d < 0.8 * obican;
    const zaglavlje = x.q.y < krajZaglavlja;
    if (pret && zaglavlje && (gore < 0.75 * x.q.s || gusto(gore))) spoji(out[out.length - 1], x.c);
    else if (!x.sidro && !zaglavlje && pret && pret.q.y > krajZaglavlja && gusto(gore)) spoji(ispred ?? out[out.length - 1], x.c);
    else if (!x.sidro && !zaglavlje && gusto(dolje)) { if (ispred) spoji(ispred, x.c); else ispred = x.c.map((c) => [...c]); }
    else { if (ispred) { spoji(ispred, x.c); out.push(ispred); } else out.push(x.c.map((c) => [...c])); ispred = null; }
  });
  if (ispred) out.push(ispred);
  return out;
}

const popunjena = (t: readonly Celija[][], stupci: readonly number[]): boolean => stupci.length > 2 && t.reduce((a, r) => a + punih(r), 0) >= 0.5 * t.length * (stupci.length - 1);

/** Jednako siroke vodoravne crte i tekst medju njima poslozen u stupce. */
function crtaste(crte: Okvir[], retci: readonly Redak[], sveCrte: readonly Crta[]): PdfTablica[] {
  const out: PdfTablica[] = [];
  const v = crte.filter((c) => c.x1 - c.x0 > 80).sort((a, b) => a.y0 - b.y0);
  for (let i = 0; i < v.length;) {
    // Natpis izmedju dviju crta znaci da ispod njega pocinje druga tablica.
    const nova = (a: Okvir, b: Okvir): boolean => retci.some((r) => r.y > a.y1 && r.y < b.y0 && NOVA_CJELINA.test(r.t.trim()) && r.r.every((w, k) => k === 0 || w.x0 - r.r[k - 1].x1 < 1.5 * r.s));
    let j = i;
    while (j + 1 < v.length && Math.abs(v[j + 1].x0 - v[i].x0) < PRIJANJANJE && Math.abs(v[j + 1].x1 - v[i].x1) < PRIJANJANJE && !nova(v[j], v[j + 1])) j++;
    const o = obuhvat(v.slice(i, j + 1));
    const redovi = retci.filter((r) => r.y > o.y0 && r.y < o.y1 && r.x0 > o.x0 - 3 && r.x1 < o.x1 + 3);
    if (j - i >= 2 && redovi.length >= 2) {
      const stupci = nadjiStupce(redovi, o);
      let t = uRedove(redovi, stupci, v[i + 1].y0);
      // Kad crta dijeli svaki red, red je pojas izmedju dviju crta, koliko god redaka imao tekst u celiji.
      const pojasevi = v.slice(i + 1, j + 1).map((d, k) => redovi.filter((r) => r.y > v[i + k].y0 && r.y < d.y0));
      const punihRedaka = (p: readonly Redak[]): number => p.filter((r) => punih(uCelije(r, stupci)) * 2 >= stupci.length - 1).length;
      if (j - i >= 3 && pojasevi.every((p) => p.length > 0) && (!popunjena(t, stupci) || pojasevi.slice(1).every((p) => punihRedaka(p) === 1))) {
        t = pojasevi.map((r) => stupci.slice(1).map((_d, c) => r.flatMap((q) => uCelije(q, stupci)[c])));
      }
      if (popunjena(t, stupci)) out.push({ okvir: o, stupci, redovi: t, spojevi: [], rubovi: ruboviRedova(t, stupci, o, sveCrte) });
    } else if (j - i < 2) {
      const t = podcrtana(v.slice(i, j + 1), retci, v[j + 1]?.y0 ?? Infinity, sveCrte);
      if (t) out.push(t);
    }
    i = j + 1;
  }
  return out;
}

/** Tablica kojoj je na ovoj stranici nacrtano samo zaglavlje: bar cetiri stupca koja postuju i svi redovi ispod. */
function podcrtana(v: readonly Okvir[], retci: readonly Redak[], dno: number, sveCrte: readonly Crta[]): PdfTablica | null {
  const crta = v[v.length - 1];
  const unutar = (r: Redak): boolean => r.x0 > crta.x0 - 3 && r.x1 < crta.x1 + 3;
  const iznad = retci.filter((r) => r.y < crta.y0 && (v.length > 1 ? r.y > v[0].y0 : r.y > crta.y0 - 1.3 * r.s));
  if (!iznad.length || !iznad.every(unutar)) return null;
  const o = { ...crta, y0: Math.min(v[0].y0, iznad[0].y - iznad[0].s) };
  const redovi = [...iznad];
  let stupaca = 0;
  for (const r of retci.filter((q) => q.y > crta.y1 && q.y < dno)) {
    const pret = redovi[redovi.length - 1];
    if (!unutar(r) || r.y - Math.max(pret.y, crta.y1) > 3 * r.s || NOVA_CJELINA.test(r.t.trim())) break;
    const n = nadjiStupce([...redovi, r], o).length - 1;
    if (n < Math.max(4, stupaca)) break;
    redovi.push(r);
    if (redovi.length === iznad.length + 3) stupaca = n;
  }
  // Broj stranice odmah ispod zadnjeg reda.
  if (redovi.length > iznad.length + 3 && /^\d+$/.test(redovi[redovi.length - 1].t.trim())) redovi.pop();
  const stupci = nadjiStupce(redovi, o);
  const t = uRedove(redovi, stupci, crta.y0);
  if (stupci.length < 5 || t.length < 4 || !popunjena(t, stupci) || punih(t[0]) * 2 < stupci.length - 1) return null;
  const okvir = { ...o, y1: redovi[redovi.length - 1].y + 2 };
  return { okvir, stupci, redovi: t, spojevi: [], rubovi: ruboviRedova(t, stupci, okvir, sveCrte) };
}

const BROJCANO = /^[-\u2013\u2212+]?[<>=]?[\d.,]+\s*%?\**$/;
/**
 * Ispis statistickog programa cesto nema crta medju redovima. Kad bar dva stupca u istom polju imaju po jedan broj
 * na istim osnovicama, svaka je osnovica zaseban red. Natpis reda koji se ne poklapa s osnovicama ostaje cijel.
 */
function razdvojiBrojcane(redovi: Celija[][], spojevi: readonly SpojCelija[], rubovi: readonly number[][]): Pick<PdfTablica, 'redovi' | 'spojevi' | 'rubovi'> {
  const out: Celija[][] = [];
  const novi: SpojCelija[] = [];
  const noviRubovi: number[][] = [];
  const mjesto: number[] = [];
  redovi.forEach((red, r) => {
    mjesto.push(out.length);
    const brojcane = red.filter((c) => c.length > 1 && c.every((q) => BROJCANO.test(q.t.trim())));
    const y = brojcane.reduce<Celija>((a, c) => (c.length > a.length ? c : a), []).map((q) => q.y);
    const naOsnovici = (q: Redak): number => y.findIndex((h) => Math.abs(h - q.y) < 1);
    if (brojcane.length < 2 || !brojcane.every((c) => c.every((q) => naOsnovici(q) >= 0)) || spojevi.some((q) => r >= q.r && r < q.r + q.visina)) { out.push(red); noviRubovi.push(rubovi[r]); return; }
    const n = y.length;
    const dijelovi = y.map(() => red.map((): Celija => []));
    red.forEach((c, k) => {
      const naSvojem = c.every((q) => naOsnovici(q) >= 0);
      if (!naSvojem) { dijelovi[0][k] = c; novi.push({ r: out.length, c: k, sirina: 1, visina: n }); return; }
      for (const q of c) dijelovi[naOsnovici(q)][k].push(q);
    });
    out.push(...dijelovi);
    // Izmedju dijelova istog reda PDF nema crte.
    noviRubovi.push(...y.map((_y, i) => rubovi[r].map((b) => b & ~((i ? RUB.gore : 0) | (i < n - 1 ? RUB.dolje : 0)))));
  });
  mjesto.push(out.length);
  return { redovi: out, spojevi: [...spojevi.map((q) => ({ ...q, r: mjesto[q.r], visina: mjesto[q.r + q.visina] - mjesto[q.r] })), ...novi], rubovi: noviRubovi };
}

/**
 * Tablica s crtama prekinutim kod svakog medjunaslova ("Je li palijativna skrb potrebna...?") raspadne se na
 * komade. Komadi istog lijevog ruba spajaju se kad je medju njima najvise par kratkih redaka bez natpisa i
 * odlomka teksta; ti redci postaju redci tablice.
 */
function spojiKomade(tablice: PdfTablica[], crte: readonly Okvir[], retci: () => readonly Redak[]): PdfTablica[] {
  const out: PdfTablica[] = [];
  let sviRetci: readonly Redak[] | null = null;
  for (const t of tablice) {
    const pret = out[out.length - 1];
    const razmak = pret ? t.okvir.y0 - pret.okvir.y1 : Infinity;
    if (!pret || razmak < -2 || razmak > 60 || Math.abs(t.okvir.x0 - pret.okvir.x0) > 4) { out.push(t); continue; }
    sviRetci ??= retci();
    const lijevo = pret.okvir.x0 - 4;
    const desno = Math.max(pret.okvir.x1, t.okvir.x1, ...crte.filter((c) => c.x1 - c.x0 > c.y1 - c.y0 && Math.abs(c.x0 - pret.okvir.x0) < 4 && c.y0 > pret.okvir.y0 - 4 && c.y1 < t.okvir.y1 + 4).map((c) => c.x1));
    const izmedju = sviRetci.filter((r) => r.y > pret.okvir.y1 && r.y - 0.5 * r.s < t.okvir.y0);
    // Bez ijednog retka izmedju to su dvije tablice, osim kad se dodiruju.
    if (izmedju.length ? izmedju.length > 5 || izmedju.some((r) => NOVA_CJELINA.test(r.t.trim()) || r.x0 < lijevo || r.x1 > desno + 4) : razmak > 4) { out.push(t); continue; }
    // Redak pune sirine iza kojeg slijedi jos teksta je odlomak, ne medjunaslov.
    if (izmedju.length > 1 && izmedju.some((r) => r.x1 > desno - 4 && !r.bold)) { out.push(t); continue; }
    const stupci = t.stupci.length > pret.stupci.length ? t.stupci : pret.stupci;
    const n = stupci.length - 1;
    const popuni = (r: Celija[]): Celija[] => [...r, ...Array.from({ length: Math.max(0, n - r.length) }, (): Celija => [])];
    const pomak = pret.redovi.length + izmedju.length;
    const popuniRubove = (r: number[]): number[] => [...r, ...Array.from({ length: Math.max(0, n - r.length) }, () => 0)];
    out[out.length - 1] = {
      okvir: { x0: Math.min(pret.okvir.x0, t.okvir.x0), y0: pret.okvir.y0, x1: desno, y1: t.okvir.y1 },
      stupci,
      redovi: [...pret.redovi, ...izmedju.map((r) => [[r]]), ...t.redovi].map(popuni),
      spojevi: [...pret.spojevi, ...t.spojevi.map((q) => ({ ...q, r: q.r + pomak }))],
      rubovi: [...pret.rubovi, ...izmedju.map(() => [0]), ...t.rubovi].map(popuniRubove),
    };
  }
  return out;
}

/** `prije` su stupci zadnje tablice s prethodne stranice. */
export function nadjiTablice(s: SirovaStranica, uRetke: URetke, retci: () => readonly Redak[], prije: readonly number[] = []): PdfTablica[] {
  const crte = s.crte.filter((c) => Math.max(c.x1 - c.x0, c.y1 - c.y0) > 5);
  // Crtez s tisucama crta nije tablica, a usporedba bi bila skupa.
  if (!crte.length || crte.length > 6000) return [];
  const g = skupine(crte);
  const out: PdfTablica[] = [];
  for (const c of g) if (c.length >= 4) { const t = resetka(c, s.znakovi, uRetke, prije); if (t) out.push(t); }
  const slobodne = g.filter((c) => c.length === 1 && c[0].x1 - c[0].x0 > c[0].y1 - c[0].y0).flat()
    .filter((c) => !out.some((t) => uOkviru(t.okvir, (c.x0 + c.x1) / 2, c.y0, 3)));
  if (slobodne.length) out.push(...crtaste(slobodne, retci(), crte));
  return spojiKomade(out.sort((a, b) => a.okvir.y0 - b.okvir.y0), crte, retci);
}
