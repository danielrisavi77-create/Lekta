/**
 * LaTeX se ne popravlja u PDF-u nego u izvornom kodu. Umjesto popravka student dobiva redke za
 * preambulu, izvedene iskljucivo iz pravila odabranog fakulteta: cega u pravilima nema, toga nema ni ovdje.
 */
export interface LatexProfile {
  margins?: { top?: number; right?: number; bottom?: number; left?: number } | null;
  checkMargins?: boolean;
  spacing?: number | null;
  checkSpacing?: boolean;
  font?: string[] | null;
  checkFont?: boolean;
  size?: Array<number | string> | null;
  checkSize?: boolean;
  requireA4?: boolean;
}

/** Osnovni razmak redaka standardnih LaTeX klasa (baselineskip / velicina slova). */
const BASE_RATIO: Readonly<Record<number, number>> = { 10: 1.2, 11: 13.6 / 10.95, 12: 14.5 / 12 };
/** Wordov jednostruki prored za Times New Roman i Arial. */
const WORD_SINGLE = 1.15;

const FONT_LINES: Readonly<Record<string, string>> = {
  'times new roman': '\\usepackage{mathptmx} % Times New Roman',
  arial: '\\usepackage[scaled]{helvet}\\renewcommand{\\familydefault}{\\sfdefault} % Arial (Helvetica)',
};

const num = (value: number): string => String(Math.round(value * 100) / 100);

/** Redci preambule prema profilu, ili prazan popis kad profil ne propisuje nista od toga. */
export function latexPreamble(profile: LatexProfile | null | undefined): string[] {
  if (!profile) return [];
  const lines: string[] = [];
  const sizes = profile.checkSize === false ? [] : (profile.size ?? []).map(Number).filter((size) => Number.isFinite(size) && size > 0);
  const size = sizes.find((candidate) => candidate in BASE_RATIO);
  const a4 = profile.requireA4 === true;
  if (size !== undefined || a4) {
    const options = [...(size !== undefined ? [`${size}pt`] : []), ...(a4 ? ['a4paper'] : [])].join(',');
    lines.push(`\\documentclass[${options}]{report} % zadrži svoju klasu, promijeni samo opcije`);
  }
  const m = profile.checkMargins === false ? null : profile.margins;
  const sides = m ? (['top', 'bottom', 'left', 'right'] as const).filter((side) => Number(m[side]) > 0) : [];
  if (m && sides.length) lines.push(`\\usepackage[${sides.map((side) => `${side}=${num(Number(m[side]))}cm`).join(',')}]{geometry}`);
  const spacing = profile.checkSpacing === false ? 0 : Number(profile.spacing);
  if (spacing > 0) {
    // Wordov prored 1,5 nije \onehalfspacing: preracunava se na stvarni razmak redaka.
    const stretch = (spacing * WORD_SINGLE) / BASE_RATIO[size ?? 12];
    lines.push(`\\usepackage{setspace}\\setstretch{${num(stretch)}} % odgovara proredu ${num(spacing).replace('.', ',')} u Wordu`);
  }
  const font = profile.checkFont === false ? undefined : (profile.font ?? []).map((name) => FONT_LINES[name.trim().toLowerCase()]).find(Boolean);
  if (font) lines.push(font);
  return lines;
}
