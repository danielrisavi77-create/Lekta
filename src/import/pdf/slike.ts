/**
 * Bajtovi slika iz PDF-a. JPEG se prepisuje bajt za bajt kad ga Word smije prikazati bez prerade; sve ostalo ide
 * iz dekodiranih tocaka u PNG, bez gubitka. Slika koja se ne moze dekodirati ili ne stane u granicu nema medija.
 */
import { crc32 } from '../../repair/zip-codec';
import type { Okvir, PdfMedij, SlikaStranice } from './tipovi';

/** Slika kako je daje pdf.js: `kind` 1 je jedan bit po tocki, 2 je RGB, 3 je RGBA. */
export interface SirovaSlika { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray | null; ref?: string }
/** Slika na stranici prije spajanja traka. `m` je matrica jedinicnog kvadrata u koordinate stranice (y prema dolje). */
export interface NaStranici { okvir: Okvir; vidljivo: Okvir; m: readonly number[]; slika: SirovaSlika | null; maska: string | null }

/** Preuzeti .docx mora stati u granicu uploada od 20 MB, pa slike smiju zauzeti najvise ovoliko. */
export const NAJVISE_MEDIJA = 16 * 1024 * 1024;
const NAJVISE_TOCAKA = 50_000_000;

interface Tocke { w: number; h: number; kanala: 1 | 3 | 4; d: Uint8Array }

/** Dekodirane tocke u najmanjem broju kanala koji ih vjerno nosi. */
function uTocke(s: SirovaSlika, maska: string | null): Tocke | null {
  const { width: w, height: h, data } = s;
  if (!data || !(w > 0) || !(h > 0) || w * h > NAJVISE_TOCAKA) return null;
  if (s.kind === 1 || maska !== null) {
    const red = (w + 7) >> 3;
    if (data.length < red * h) return null;
    const boja = maska === null ? null : [1, 3, 5].map((i) => parseInt(maska.slice(i, i + 2), 16) || 0);
    const d = new Uint8Array(w * h * (boja ? 4 : 1));
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const bit = (data[y * red + (x >> 3)] >> (7 - (x & 7))) & 1;
      // Maska boji tocke s nulom, ostalo je prozirno.
      if (boja) { if (!bit) { d.set(boja, i * 4); d[i * 4 + 3] = 255; } } else d[i] = bit ? 255 : 0;
    }
    return { w, h, kanala: boja ? 4 : 1, d };
  }
  const k = s.kind === 3 ? 4 : 3;
  if (data.length < w * h * k) return null;
  let siva = true;
  let prozirna = false;
  for (let i = 0; i < w * h * k; i += k) {
    if (siva && (data[i] !== data[i + 1] || data[i] !== data[i + 2])) siva = false;
    if (k === 4 && data[i + 3] !== 255) prozirna = true;
  }
  const kanala = prozirna ? 4 : siva ? 1 : 3;
  if (kanala === k) return { w, h, kanala, d: new Uint8Array(data.buffer, data.byteOffset, w * h * k) };
  const d = new Uint8Array(w * h * kanala);
  for (let i = 0, j = 0; j < d.length; i += k) for (let c = 0; c < kanala; c++) d[j++] = data[i + c];
  return { w, h, kanala, d };
}

/** Zrcaljenje i zakret za 90 stupnjeva iz matrice; null kad je slika ukosena. */
function smjer(m: readonly number[]): { zamjena: boolean; x: boolean; y: boolean } | null {
  const [a, b, c, d] = m;
  const vel = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  if (Math.abs(b) < 0.02 * vel && Math.abs(c) < 0.02 * vel) return { zamjena: false, x: a < 0, y: d > 0 };
  if (Math.abs(a) < 0.02 * vel && Math.abs(d) < 0.02 * vel) return { zamjena: true, x: c > 0, y: b < 0 };
  return null;
}

function okreni(t: Tocke, s: { zamjena: boolean; x: boolean; y: boolean }): Tocke {
  if (!s.zamjena && !s.x && !s.y) return t;
  const [w, h] = s.zamjena ? [t.h, t.w] : [t.w, t.h];
  const d = new Uint8Array(t.d.length);
  const k = t.kanala;
  for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = s.x ? w - 1 - x : x;
    const py = s.y ? h - 1 - y : y;
    const i = (s.zamjena ? px * t.w + py : py * t.w + px) * k;
    for (let c = 0; c < k; c++) d[j++] = t.d[i + c];
  }
  return { w, h, kanala: k, d };
}

