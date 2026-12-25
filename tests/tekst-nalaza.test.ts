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
import { describeNumericConflict } from '../src/audits/numeric-consistency-labels';
import { grammarLint } from '../src/audits/grammar-hr';
import { withElementMentions, wholeWorkDoc } from '../src/analysis/whole-work';
import { analyzeSectionStructure } from '../src/analysis/section-structure';
import { buildLegalCitationEngine } from '../src/citations/legal-citation';
import { parseXml } from '../src/docx/parser';
import { suggestTool } from '../src/ui/tool-suggestions';
import { buildDocx } from './helpers/docx-builder';
import { buildComposedProfile, departmentCases } from './helpers/conformance';
import { kvaroviTekstaNalaza, viOblici } from './helpers/hr-tekst-nalaza';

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

describe('mnozina u pravnom motoru i sekcijama', () => {
  const pravni = (tekstovi: string[]) => {
    const { checks } = buildLegalCitationEngine(tekstovi.map((text, i) => ({ id: i + 1, text })), [], []);
    return (id: string): string => checks.find((c: any) => c.id === id)!.detail;
  };
  const ponovi = (n: number, text: string) => Array.from({ length: n }, () => text);
  const KNJIGA = 'Barbić, Jakša, Pravo društava, Organizator, Zagreb, 2010., str. 15.';

  it.each([
    [1, '1 numerirana Word fusnota'], [2, '2 numerirane Word fusnote'], [5, '5 numeriranih Word fusnota'],
    [11, '11 numeriranih Word fusnota'], [21, '21 numerirana Word fusnota'], [22, '22 numerirane Word fusnote'],
  ])('fusnote, %i', (n, tekst) => {
    expect(pravni(ponovi(n, KNJIGA))('legal.footnotes-present')).toBe(tekst);
  });

  it.each([
    [0, 'navoda ima', 'navoda slijedi'], [1, 'navod ima', 'navod slijedi'], [2, 'navoda imaju', 'navoda slijede'],
    [5, 'navoda ima', 'navoda slijedi'], [11, 'navoda ima', 'navoda slijedi'], [21, 'navod ima', 'navod slijedi'],
    [22, 'navoda imaju', 'navoda slijede'],
  ])('op. cit. i Ibid., %i', (n, opCit, ibid) => {
    expect(pravni([KNJIGA, ...ponovi(n, 'Barbić, op. cit. u bilj. 1, str. 20.')])('legal.opcit')).toBe(`${n} op. cit. ${opCit} razrješivu poveznicu`);
    expect(pravni([KNJIGA, ...ponovi(n, 'Ibid., str. 20.')])('legal.ibid')).toBe(`${n} Ibid. ${ibid} razrješivu prethodnu bilješku`);
  });

  it.each([
    [1, '1 uporaba kratice id. slijedi', '1 pravni akt'], [2, '2 uporabe kratice id. slijede', '2 pravna akta'],
    [5, '5 uporaba kratice id. slijedi', '5 pravnih akata'], [11, '11 uporaba kratice id. slijedi', '11 pravnih akata'],
    [21, '21 uporaba kratice id. slijedi', '21 pravni akt'], [22, '22 uporabe kratice id. slijede', '22 pravna akta'],
  ])('kratica id. i pravni akti, %i', (n, id, akti) => {
    expect(pravni(ponovi(n, `${KNJIGA.slice(0, -1)}; id., Pravo grupa, Zagreb, 2012., str. 3.`))('legal.id-abbrev')).toBe(`${id} već navedenog autora`);
    const zakon = 'Zakon o radu (dalje u tekstu: ZR), Narodne novine, br. 93/14.';
    expect(pravni(ponovi(n, zakon))('legal.act-abbrev')).toContain(`${akti} · `);
  });

  it.each([
    [2, '2 postojeće sekcije zahtijevaju'], [5, '5 postojećih sekcija zahtijeva'], [11, '11 postojećih sekcija zahtijeva'],
    [21, '21 postojeća sekcija zahtijeva'], [22, '22 postojeće sekcije zahtijevaju'],
  ])('sekcije, %i', (n, tekst) => {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const odlomci = '<w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:t>Tekst</w:t></w:r></w:p>'.repeat(n - 1);
    const { warnings } = analyzeSectionStructure({ document: parseXml(`<w:document xmlns:w="${W}"><w:body>${odlomci}<w:sectPr/></w:body></w:document>`, 'sekcije') });
    expect(warnings[0]).toBe(`${tekst} provjeru redoslijeda i nasljeđivanja.`);
  });
});

