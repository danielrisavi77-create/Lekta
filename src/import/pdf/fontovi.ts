/** Imena fontova, prepoznavanje programa, dijakritici i ligature. Bez pdf.js-a. */
import type { PdfProducer, PdfSirovo, SiroviFont } from './tipovi';

/** Prirodni razmak redaka (em) i uspon, za prored i gornju marginu. */
interface Mjere { redak: number; uspon: number }
const MJERE: Record<string, Mjere> = {
  'Times New Roman': { redak: 1.149, uspon: 0.891 },
  Arial: { redak: 1.149, uspon: 0.905 },
  'Courier New': { redak: 1.133, uspon: 0.833 },
  Calibri: { redak: 1.2207, uspon: 0.952 },
  'Calibri Light': { redak: 1.2207, uspon: 0.952 },
  Cambria: { redak: 1.172, uspon: 0.95 },
  Aptos: { redak: 1.2817, uspon: 0.939 },
  Verdana: { redak: 1.215, uspon: 1.005 },
  Tahoma: { redak: 1.207, uspon: 1 },
  Georgia: { redak: 1.136, uspon: 0.917 },
  Garamond: { redak: 1.125, uspon: 0.862 },
  'Book Antiqua': { redak: 1.25, uspon: 0.923 },
  'Palatino Linotype': { redak: 1.35, uspon: 1.05 },
  'Century Gothic': { redak: 1.226, uspon: 1.006 },
  'Trebuchet MS': { redak: 1.161, uspon: 0.939 },
};
export const mjereFonta = (ime: string): Mjere => MJERE[ime] ?? { redak: 1.15, uspon: 0.9 };

/** Fontovi za matematiku i simbole ne odlucuju o fontu rada. */
const MATEMATIKA = /^(?:CM(?:MI|MIB|SY|BSY|EX|TEX)\d|MSAM|MSBM|EU[FSR]M|LMMath|LMSY|LMEX|LMMI|rsfs|RSFS|wasy|stmary|esint|txsy|txex|txmi|pxsy|pxmi|MnSymbol|Cambria ?Math|STIX.*Math|Symbol|MTExtra|MT-Extra|MTSY|MTMI|Wingdings|Webdings|ZapfDingbats|Dingbats|FontAwesome|OpenSymbol)/i;
/** Jezgra Computer Moderna: u radu s drugim osnovnim fontom to su znamenke u formulama. */
const CM_TEKST = /^(?:CM(?:R|BX|TI|BXTI|SL|SS|SSBX|SSI|TT|CSC|U|B)\d|SF[A-Z]{2}\d|LM(?:Roman|Sans|Mono|R|B)|cmun|EC?R[MB]\d|CMU)/i;
/** Ime koje nista ne govori (ispis u PDF, rasterski fontovi). */
const BEZ_IMENA = /^(?:CIDFont\+)?(?:F|T|TT|C\d+_|Font|R|G)\d+$|^$/;

const IMENA: [RegExp, string][] = [
  [/^(?:CMTT|LMMono|SFTT|ECTT)/i, 'Latin Modern Mono'],
  [/^(?:CMSS|LMSans|SFSS)/i, 'Latin Modern Sans'],
  [CM_TEKST, 'Latin Modern'],
  [/^(?:Nimbus ?Rom|TeXGyreTermes|TimesNewRoman|Times New Roman|Times|Liberation ?Serif|Tinos|ptm|Thorndale)/i, 'Times New Roman'],
  [/^(?:NimbusSan|TeXGyreHeros|Arial|Helvetica|Liberation ?Sans|Arimo|phv|Albany)/i, 'Arial'],
  [/^(?:NimbusMon|CourierNew|Courier|Liberation ?Mono|Cousine|Cumberland)/i, 'Courier New'],
  [/^(?:URWPallad|TeXGyrePagella|PalatinoLinotype)/i, 'Palatino Linotype'],
  [/^(?:CenturyGothic|URWGothic)/i, 'Century Gothic'],
  [/^BookAntiqua/i, 'Book Antiqua'],
  [/^(?:CharterBT|BitstreamCharter|XCharter|Charter)/i, 'Charter'],
  [/^(?:Calibri-?Light|CalibriLight)/i, 'Calibri Light'],
  [/^(?:Calibri|Carlito)/i, 'Calibri'],
  [/^(?:Cambria|Caladea)/i, 'Cambria'],
  [/^Aptos/i, 'Aptos'],
  [/^Trebuchet/i, 'Trebuchet MS'],
];

