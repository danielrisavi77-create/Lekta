// @vitest-environment node
/** Tekst nalaza: hrvatska mnozina, decimalni zarez i opis koji ne ponavlja popis iz provjere. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { auditHeadingRules, evaluateZeroParagraphSpacing } from '../src/audits/structure';
import { registerLint } from '../src/audits/register';
import { evaluateEmptyParagraphs, evaluateHeadingHierarchy, evaluateScopePages } from '../src/scoring/evaluate/structure';
import { evaluateMargins } from '../src/scoring/evaluate/margins';
import { evaluateLinesPerPage } from '../src/scoring/lines-per-page';
import { suggestTool } from '../src/ui/tool-suggestions';
import { buildDocx } from './helpers/docx-builder';
import { kvaroviTekstaNalaza } from './helpers/hr-tekst-nalaza';

const analiziraj = async (tekstovi: string[]): Promise<any> => analyzeFixture(
  new File([buildDocx({ paragraphs: tekstovi.map((text) => ({ text })) }) as BlobPart], 'rad.docx'),
  { profileId: 'fpzg-politologija-diplomski' },
);
const tekstoviRezultata = (r: any): string[] => [...r.checks, ...r.issues].map((x: any) => String(x.detail));

describe('opis nalaza ne ponavlja popis iz provjere', () => {
  it('dijelovi koji nedostaju: provjera nabraja, nalaz upucuje i zadrzava isti alat', async () => {
    const r = await analiziraj(['Obican odlomak bez ijednog dijela rada.']);
    for (const id of ['structure.sections.basic', 'structure.sections.profile']) {
      const check = r.checks.find((c: any) => c.id === id);
      const popis = check.detail.replace('Nije prepoznato: ', '');
      expect(check.issue.detail).not.toContain(popis);
      expect(check.issue.detail).toContain('Lekta ih ne piše umjesto tebe.');
      expect(suggestTool(check.issue)?.label).toBe(suggestTool({ ...check.issue, detail: popis })?.label);
    }
  });

  it('margine: provjera mjeri, nalaz kaze sto profil ocekuje', () => {
    const margins = { top: 2, right: 2.5, bottom: 2.5, left: 2.5 };
    const out = evaluateMargins([{ paragraphIndex: null, margins }] as any,
      { margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 } }, 0.12);
    expect(out.check.detail).toBe('1. sekcija: gore 2,00 cm');
    expect(out.issues[0].detail).toBe('Profil očekuje: gore 2,5 cm, desno 2,5 cm, dolje 2,5 cm, lijevo 2,5 cm. Promijeni ih u postavkama stranice.');
  });

  it('opseg u stranicama: nalaz nije preslika provjere', () => {
    const [check] = evaluateScopePages({ counts: { storedPages: 90 } } as any, { pageMin: 30, pageMax: 50 });
    expect(check.issue.detail).not.toBe(check.detail.replace('Informativno: ne ulazi u službenu ocjenu. ', ''));
  });
});

describe('mnozina i decimalni zarez', () => {
  it('jedan izvor bez citatnice i jedan prepoznat naslov', async () => {
    const r = await analiziraj([
      'Uvod', 'Prema istrazivanju (Horvat, 2020) stanje je jasno.', 'Zaključak', 'Zakljucni tekst.', 'Literatura',
      'Horvat, I. (2020). Prva knjiga. Zagreb: Naklada.', 'Kovač, A. (2019). Druga knjiga. Zagreb: Naklada.',
    ]);
    const detail = (id: string) => r.checks.find((c: any) => c.id === id).detail;
    expect(detail('reference.uncited')).toBe('1 izvor bez pronađene citatnice');
    expect(detail('citation.recognized')).toBe('1 autor-godina zapis');
    expect(kvaroviTekstaNalaza(tekstoviRezultata(r))).toEqual([]);
  });

  it.each([
    [1, '1 naslov odstupa', '1 naslov nema'],
    [2, '2 od 2 naslova odstupaju', '2 naslova nemaju'],
    [5, '5 od 5 naslova odstupa', '5 naslova nema'],
  ])('naslovi, %i', (n, velicina, broj) => {
    const h = Array.from({ length: n as number }, (_, i) => ({ index: i + 1, headingLevel: 1, text: 'Naslov', pProps: {}, runs: [{ text: 'Naslov', size: 10 }] }));
    const [format, numbering] = auditHeadingRules(h, { size: 14, numberRequired: true });
    expect(format.detail).toContain(n === 1 ? '1 od 1 naslova odstupa' : velicina);
    expect(numbering.detail).toContain(broj);
  });

  it('ostali brojevi uz imenicu', () => {
    const [prazni] = evaluateEmptyParagraphs({ structure: { emptyParagraphs: 1 }, counts: { paragraphs: 50 } } as any);
    expect(prazni.detail).toContain('1 prazan odlomak (2%)');
    const [skok] = evaluateHeadingHierarchy({ structure: { headings: [{ level: 2, index: 1, excerpt: 'x' }] } } as any, {});
    expect(skok.detail).toBe('1 moguće preskakanje razine');
    const razmak = evaluateZeroParagraphSpacing({ knownCount: 1, badCount: 1, badSamples: [{ index: 3, before: 6.5, after: 0 }], badParagraphs: [3] }, 'Razmak');
    expect(razmak.detail).toBe('1 od 1 provjerljivog odlomka odstupa (100%)');
    expect(razmak.issue.detail).toBe('odlomak 3: prije 6,5 pt / poslije 0 pt');
    const redci = evaluateLinesPerPage({ size: 12, spacing: 2, font: 'Times New Roman',
      sections: [{ page: { w: 21, h: 29.7 }, margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 } }] }, { min: 30, max: 40 });
    expect(redci?.detail).toContain('Kapacitet 25 redaka');
    const [duga] = registerLint([`Ovo ${'vrlo '.repeat(60)}duga je.`]);
    expect(duga.suggestion).toBe('rečenica ima 63 riječi; razmisli o dijeljenju na kraće radi jasnoće');
  });
});

describe('gard: broj i imenica u tekstovima nalaza', () => {
  it('zatecene golden snimke su ciste', () => {
    for (const ime of ['docx-golden', 'synthetic-golden']) {
      const snimka = readFileSync(new URL(`./__snapshots__/${ime}.test.ts.snap`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      const tekstovi = [...snimka.matchAll(/"detail": "((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
      expect(tekstovi.length).toBeGreaterThan(50);
      // Dva teksta pravnog motora (src/citations) jos imaju krivu mnozinu; izvan su ovog zahvata.
      const nasi = tekstovi.filter((t) => !/ pravnih akata · | izvora iz fusnota bez podudaranja/.test(t));
      expect(kvaroviTekstaNalaza(nasi)).toEqual([]);
    }
  });

  it('negativna kontrola: hvata kvar, ne dira ispravne oblike', () => {
    const krivo = ['1 izvora bez pronađene citatnice', '1 prepoznatih zapisa', '21 mogućih nepotpunih zapisa', 'Uvod približno 10.5% teksta'];
    expect(kvaroviTekstaNalaza(krivo)).toEqual(krivo);
    expect(kvaroviTekstaNalaza([
      '1 izvor bez pronađene citatnice', '11 izvora bez citatnice', '1 od 1 naslova odstupa', '2 izvora', '10,5%',
      'odlomak 1: Prvih 1 izvora 3.5 cm', 'odjeljak 3.1 rada', '1,1 zapisa',
    ])).toEqual([]);
  });
});