describe('opseg u autorskim karticama: podrijetlo raspona', () => {
  const naslov = async (profileId: string, workType: string, departmentId?: string) => {
    const profile = buildComposedProfile({ id: profileId, profileId, workType, departmentId });
    const file = new File([buildDocx({ paragraphs: [{ text: 'Uvod' }, { text: 'Kratak rad.' }] }) as BlobPart], 'rad.docx');
    const r = await analyzeFixture(file, { profileId, profile, settings: { workType } });
    return r.checks.find((c: any) => c.id === 'scope.cards').issue.title;
  };

  it.each(['kbfdj-diplomski', 'unizd-klasicna-filologija-diplomski', 'unizd-germanistika-diplomski', 'unizd-sociologija-diplomski',
    'bak-diplomski', 'adu-snimanje-diplomski', 'adu-montaza-diplomski', 'apuri-diplomski'])('%s nije katedarski', async (id) => {
    expect(await naslov(id, 'graduate')).toBe('Opseg je izvan propisanog raspona');
  });

  it('katedarski ostaje samo kad raspon propisuje odabrana katedra', async () => {
    const katedra = departmentCases().find((c) => c.departmentId === 'trgovacko-pravo')!;
    expect(await naslov(katedra.profileId, katedra.workType, katedra.departmentId)).toBe('Informativno: Opseg je izvan katedarskog raspona');
  });
});

describe('nalaz studentu govori "ti"', () => {
  it('brojcana dosljednost, natpisi i gramatika', () => {
    const par = (id: string, unit = '') => describeNumericConflict({
      id: `${id}|x`, study: true, subject: '', unit, values: ['120', '95'],
      occurrences: [{ value: '120', paragraphIndex: 3 }, { value: '95', paragraphIndex: 8 }],
    } as any)!.message;
    const doc = wholeWorkDoc([
      { index: 1, text: 'Uvod', headingLevel: 1 }, { index: 2, text: 'Tablica 1. Prvi prikaz' }, { index: 3, text: 'Tekst.' }, { index: 4, text: 'Tablica 3. Drugi prikaz' },
    ]);
    const natpisi = withElementMentions([], doc, [], null).map((f) => f.message);
    expect(natpisi.length).toBeGreaterThan(1);
    const gramatika = grammarLint([
      'Mi bi mogli reći više.', 'Bilo je otprilike oko sto ljudi, oko cca deset, čak štoviše i više.', 'Pisano je od strane komisije po pitanju novca bez da se zna, iz razloga što kasni.',
      'To je za očekivati, za pretpostaviti, za primijetiti, za napomenuti, za vidjeti i za zaključiti.', 'Velik je impakt mjera.',
    ]).map((f) => f.suggestion);
    expect(gramatika.length).toBeGreaterThan(8);
    const poruke = [...['uzorak', 'intervju', 'razdoblje', 'udio', 'spol'].map((id) => par(id)), par('spol', '%'), ...natpisi, ...gramatika];
    expect(viOblici(poruke)).toEqual([]);
    expect(poruke.filter((p) => /Provjeri /.test(p)).length).toBeGreaterThanOrEqual(6 + natpisi.length);
  });

  it('negativna kontrola: hvata "vi", ne dira imenice, veznike ni navedene primjere', () => {
    const krivo = ['Provjerite brojeve.', 'zadržite jedan izraz', 'govorite li o sebi', 'koristite „jer”'];
    expect(viOblici(krivo)).toEqual(krivo);
    expect(viOblici(['Provjeri brojeve.', 'Različite brojke.', 'umjesto „izvinite” piši „ispričajte se”', 'različite'])).toEqual([]);
  });
});

describe('gard: broj i imenica u tekstovima nalaza', () => {
  it('zatecene golden snimke su ciste', () => {
    for (const ime of ['docx-golden', 'synthetic-golden']) {
      const snimka = readFileSync(new URL(`./__snapshots__/${ime}.test.ts.snap`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      const tekstovi = [...snimka.matchAll(/"detail": "((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
      expect(tekstovi.length).toBeGreaterThan(50);
      // Tekst koji ulazi u nalaz dio je kljuca spremljene odluke (src/ui/finding-decisions.ts), pa se ne mijenja usput.
      const nasi = tekstovi.filter((t) => !/ izvora iz fusnota bez podudaranja/.test(t));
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