export interface Font {
  ime: string;
  bold: boolean;
  italic: boolean;
  matematika: boolean;
  /** Ime je pogodjeno iz sirina znakova ili uopce nije poznato. */
  nepoznat: boolean;
}

/** Sirine karakteristicnih slova (1/1000 em) za fontove kojima je ime izgubljeno. */
const UZORAK = 'aeinosrtmdSPTN';
const OTISCI: [string, boolean, boolean, number[]][] = [
  ['Times New Roman', false, false, [444, 444, 278, 500, 500, 389, 333, 278, 778, 500, 556, 556, 611, 722]],
  ['Times New Roman', true, false, [500, 444, 278, 556, 500, 389, 444, 333, 833, 556, 556, 611, 667, 722]],
  ['Times New Roman', false, true, [500, 444, 278, 500, 500, 389, 389, 278, 722, 500, 500, 611, 556, 667]],
  ['Arial', false, false, [556, 556, 222, 556, 556, 500, 333, 278, 833, 556, 667, 667, 611, 722]],
  ['Arial', true, false, [556, 556, 278, 611, 611, 556, 389, 333, 889, 611, 667, 667, 611, 722]],
  ['Calibri', false, false, [479, 498, 229, 525, 527, 391, 349, 335, 799, 525, 459, 517, 487, 646]],
  ['Calibri', true, false, [494, 503, 246, 537, 538, 399, 355, 347, 813, 537, 473, 532, 495, 659]],
  ['Calibri', false, true, [514, 478, 229, 514, 513, 389, 343, 335, 791, 514, 452, 517, 487, 645]],
  ['Cambria', false, false, [488, 488, 271, 558, 531, 430, 414, 338, 832, 555, 496, 568, 593, 681]],
  ['Cambria', true, false, [535, 531, 308, 604, 569, 459, 461, 365, 890, 597, 513, 614, 639, 679]],
];

function poSirinama(sirine: ReadonlyMap<string, number>): [string, boolean, boolean] | null {
  let naj: [string, boolean, boolean] | null = null;
  let najGreska = 12; // prosjecno odstupanje u 1/1000 em
  for (const [ime, bold, italic, w] of OTISCI) {
    let zbroj = 0;
    let n = 0;
    [...UZORAK].forEach((c, i) => {
      const m = sirine.get(c);
      if (m) { zbroj += Math.abs(m - w[i]); n++; }
    });
    if (n >= 6 && zbroj / n < najGreska) { najGreska = zbroj / n; naj = [ime, bold, italic]; }
  }
  return naj;
}

