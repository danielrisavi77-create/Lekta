// @vitest-environment node
/**
 * Sinteticki golden test pbf profila (Prehrambeno-biotehnoloski fakultet, diplomski).
 *
 * Gradi kontrolirani .docx s poznatim ishodom (Arial 11, prored 1,5, A4, Sadrzaj; predlozak PBF-a iz 2026.) i provjerava da auditi ispravno okidaju.
 * Citiranje harvard -> autor-godina. Margine i poravnanje su savjet bez bodova.
 *
 * Sinteticki dokument NIJE pravi rad ni izvor pravila; sluzi samo regresijskoj
 * provjeri parsera i audita (CLAUDE.md). Podupire fieldValidation.syntheticDocxAudits.
 */
import { describe, it, expect } from 'vitest';
import { expectNotPenalised } from "./helpers/check-status";
import { buildDocxFile, type ParaSpec, TOC_FIELD_PARA } from './helpers/docx-builder';
import { analyzeFixture } from '../src/analysis/golden-entry';

type Oblik = { font: string; sizePt: number };
const PREDLOZAK: Oblik = { font: 'Arial', sizePt: 11 };
const check = (r: any, title: string) => (r.checks || []).find((c: any) => c.title === title);
const headed = (text: string, o: Oblik): ParaSpec => ({ text, ...o, styleId: 'Heading1' });

function body(words: number, o: Oblik): ParaSpec[] {
  const sentence = 'Ovo je rečenica akademskog teksta koja nosi smislen sadržaj rada. ';
  const out: ParaSpec[] = [];
  for (let c = 0; c < words; c += 60) out.push({ text: sentence.repeat(6), ...o, jc: 'both', spacingLine: 360 });
  return out;
}

function rad(o: Oblik = PREDLOZAK): ParaSpec[] {
  return [
    headed('Sažetak', o),
    { text: 'Sažetak rada u jednom odlomku s ključnim spoznajama istraživanja.', ...o, jc: 'both', spacingLine: 360 },
    { text: 'Ključne riječi: prehrana, biotehnologija, analiza, metoda', ...o },
    headed('Sadržaj', o),
    TOC_FIELD_PARA,
    headed('1. Uvod', o),
    ...body(600, o),
    headed('2. Rasprava', o),
    ...body(1200, o),
    headed('3. Zaključak', o),
    ...body(300, o),
    headed('Literatura', o),
    { text: 'Prezime, I. (2021). Naslov knjige. Zagreb: Naklada.', ...o },
  ];
}

const M25 = { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 };

describe('pbf sinteticki golden: diplomski (harvard, prored 1,5, A4)', () => {
  it('uskladjeni rad prolazi font/velicinu/prored/A4/Sadrzaj', async () => {
    const file = buildDocxFile({ paragraphs: rad(), marginsCm: M25 }, 'pbf-dipl-ok.docx');
    const r: any = await analyzeFixture(file, { profileId: 'pbf-diplomski' });
    expectNotPenalised(check(r, 'Dominantni font'));
    expectNotPenalised(check(r, 'Veličina osnovnog teksta'));
    expectNotPenalised(check(r, 'Prored osnovnog teksta'));
    // pbf-diplomski ima i requireA4 i paperSizes:['A4'] (paper-size ruleEntry).
    expectNotPenalised(check(r, 'Format stranice (A4)'));
    expectNotPenalised(check(r, 'Sadržaj dokumenta'));
  });

  it.each<[string, Oblik]>([
    ['Dominantni font', { font: 'Times New Roman', sizePt: 11 }],
    ['Veličina osnovnog teksta', { font: 'Arial', sizePt: 12 }],
  ])('%s: rad po ukinutim uputama iz 2018. gubi bodove', async (naslov, oblik) => {
    const r: any = await analyzeFixture(buildDocxFile({ paragraphs: rad(oblik), marginsCm: M25 }, 'pbf-dipl-2018.docx'), { profileId: 'pbf-diplomski' });
    const c = check(r, naslov);
    expect(c.earned).toBeLessThan(c.max);
  });
});