async function zlib(d: Uint8Array): Promise<Uint8Array> {
  const tok = new Blob([d as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(tok).arrayBuffer());
}

/** PNG s 8 bita po kanalu. Svaki redak dobiva filtar s najmanjim zbrojem odstupanja, kako preporucuje norma. */
export async function uPng(t: Tocke): Promise<Uint8Array> {
  const { w, h, kanala: k, d } = t;
  const red = w * k;
  const sirovo = new Uint8Array((red + 1) * h);
  const pokusaji = [0, 1, 2, 4].map((f) => ({ f, r: new Uint8Array(red) }));
  for (let y = 0; y < h; y++) {
    const p = y * red;
    let naj = pokusaji[0];
    let najZbroj = Infinity;
    for (const q of pokusaji) {
      let zbroj = 0;
      for (let i = 0; i < red && zbroj < najZbroj; i++) {
        const a = i >= k ? d[p + i - k] : 0;
        const b = y ? d[p + i - red] : 0;
        let nagadjaj = 0;
        if (q.f === 1) nagadjaj = a;
        else if (q.f === 2) nagadjaj = b;
        else if (q.f === 4) {
          const c = i >= k && y ? d[p + i - red - k] : 0;
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          nagadjaj = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (d[p + i] - nagadjaj) & 255;
        q.r[i] = v;
        zbroj += v < 128 ? v : 256 - v;
      }
      if (zbroj < najZbroj) { naj = q; najZbroj = zbroj; }
    }
    sirovo[y * (red + 1)] = naj.f;
    sirovo.set(naj.r, y * (red + 1) + 1);
  }
  const komad = (tip: string, sadrzaj: Uint8Array): Uint8Array => {
    const o = new Uint8Array(12 + sadrzaj.length);
    const v = new DataView(o.buffer);
    v.setUint32(0, sadrzaj.length);
    for (let i = 0; i < 4; i++) o[4 + i] = tip.charCodeAt(i);
    o.set(sadrzaj, 8);
    v.setUint32(8 + sadrzaj.length, crc32(o.subarray(4, 8 + sadrzaj.length)));
    return o;
  };
  const glava = new Uint8Array(13);
  new DataView(glava.buffer).setUint32(0, w);
  new DataView(glava.buffer).setUint32(4, h);
  glava.set([8, k === 1 ? 0 : k === 3 ? 2 : 6], 8);
  const dijelovi = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), komad('IHDR', glava), komad('IDAT', await zlib(sirovo)), komad('IEND', new Uint8Array(0))];
  const out = new Uint8Array(dijelovi.reduce((a, x) => a + x.length, 0));
  let i = 0;
  for (const x of dijelovi) { out.set(x, i); i += x.length; }
  return out;
}

/** Mjere iz SOF oznake JPEG-a; null kad to nije citljiv JPEG. */
export function mjereJpega(b: Uint8Array): { w: number; h: number; kanala: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const t = b[i + 1];
    if (t === 0xff) { i++; continue; }
    if (t >= 0xc0 && t <= 0xcf && t !== 0xc4 && t !== 0xc8 && t !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], kanala: b[i + 9] };
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}

