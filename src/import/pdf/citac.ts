/** Cita PDF u znakove, slike i crte s polozajem. Jedini modul koji zna za pdf.js. */
import { ocistiZnak } from './fontovi';
import { ucitajPdfJs, type PdfDokument, type PdfFont, type PdfGlyph, type PdfStrukturniCvor, type PdfZadatak } from './pdfjs';
import { PDF_GRANICE, PdfUvozGreska, type Okvir, type PdfSirovo, type PdfUvozOpcije, type SirovaStranica, type SiroviFont } from './tipovi';

type M = [number, number, number, number, number, number];
const puta = (a: M, b: ArrayLike<number>): M => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
const tocka = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function okvir(m: M, x0: number, y0: number, x1: number, y1: number): Okvir {
  const t = [tocka(m, x0, y0), tocka(m, x1, y0), tocka(m, x0, y1), tocka(m, x1, y1)];
  const xs = t.map((p) => p[0]);
  const ys = t.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

interface Stanje {
  m: M; font: number; vel: number; matrica: number; razmakZnaka: number; razmakRijeci: number; sirenje: number;
  prored: number; pomak: number; nacin: number;
}

/** Razine naslova po oznaci sadrzaja, iz strukture oznacenog PDF-a. */
function razineNaslova(korijen: PdfStrukturniCvor | null): Map<string, number> {
  const out = new Map<string, number>();
  const obidi = (c: PdfStrukturniCvor, h: number, dubina: number): void => {
    if (dubina > 60) return;
    const m = /^H([1-9])$/.exec(c.role ?? '');
    const razina = m ? Number(m[1]) : h;
    if (c.id && razina) out.set(c.id, razina);
    for (const d of c.children ?? []) obidi(d, razina, dubina + 1);
  };
  if (korijen) obidi(korijen, 0, 0);
  return out;
}

export async function procitajPdf(bytes: Uint8Array, opcije: PdfUvozOpcije = {}): Promise<PdfSirovo> {
  const granice = { ...PDF_GRANICE, ...opcije.granice };
  if (bytes.length > granice.bajtova) {
    throw new PdfUvozGreska('prevelik', `Najviše je ${Math.round(granice.bajtova / 1048576)} MB.`);
  }
  if (!/%PDF-\d/.test(new TextDecoder('latin1').decode(bytes.subarray(0, 1024)))) throw new PdfUvozGreska('nije-pdf');
  const kraj = Date.now() + granice.milisekundi;
  const provjeri = (): void => {
    if (opcije.signal?.aborted) throw new PdfUvozGreska('prekinuto');
    if (Date.now() > kraj) throw new PdfUvozGreska('isteklo');
  };
  const pdfjs = await ucitajPdfJs();
  provjeri();
  let zadatak: PdfZadatak | null = null;
  try {
    // `slice`: pdf.js preuzima predani spremnik, a pozivatelj svoje bajtove smije koristiti i dalje.
    zadatak = pdfjs.getDocument({
      data: bytes.slice(), verbosity: 0, disableFontFace: true, useSystemFonts: false, enableXfa: false, isEvalSupported: false,
      useWorkerFetch: false, disableAutoFetch: true, disableStream: true, disableRange: true, useWasm: false,
      isOffscreenCanvasSupported: false, isImageDecoderSupported: false,
    });
    const dok = await zadatak.promise;
    if (dok.numPages > granice.stranica) {
      throw new PdfUvozGreska('previse-stranica', `Ima ih ${dok.numPages}, a najviše je ${granice.stranica}.`);
    }
    return await citajStranice(dok, pdfjs.OPS, pdfjs.AnnotationMode.DISABLE, granice.znakova, provjeri, opcije.onProgress);
  } catch (e) {
    if (e instanceof PdfUvozGreska) throw e;
    throw new PdfUvozGreska((e as { name?: string } | null)?.name === 'PasswordException' ? 'sifriran' : 'ostecen');
  } finally {
    await zadatak?.destroy().catch(() => undefined);
  }
}

async function citajStranice(
  dok: PdfDokument, OPS: Record<string, number>, bezBiljeski: number, najviseZnakova: number,
  provjeri: () => void, napredak?: (udio: number) => void,
): Promise<PdfSirovo> {
  const info = (await dok.getMetadata().catch(() => null))?.info ?? {};
  const fontovi: SiroviFont[] = [];
  const poImenu = new Map<string, number>();
  const stranice: SirovaStranica[] = [];
  let ukupno = 0;
  let bezZapisa = 0;
  let nevidljivih = 0;
  let neuspjelih = 0;
  for (let n = 1; n <= dok.numPages; n++) {
    provjeri();
    const str: SirovaStranica = { w: 595, h: 842, znakovi: [], slike: [], crte: [], crtezi: [], zakrenutih: 0 };
    stranice.push(str);
    // Jedna ostecena stranica ne rusi cijeli rad; ako padnu sve, dokument je ostecen.
    try {
      const p = await dok.getPage(n);
      const pogled = p.getViewport({ scale: 1 });
      str.w = pogled.width;
      str.h = pogled.height;
      const popis = await p.getOperatorList({ annotationMode: bezBiljeski });
      const naslovi = razineNaslova(await p.getStructTree().catch(() => null));
      const naslovPoMcid = new Map<number, number>();
      for (const [id, h] of naslovi) {
        const m = /_mc(\d+)$/.exec(id);
        if (m) naslovPoMcid.set(Number(m[1]), h);
      }
      const matrice = new Map<number, PdfFont>();
      const font = (id: string): number => {
        const o = (p.commonObjs.has(id) ? p.commonObjs.get(id) : null) as PdfFont | null;
        const ime = String(o?.name ?? '').replace(/^[A-Z]{6}\+/, '');
        const kljuc = `${ime}|${/^(?:CIDFont\+)?[A-Z]+\d+$/.test(ime) || o?.isType3Font ? id : ''}`;
        let i = poImenu.get(kljuc);
        if (i === undefined) {
          i = fontovi.length;
          poImenu.set(kljuc, i);
          fontovi.push({ ime, type3: o?.isType3Font === true, sirine: new Map() });
        }
        if (o) matrice.set(i, o);
        return i;
      };
      let s: Stanje = {
        m: [...pogled.transform] as M, font: -1, vel: 0, matrica: 0.001, razmakZnaka: 0, razmakRijeci: 0, sirenje: 1, prored: 0, pomak: 0, nacin: 0,
      };
      const stog: Stanje[] = [];
      let tm: M = [1, 0, 0, 1, 0, 0];
      let lx = 0;
      let ly = 0;
      let x = 0;
      let y = 0;
      const oznake: { art: boolean; h: number }[] = [];
      let artefakt = false;
      let razina = 0;
      const osvjeziOznake = (): void => {
        artefakt = oznake.some((o) => o.art);
        razina = oznake.reduce((a, o) => o.h || a, 0);
      };
      const pomakni = (dx: number, dy: number): void => { lx += dx; ly += dy; x = lx; y = ly; };
      for (let i = 0; i < popis.fnArray.length; i++) {
        const a = popis.argsArray[i] as unknown[] | null;
        const br = (k: number): number => Number(a?.[k] ?? 0);
        switch (popis.fnArray[i]) {
          case OPS.save: stog.push({ ...s }); break;
          case OPS.restore: s = stog.pop() ?? s; break;
          case OPS.transform: s.m = puta(s.m, a as number[]); break;
          case OPS.paintFormXObjectBegin: stog.push({ ...s }); if (a?.[0]) s.m = puta(s.m, a[0] as number[]); break;
          case OPS.paintFormXObjectEnd: s = stog.pop() ?? s; break;
          case OPS.beginText: tm = [1, 0, 0, 1, 0, 0]; lx = ly = x = y = 0; break;
          case OPS.setTextMatrix: tm = Array.from(a?.[0] as ArrayLike<number>).slice(0, 6) as M; lx = ly = x = y = 0; break;
          case OPS.moveText: pomakni(br(0), br(1)); break;
          case OPS.setLeading: s.prored = -br(0); break;
          case OPS.setLeadingMoveText: s.prored = br(1); pomakni(br(0), br(1)); break;
          case OPS.nextLine: pomakni(0, s.prored); break;
          case OPS.setCharSpacing: s.razmakZnaka = br(0); break;
          case OPS.setWordSpacing: s.razmakRijeci = br(0); break;
          case OPS.setHScale: s.sirenje = br(0) / 100; break;
          case OPS.setTextRise: s.pomak = br(0); break;
          case OPS.setTextRenderingMode: s.nacin = br(0); break;
          case OPS.setFont: s.font = font(String(a?.[0])); s.vel = br(1);
            s.matrica = matrice.get(s.font)?.fontMatrix?.[0] ?? 0.001; break;
          case OPS.beginMarkedContent: oznake.push({ art: String(a?.[0]) === 'Artifact', h: 0 }); osvjeziOznake(); break;
          case OPS.beginMarkedContentProps:
            oznake.push({ art: String(a?.[0]) === 'Artifact', h: naslovPoMcid.get(Number(a?.[1] ?? -1)) ?? 0 }); osvjeziOznake(); break;
          case OPS.endMarkedContent: oznake.pop(); osvjeziOznake(); break;
          case OPS.showText: {
            const puna = puta(s.m, tm);
            // Smjer pisma i velicina iz pune matrice; tekst koji nije vodoravan ne ulazi u retke.
            const smjer = Math.hypot(puna[0], puna[1]) || 1;
            const vodoravno = Math.abs(puna[1]) < 0.02 * smjer && puna[0] * s.sirenje * s.vel > 0;
            const vel = Math.abs(s.vel) * Math.hypot(puna[2], puna[3]);
            const okomit = matrice.get(s.font)?.vertical === true;
            const zapis = fontovi[s.font];
            for (const g of (a?.[0] ?? []) as (PdfGlyph | number | null)[]) {
              if (g === null) continue;
              if (typeof g === 'number') { x -= g / 1000 * s.vel * s.sirenje; continue; }
              const sir = g.width * s.matrica * s.vel;
              const korak = (sir + s.razmakZnaka + (g.isSpace ? s.razmakRijeci : 0)) * s.sirenje;
              const c = ocistiZnak(g.unicode ?? '');
              const [px, py] = tocka(puna, x, y + s.pomak);
              const [kx] = tocka(puna, x + sir * s.sirenje, y + s.pomak);
              x += korak;
              if (++ukupno > najviseZnakova) throw new PdfUvozGreska('prevelik', 'Ima previše teksta.');
              if (!c) { if (!g.isSpace) bezZapisa++; continue; }
              if (s.nacin === 3 || s.nacin === 7) nevidljivih++;
              if (!vodoravno || okomit) { if (c.trim()) str.zakrenutih++; continue; }
              if (px < -5 || px > str.w + 5 || py < -5 || py > str.h + 5) continue;
              if (c.length === 1 && zapis && zapis.sirine.size < 300) zapis.sirine.set(c, g.width);
              str.znakovi.push({ c, x0: px, x1: Math.max(px, kx), y: py, s: vel, f: s.font, art: artefakt, rub: s.nacin === 2, h: razina });
            }
            break;
          }
          case OPS.constructPath: dodajPut(str, s.m, a, OPS); break;
          case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject:
            str.slike.push(okvir(s.m, 0, 0, 1, 1)); break;
          default: break;
        }
      }
      p.cleanup();
    } catch (e) {
      if (e instanceof PdfUvozGreska) throw e;
      if (++neuspjelih === dok.numPages) throw e;
    }
    napredak?.(0.9 * n / dok.numPages);
  }
  return {
    stranice, fontovi, opisPrograma: `${String(info.Producer ?? '')} | ${String(info.Creator ?? '')}`,
    bezZapisa: ukupno ? bezZapisa / ukupno : 0, nevidljivih: ukupno ? nevidljivih / ukupno : 0,
  };
}

/** Put razlozen na crte (granice tablica, crta iznad fusnota) i ostale crteze. */
function dodajPut(str: SirovaStranica, m: M, a: unknown[] | null, OPS: Record<string, number>): void {
  const crtanje = Number(a?.[0]);
  const rub = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(crtanje);
  if (!rub && crtanje !== OPS.fill && crtanje !== OPS.eoFill) return;
  const put = (a?.[1] as (ArrayLike<number> | null)[] | null)?.[0];
  const duljina = put ? (put.length ?? Object.keys(put).length) : 0;
  if (!put || !duljina) return;
  const dijelovi: { t: [number, number][]; krivulja: boolean }[] = [];
  let d: { t: [number, number][]; krivulja: boolean } | null = null;
  for (let i = 0; i < duljina && i < 20_000;) {
    const op = put[i++];
    if (op === 0) { d = { t: [tocka(m, put[i], put[i + 1])], krivulja: false }; dijelovi.push(d); i += 2; }
    else if (op === 1) { d?.t.push(tocka(m, put[i], put[i + 1])); i += 2; }
    else if (op === 2) { if (d) { d.krivulja = true; d.t.push(tocka(m, put[i + 4], put[i + 5])); } i += 6; }
    else if (op === 3) { if (d) { d.krivulja = true; d.t.push(tocka(m, put[i + 2], put[i + 3])); } i += 4; }
    else if (op === 4) { if (d && d.t.length > 2) d.t.push(d.t[0]); }
    else break;
  }
  for (const { t, krivulja } of dijelovi) {
    if (t.length < 2) continue;
    const xs = t.map((p) => p[0]);
    const ys = t.map((p) => p[1]);
    const o: Okvir = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    const w = o.x1 - o.x0;
    const h = o.y1 - o.y0;
    const tanko = Math.min(w, h);
    const dugo = Math.max(w, h);
    if (tanko < 3 && dugo >= 2.5 && dugo > 3 * tanko) str.crte.push(o);
    else if (dugo < 3) continue;
    else if (rub && !krivulja && t.every((p, i) => i === 0 || Math.abs(p[0] - t[i - 1][0]) < 0.5 || Math.abs(p[1] - t[i - 1][1]) < 0.5)) {
      for (let i = 1; i < t.length; i++) {
        const e = { x0: Math.min(t[i][0], t[i - 1][0]), y0: Math.min(t[i][1], t[i - 1][1]), x1: Math.max(t[i][0], t[i - 1][0]), y1: Math.max(t[i][1], t[i - 1][1]) };
        if (e.x1 - e.x0 >= 3 || e.y1 - e.y0 >= 3) str.crte.push(e);
      }
    } else if (w < str.w * 0.95 || h < str.h * 0.95) str.crtezi.push(o);
  }
}