export function opisiFont(f: SiroviFont): Font {
  const ime = f.ime.replace(/^[A-Z]{6}\+/, '');
  if (BEZ_IMENA.test(ime) || f.type3) {
    const p = poSirinama(f.sirine);
    return p ? { ime: p[0], bold: p[1], italic: p[2], matematika: false, nepoznat: false }
      : { ime: '', bold: false, italic: false, matematika: false, nepoznat: true };
  }
  const bold = /bold|black|heavy|demi|(?:-|,)bd|medi$|^(?:CMBX|CMB|CMSSBX|SFBX|SFBI|CMBXTI)\d|^LMRoman(?:Caps|Demi)?\d*-Bold/i.test(ime);
  const italic = /ital|obli|slant|(?:-|,)it$|^(?:CMTI|CMSL|CMBXTI|CMSSI|SFTI|SFSL|SFBI)\d/i.test(ime);
  if (MATEMATIKA.test(ime)) return { ime: '', bold: false, italic: false, matematika: true, nepoznat: false };
  const poznato = IMENA.find(([r]) => r.test(ime))?.[1];
  const cisto = ime.replace(/(?:PS)?(?:MT)?(?:[-,].*)?$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return { ime: poznato ?? (cisto || ime), bold, italic, matematika: false, nepoznat: false };
}

export const jeCmTekst = (ime: string): boolean => CM_TEKST.test(ime.replace(/^[A-Z]{6}\+/, ''));

/** Program iz metapodataka; kad ih je pretvornik prebrisao, LaTeX odaju fontovi za matematiku. */
export function prepoznajProgram(s: Pick<PdfSirovo, 'opisPrograma' | 'fontovi'>): PdfProducer {
  const o = s.opisPrograma;
  if (/pdf-?tex|xe-?tex|xdvipdfmx|dvipdfm|lua-?(?:hb)?tex|\bla?tex\b|hyperref|dvips|miktex|tex live|overleaf/i.test(o)) return 'latex';
  if (/libre ?office|open ?office|collabora/i.test(o)) return 'libreoffice';
  if (/microsoft.{0,4}\s(?:office )?word|word (?:za|for) microsoft|acrobat pdfmaker[^|]*word/i.test(o)) return 'word';
  const imena = s.fontovi.map((f) => f.ime);
  return imena.some((i) => /^(?:LMRoman|LMSans|SFRM|NimbusRomNo9L)/.test(i)) || new Set(imena.filter((i) => /^(?:CM|MSAM|MSBM)[A-Z]*\d/.test(i))).size >= 2
    ? 'latex' : 'drugo';
}

const NAGLASCI: Record<string, string> = {
  'ˇ': '\u030c', '´': '\u0301', '`': '\u0300', '¨': '\u0308', '^': '\u0302', 'ˆ': '\u0302', '˜': '\u0303', '~': '\u0303',
  '˙': '\u0307', '¯': '\u0304', '˘': '\u0306', '˝': '\u030b', '˚': '\u030a', '¸': '\u0327', '˛': '\u0328',
};
export const jeNaglasak = (c: string): boolean => c in NAGLASCI || /^[\u0300-\u036f]$/.test(c);

/** Slovo s naglaskom, ili null kad takvo slovo ne postoji (npr. crta iznad oznake u formuli). */
export function slozi(slovo: string, naglasak: string): string | null {
  const osnova = slovo === 'ı' ? 'i' : slovo === 'ȷ' ? 'j' : slovo;
  // PostScript fontovi u LaTeXu slazu đ kao d s crtom iz naglaska.
  if (naglasak === '¯' && /^d$/i.test(slovo)) return slovo === 'd' ? 'đ' : 'Đ';
  const s = (osnova + (NAGLASCI[naglasak] ?? naglasak)).normalize('NFC');
  return /^\p{L}$/u.test(osnova) && [...s].length === 1 ? s : null;
}

const LIGATURE: Record<string, string> = { ﬀ: 'ff', ﬁ: 'fi', ﬂ: 'fl', ﬃ: 'ffi', ﬄ: 'ffl', ﬅ: 'st', ﬆ: 'st' };

/** Ligature, tvrdi razmaci i simboli iz privatnog podrucja (Wordove natuknice). */
export function ocistiZnak(u: string): string {
  let t = '';
  for (const c of u) {
    const k = c.codePointAt(0) ?? 0;
    if (LIGATURE[c]) t += LIGATURE[c];
    else if (k === 0xa0 || (k >= 0x2000 && k <= 0x200a) || k === 0x202f || k === 9) t += ' ';
    else if (k === 0xf0b7 || k === 0xf0a7 || k === 0xf0d8 || k === 0xf0fc || k === 0xf076 || k === 0x88) t += '•'; // 0x88 je natuknica u LaTeXovu TS1
    else if (k === 0xad) t += '-';
    else if (k === 0xd0) t += 'Đ'; // LaTeXov T1 zapisuje Đ kao islandsko Ð
    else if (k === 0xf0) t += 'đ';
    else if (k < 32 || (k >= 0x7f && k < 0xa0) || (k >= 0xe000 && k <= 0xf8ff) || k === 0xfffd || k === 0xfeff || (k >= 0x200b && k <= 0x200f)) continue;
    else t += c;
  }
  return t.normalize('NFC');
}

/** Velicina kako ju je autor zadao: 10.909 je LaTeXovih 11, 11.04 je Wordovih 11. */
export function velicina(s: number, latex: boolean): number {
  return latex ? Math.round(s * 72.27 / 72) : Math.round(s * 2) / 2;
}