/** Izvorni JPEG objekta `ref` ("12R") iz bajtova PDF-a. Vraca null cim ista u rjecniku nije obicna RGB ili siva slika. */
function trazilicaJpega(pdf: Uint8Array): (ref: string | undefined) => Uint8Array | null {
  let mjesta: Map<string, number> | null = null;
  const latin = new TextDecoder('latin1');
  const popisi = (): Map<string, number> => {
    const m = new Map<string, number>();
    const znamenka = (c: number): boolean => c >= 48 && c <= 57;
    for (let i = 4; i + 2 < pdf.length; i++) {
      if (pdf[i] !== 111 || pdf[i + 1] !== 98 || pdf[i + 2] !== 106 || pdf[i - 1] !== 32) continue;
      let j = i - 2;
      while (j >= 0 && znamenka(pdf[j])) j--;
      if (j === i - 2 || pdf[j] !== 32) continue;
      const gen = latin.decode(pdf.subarray(j + 1, i - 1));
      let k = j - 1;
      while (k >= 0 && znamenka(pdf[k])) k--;
      // Zadnja definicija vrijedi: naknadno spremljen PDF dodaje nove na kraj.
      if (k < j - 1) m.set(`${latin.decode(pdf.subarray(k + 1, j))}R${gen === '0' ? '' : gen}`, i + 3);
    }
    return m;
  };
  return (ref) => {
    if (!ref) return null;
    mjesta ??= popisi();
    const od = mjesta.get(ref);
    if (od === undefined) return null;
    const glava = latin.decode(pdf.subarray(od, od + 4096));
    const s = /stream\r?\n/.exec(glava);
    const r = s ? glava.slice(0, s.index) : '';
    if (!s || !/\/Subtype\s*\/Image\b/.test(r) || !/\/Filter\s*(?:\/DCTDecode\b|\[\s*\/DCTDecode\s*\])/.test(r) || /\/Decode\b|\/Mask\b/.test(r)) return null;
    const duljina = /\/Length\s+(\d+)(?!\s+\d+\s+R)\b/.exec(r)?.[1];
    const pocetak = od + s.index + s[0].length;
    let kraj = pocetak + Number(duljina ?? 0);
    if (duljina === undefined) {
      for (kraj = pocetak; kraj < pdf.length && latin.decode(pdf.subarray(kraj, kraj + 9)) !== 'endstream';) {
        const n = pdf.indexOf(101, kraj + 1);
        kraj = n < 0 ? pdf.length : n;
      }
    }
    const b = pdf.slice(pocetak, kraj);
    const mj = mjereJpega(b);
    const boja = /\/ColorSpace\s*(\/\w+|\d+\s+\d+\s+R|\[\s*\/\w+)/.exec(r)?.[1].replace(/[[\s]/g, '') ?? '';
    const obicna = mj?.kanala === 3 ? /^(?:\/DeviceRGB|\/ICCBased|\/CalRGB|\d+R)$/.test(boja) : mj?.kanala === 1 && /^\/(?:DeviceGray|CalGray|ICCBased)$/.test(boja);
    return obicna ? b : null;
  };
}

/** Skuplja medije cijelog rada; ista slika na vise mjesta upisuje se jednom. */
export function skupljacSlika(pdf: Uint8Array, najvise = NAJVISE_MEDIJA): {
  mediji: PdfMedij[]; dodajStranicu(slike: readonly NaStranici[]): Promise<SlikaStranice[]>;
} {
  const mediji: PdfMedij[] = [];
  const poKljucu = new Map<string, number | null>();
  const jpeg = trazilicaJpega(pdf);
  let zauzeto = 0;
  const upisi = async (s: NaStranici): Promise<number | null> => {
    const o = smjer(s.m);
    if (!s.slika || !o) return null;
    const uspravna = !o.zamjena && !o.x && !o.y;
    const k = s.slika.ref ? `${s.slika.ref}|${o.zamjena}|${o.x}|${o.y}|${s.maska}` : '';
    const poznat = k ? poKljucu.get(k) : undefined;
    if (poznat !== undefined) return poznat;
    const t = uTocke(s.slika, s.maska);
    let medij: PdfMedij | null = null;
    if (t) {
      const izvorni = uspravna && t.kanala !== 4 ? jpeg(s.slika.ref) : null;
      const mj = izvorni && mjereJpega(izvorni);
      if (izvorni && mj && mj.w === t.w && mj.h === t.h) medij = { vrsta: 'jpeg', bajtovi: izvorni };
      else medij = { vrsta: 'png', bajtovi: await uPng(okreni(t, o)) };
    }
    let i: number | null = null;
    if (medij && zauzeto + medij.bajtovi.length <= najvise) { zauzeto += medij.bajtovi.length; i = mediji.push(medij) - 1; }
    if (k) poKljucu.set(k, i);
    return i;
  };
  return {
    mediji,
    async dodajStranicu(slike) {
      const out: SlikaStranice[] = [];
      for (const s of spojiTrake(slike)) {
        const { okvir: o, vidljivo: v } = s;
        const w = o.x1 - o.x0;
        const h = o.y1 - o.y0;
        // Rub izreza do jedne tocke je zaokruzivanje, ne izrez.
        const rez = [v.x0 - o.x0, v.y0 - o.y0, o.x1 - v.x1, o.y1 - v.y1].map((x) => (x > 1 ? x : 0));
        if (v.x1 - v.x0 <= 0 || v.y1 - v.y0 <= 0) continue;
        const medij = await upisi(s);
        out.push({
          x0: o.x0 + rez[0], y0: o.y0 + rez[1], x1: o.x1 - rez[2], y1: o.y1 - rez[3], ...(medij === null ? {} : { medij }),
          ...(rez.some(Boolean) ? { rez: [rez[0] / w, rez[1] / h, rez[2] / w, rez[3] / h] as [number, number, number, number] } : {}),
        });
      }
      return out;
    },
  };
}

/** Ispis u PDF sijece sliku u vodoravne trake iste sirine; ovdje opet postaju jedna slika. */
function spojiTrake(slike: readonly NaStranici[]): NaStranici[] {
  const out: NaStranici[] = [];
  for (const s of slike) {
    const p = out[out.length - 1];
    const a = p?.slika;
    const b = s.slika;
    if (p && a?.data && b?.data && a.width === b.width && a.kind === b.kind && (a.kind === 2 || a.kind === 3) && p.maska === null && s.maska === null
      && [p, s].every((q) => { const o = smjer(q.m); return o && !o.zamjena && !o.x && !o.y; })
      && Math.abs(p.okvir.x0 - s.okvir.x0) < 0.5 && Math.abs(p.okvir.x1 - s.okvir.x1) < 0.5 && Math.abs(s.okvir.y0 - p.okvir.y1) < 0.5
      && Math.abs((p.okvir.y1 - p.okvir.y0) / a.height - (s.okvir.y1 - s.okvir.y0) / b.height) < 0.05 * (s.okvir.y1 - s.okvir.y0) / b.height
      && a.width * (a.height + b.height) <= NAJVISE_TOCAKA) {
      const data = new Uint8Array(a.data.length + b.data.length);
      data.set(a.data);
      data.set(b.data, a.data.length);
      const spoj = (x: Okvir, y: Okvir): Okvir => ({ x0: Math.min(x.x0, y.x0), y0: x.y0, x1: Math.max(x.x1, y.x1), y1: y.y1 });
      out[out.length - 1] = { ...p, okvir: spoj(p.okvir, s.okvir), vidljivo: spoj(p.vidljivo, s.vidljivo), slika: { width: a.width, height: a.height + b.height, kind: a.kind, data } };
    } else out.push(s);
  }
  return out;
}
