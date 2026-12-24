import { describe, expect, it } from 'vitest';
import { wrapManualToc } from './manual-toc';

const STYLES = '<w:styles><w:style w:type="paragraph" w:styleId="Naslov1"><w:name w:val="heading 1"/></w:style></w:styles>';
const p = (text: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const SADRZAJ = p('Sadržaj');
const rad = (stavke: string, naslovi = p('Uvod', 'Naslov1') + p('Tijelo') + p('2. Zaključak', 'Naslov1')) => `<w:body>${SADRZAJ}${stavke}${naslovi}</w:body>`;
const omotaj = (xml: string) => wrapManualToc(xml, STYLES, xml.indexOf(SADRZAJ) + SADRZAJ.length);
const tekst = (xml: string) => [...xml.matchAll(/<w:t\b[^>]*>([^<]*)</g)].map((m) => m[1]).join('|');

describe('wrapManualToc', () => {
  it('rucne stavke postaju rezultat zivog polja, a vidljivi tekst ostaje isti', () => {
    const xml = rad(p('1. Uvod ........ 3') + p('2. ZAKLJUČAK ........ 18'));
    const out = omotaj(xml);
    expect(out.status).toBe('wrapped');
    if (out.status !== 'wrapped') return;
    expect(tekst(out.xml)).toBe(tekst(xml));
    expect(out.xml).toMatch(/fldCharType="separate"\/><\/w:r><w:r><w:t>1\. Uvod/);
    expect(out.xml).toMatch(/18<\/w:t><\/w:r><w:r><w:fldChar w:fldCharType="end"\/><\/w:r><\/w:p><\/w:sdtContent><\/w:sdt>/);
  });

  it('zastarjela stavka se pretvara, a stavka ciji naslov nema stil zaustavlja pretvorbu', () => {
    expect(omotaj(rad(p('1. Uvod ........ 3') + p('2. Razrada ........ 9'))).status).toBe('wrapped');
    expect(omotaj(rad(p('1. Uvod ........ 3') + p('2. Metoda ........ 9'), p('Uvod', 'Naslov1') + p('2. Metoda'))).status).toBe('mismatch');
    expect(omotaj(rad(p('1. Uvod ........ 3') + p('2. Zaključak ........ 18'), p('Uvod') + p('Zaključak'))).status).toBe('mismatch');
  });

  it('bez rucnih stavki nema sto omotati', () => {
    expect(omotaj(rad('')).status).toBe('none');
  });
});
