import { describe, expect, it } from 'vitest';
import { zipStore } from './helpers/docx-builder';
// @ts-expect-error alat je obican .mjs bez tipova
import { izPredloska } from '../discovery/svijet/predlozak.mjs';

const DUGO = 'Izmisljena recenica glavnog teksta. '.repeat(6);
const TOC = '<w:p><w:r><w:instrText> TOC \\o "1-3" </w:instrText></w:r></w:p>';
const MARGINE = '<w:sectPr><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1701"/></w:sectPr>';
const STILOVI = '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:sz w:val="24"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Tekst"><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:style>';
const word = (tijelo: string) => zipStore([['word/document.xml', tijelo], ['word/styles.xml', STILOVI], ['word/theme/theme1.xml', '<a:minorFont><a:latin typeface="Calibri"/></a:minorFont>']].map(([name, x]) => ({ name, data: new TextEncoder().encode(x) })));
const odlomak = (stil: string, tekst = DUGO) => `<w:p><w:pPr><w:pStyle w:val="${stil}"/></w:pPr><w:r><w:t>${tekst}</w:t></w:r></w:p>`;

describe('postavke Wordova predloska', () => {
  it('cita font iz teme, velicinu i prored kroz naslijedjene stilove te margine', () => {
    expect(izPredloska(word(TOC + odlomak('Tekst') + MARGINE))).toEqual({ font: ['Calibri'], velicina: 12, prored: 1.5, margine: { gore: 2.5, dolje: 2.5, lijevo: 3, desno: 2.5 } });
  });
  it('obrazac bez sadrzaja nije predlozak rada', () => {
    expect(izPredloska(word(odlomak('Tekst') + MARGINE))).toBeNull();
  });
  it('bez jasne vecine ili uz razlicite odjeljke ne pogadja', () => {
    expect(izPredloska(word(TOC + odlomak('Tekst') + odlomak('Normal') + MARGINE + MARGINE.replace('1701', '1417')))).toBeNull();
  });
});
