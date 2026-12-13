// @vitest-environment node
/**
 * Sinteticki golden za umjetnicke/projektne fakultete: alu (Akademija likovnih umjetnosti)
 * i arh (Arhitektonski fakultet).
 *
 * Ovi diplomski radovi su umjetnicki/projektni (portfolio, projekt), a sluzbeni izvori
 * NE propisuju faculty-wide tehnicko oblikovanje (font/velicina/prored/margine), pa su te
 * provjere iskljucene (informativne). Test dokazuje da profili ne pucaju na stvarnom docx-u
 * (ranije: profile.font.some / profile.margins[side] nad praznim pravilima) i da se scored
 * dio (Sadrzaj kod arh; format kod arh-doktorski koji nasljedjuje DR.SC.-08) ispravno okida.
 *
 * Sinteticki dokument NIJE pravi rad ni izvor pravila (CLAUDE.md).
 */
import { describe, it, expect } from 'vitest';
import { expectNotPenalised } from "./helpers/check-status";
import { buildDocxFile, type ParaSpec, TOC_FIELD_PARA } from './helpers/docx-builder';
import { buildComposedProfile } from './helpers/conformance';
import { analyzeFixture } from '../src/analysis/golden-entry';

const TNR = 'Times New Roman';
const check = (r: any, title: string) => (r.checks || []).find((c: any) => c.title === title);
const headed = (t: string): ParaSpec => ({ text: t, font: TNR, sizePt: 12, styleId: 'Heading1' });
function body(n: number): ParaSpec[] {
  const s = 'Ovo je rečenica akademskog teksta koja nosi smislen sadržaj rada. ';
  const out: ParaSpec[] = [];
  for (let c = 0; c < n; c += 60) out.push({ text: s.repeat(6), font: TNR, sizePt: 12, jc: 'both', spacingLine: 360 });
  return out;
}
function doc(): ParaSpec[] {
  return [headed('Sadržaj'), TOC_FIELD_PARA, headed('1. Uvod'), ...body(600), headed('2. Zaključak'), ...body(200), headed('Literatura'),
    { text: 'Prezime, I. (2021). Naslov. Zagreb.', font: TNR, sizePt: 12 }];
}
const M25 = { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 };

describe('alu/arh: profili ne pucaju na stvarnom docx-u (crash-fix)', () => {
  for (const id of ['alu-diplomski', 'alu-doktorski', 'arh-diplomski', 'dizajn-diplomski']) {
    it(`${id} se analizira bez pucanja i format je informativan`, async () => {
      const file = buildDocxFile({ paragraphs: doc(), marginsCm: M25 }, `${id}-ok.docx`);
      const r: any = await analyzeFixture(file, { profileId: id });
      expect(Array.isArray(r.checks)).toBe(true);
      // format iskljucen -> informativni pass (bez kaznjavanja)
      expectNotPenalised(check(r, 'Dominantni font'));
      expectNotPenalised(check(r, 'Margine dokumenta'));
    });
  }
  it('arh-diplomski: obvezan Sadrzaj se boduje i prolazi', async () => {
    const file = buildDocxFile({ paragraphs: doc(), marginsCm: M25 }, 'arh-dipl-ok.docx');
    const r: any = await analyzeFixture(file, { profileId: 'arh-diplomski' });
    expectNotPenalised(check(r, 'Sadržaj dokumenta'));
  });
});

describe('arh-doktorski: nasljeduje DR.SC.-08 (font/velicina/prored/A4 scored)', () => {
  it('uskladjeni rad prolazi font/velicinu/prored/A4', async () => {
    const file = buildDocxFile({ paragraphs: doc(), marginsCm: M25 }, 'arh-dok-ok.docx');
    const r: any = await analyzeFixture(file, { profileId: 'arh-doktorski' });
    expectNotPenalised(check(r, 'Dominantni font'));
    expectNotPenalised(check(r, 'Veličina osnovnog teksta'));
    expectNotPenalised(check(r, 'Prored osnovnog teksta'));
    expectNotPenalised(check(r, 'Format stranice A4'));
  });
});

describe('ARH, odvojene knjižice i izložbeni plakati', () => {
  it('sintetički popis A3 i A0 i dalje razlikuje dopušten i nedopušten format', async () => {
    const id = 'arh-diplomski';
    const base = buildComposedProfile({ id, profileId: id, workType: 'graduate' });
    const sample = { ...base, paperSizes: ['A3', 'A0'] };
    for (const [w, h, expected] of [[29.7, 42, 'pass'], [84.1, 118.8, 'pass'], [21, 29.7, 'warn']] as const) {
      const file = buildDocxFile({ paragraphs: doc(), marginsCm: M25, pageCm: { w, h } });
      const result = await analyzeFixture(file, { profileId: id, profile: sample });
      expect(result.checks.find(c => c.id === 'page.size.project')?.status).toBe(expected);
    }
  });
  it.each([{ w: 29.7, h: 42 }, { w: 21, h: 29.7 }])('ne boduje cijeli dokument kao plakat, širina $w', async pageCm => {
    const id = 'arh-diplomski';
    const profile = buildComposedProfile({ id, profileId: id, workType: 'graduate' });
    const file = buildDocxFile({ paragraphs: doc(), marginsCm: M25, pageCm });
    const result = await analyzeFixture(file, { profileId: id, profile });
    expect(result.checks.some(c => c.id?.startsWith('page.size.') && c.max > 0)).toBe(false);
    expect(result.details.manualChecks.join(' ')).toContain('A4 ili A3');
    expect(result.details.manualChecks.join(' ')).not.toContain('A0');
    expect(result.checks.find(c => c.id === 'toc.present')?.status).toBe('pass');
  });
});
