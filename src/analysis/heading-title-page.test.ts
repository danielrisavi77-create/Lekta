import { describe, expect, it } from 'vitest';
import { confidentTitlePageIndices } from '../shared/cover-section';
import { detectHeadingStructure, type HeadingStructureParagraph } from './heading-structure';

/** Naslov rada na naslovnici (velika slova, podebljano, veci font) nije poglavlje i ne smije postati Heading 1. */
const par = (index: number, text: string, naslov = false, extra: Record<string, unknown> = {}) => ({
  index, text, headingLevel: null, runs: [{ text, bold: naslov, size: naslov ? 14 : 11 }], pProps: { align: naslov ? 'center' : null }, ...extra,
}) as unknown as HeadingStructureParagraph;
const TIJELO = 'Ovo je obican odlomak tijela rada koji je dovoljno dug da odredi osnovnu velicinu teksta u dokumentu. '.repeat(4);
const rad = [
  par(1, 'Sveučilište u Zagrebu'), par(2, 'Pravni fakultet'), par(3, 'Ivan Ogledni'), par(4, 'POLITIČKO SUDJELOVANJE MLADIH', true),
  par(5, 'DIPLOMSKI RAD', true), par(6, 'Mentor: prof. dr. sc. Ana Ogledna'), par(7, 'Zagreb, 2026.', false, { pageEnd: true }),
  par(8, 'UVOD', true), par(9, TIJELO), par(10, 'ZAKLJUČAK', true), par(11, TIJELO),
];
const tekstovi = (titlePage: number[]) => detectHeadingStructure(rad, {}, new Set(titlePage)).candidates.map((c) => c.text);

describe('naslovnica i kandidati za naslov', () => {
  it('naslov rada nije kandidat, poglavlja ostaju', () => {
    expect(tekstovi([])).toContain('POLITIČKO SUDJELOVANJE MLADIH');
    expect(confidentTitlePageIndices(rad)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(tekstovi(confidentTitlePageIndices(rad))).toEqual(['UVOD', 'ZAKLJUČAK']);
  });

  it('rad bez naslovnice: nista se ne izuzima', () => {
    expect(confidentTitlePageIndices(rad.slice(7))).toEqual([]);
  });
});
