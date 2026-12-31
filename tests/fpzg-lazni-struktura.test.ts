// @vitest-environment node
/**
 * Lazni gubici bodova na radu koji doslovno slijedi FPZG upute:
 *  - "POPIS ILUSTRACIJA" s podnaslovima "Tablice" i "Slike" (Upute FPZG 2026., Slika 6),
 *  - mentor na unutarnjoj naslovnici, ne na koricama (Upute, Slike 3 i 4),
 *  - naslovne stranice doktorskog rada s marginama 3,0 cm (DR.08, "Naslovnica ima drugačije margine!").
 *
 * Uz svaku ispravku stoje susjedni oblici koji MORAJU ostati upozorenje: oni su i prije popravka
 * davali isti ishod, pa cuvaju da prepoznavanje ne postane labavo.
 */
import { describe, expect, it } from 'vitest';
import { buildDocxFile, type DocSpec, type ParaSpec } from './helpers/docx-builder';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import * as figures from '../src/analysis/figure-context';
import * as pages from '../src/analysis/inner-title-page';
import { evaluateMargins } from '../src/scoring/evaluate/margins';
import { once, withMutants } from './helpers/source-mutant';

const BREAK: ParaSpec = { text: '', raw: '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' };
const lines = (...texts: string[]): ParaSpec[] => texts.map((text) => ({ text, jc: 'center' as const }));
const body: ParaSpec[] = [{ text: 'Uvod', styleId: 'Heading1' }, ...Array.from({ length: 30 }, (_, i) => ({
  text: `Tijelo rada, odlomak ${i + 1}, opisuje politički proces. `.repeat(5), jc: 'both' as const,
}))];
const TABLE: ParaSpec = { text: '', raw: '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' };
const FIGURE: ParaSpec = { text: '', raw: '<w:p><w:r><w:drawing/></w:r></w:p>' };
const elements: ParaSpec[] = [{ text: 'Tablica 1: Odaziv' }, TABLE, { text: 'Izvor: autor' }, FIGURE, { text: 'Slika 1: Kretanje odaziva' }, { text: 'Izvor: autor' }];

const KORICE = lines('Sveučilište u Zagrebu', 'Fakultet političkih znanosti', 'Ana Anić', 'Odaziv na izbore', 'DIPLOMSKI RAD', 'Zagreb, 2026.');
const UNUTARNJA = lines('Sveučilište u Zagrebu', 'Fakultet političkih znanosti', 'Odaziv na izbore', 'DIPLOMSKI RAD', 'Mentorica: prof. dr. sc. Iva Ivić', 'Studentica: Ana Anić', 'Zagreb', 'lipanj, 2026.');

const analyze = async (paragraphs: ParaSpec[], profileId: string, extra: Partial<DocSpec> = {}): Promise<any> =>
  analyzeFixture(buildDocxFile({ paragraphs, ...extra } as DocSpec, 'rad.docx'), { profileId });
const outcome = async (id: string, ...args: Parameters<typeof analyze>): Promise<string> => {
  const check = (await analyze(...args)).checks.find((c: any) => c.id === id);
  return `${check?.status} ${check?.earned}/${check?.max}`;
};

describe('popis ilustracija', () => {
  const list = (...rows: string[]) => outcome('element.lists', [...KORICE, BREAK, ...rows.map((text) => ({ text })), BREAK, ...body, ...elements], 'fpzg-politologija-diplomski');

  it('jedan popis s podnaslovima Tablice i Slike pokriva obje vrste', async () => {
    expect(await list('POPIS ILUSTRACIJA', 'Tablice', 'Tablica 1: Odaziv\t3', '', 'Slike', 'Slika 1: Kretanje odaziva\t4')).toBe('pass 3/3');
    expect(await list('Popis ilustracija', 'Tablica 1: Odaziv ____ 3', 'Slika 1: Kretanje odaziva ____ 4')).toBe('pass 3/3');
  });

  it('naslov bez stavki, jedna vrsta ili stavke bez stranica ostaju upozorenje', async () => {
    expect(await list('Sažetak')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA', 'Tablice', 'Slike')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA', 'Tablice', 'Tablica 1: Odaziv\t3')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA', 'Tablica 1: Odaziv', 'Slika 1: Kretanje odaziva')).toBe('warn 1/3');
    expect(await list('Ilustracije', 'Tablica 1: Odaziv\t3', 'Slika 1: Kretanje odaziva\t4')).toBe('warn 1/3');
  });

  it('mutacije izvora ruše prepoznavanje ili negativnu kontrolu', async () => {
    const rows = (...texts: string[]) => texts.map((text) => ({ text }));
    const cases = [
      rows('POPIS ILUSTRACIJA', 'Tablice', 'Tablica 1: A\t3', 'Slike', 'Slika 1: B\t4'),
      rows('POPIS ILUSTRACIJA', 'Tablica 1: A', 'Slika 1: B'),
      rows('POPIS ILUSTRACIJA', 'Tablica 1: A\t3', 'Uvod', 'Slika 1: B\t4'),
      rows('Ilustracije', 'Tablica 1: A\t3'),
    ];
    const observe = (m: typeof figures) => cases.map((c) => m.illustrationListKinds(c));
    const clean = [{ tables: true, images: true }, { tables: false, images: false }, { tables: true, images: false }, { tables: false, images: false }];
    expect(observe(figures)).toEqual(clean);
    const run = (mutate: (s: string) => string) => withMutants([{ relative: 'src/analysis/figure-context.ts', mutate }], observe);
    expect(await run((s) => s)).toEqual(clean);
    expect(await run((s) => once(s, 'if(LIST_SUBHEAD.test(row)) continue;', ''))).not.toEqual(clean);
    expect(await run((s) => once(s, 'if(!LISTED_PAGE.test(row)) break;', ''))).not.toEqual(clean);
    expect(await run((s) => once(s, "if(!ILLUSTRATION_LIST.has(sectionName(p.text))) continue;", ''))).not.toEqual(clean);
  });
});

describe('mentor na unutarnjoj naslovnici', () => {
  const mentor = (...front: ParaSpec[]) => outcome('title.elements', [...front, BREAK, ...body], 'fpzg-politologija-diplomski');

  it('korice bez mentora i unutarnja naslovnica s mentorom nose pune bodove', async () => {
    expect(await mentor(...KORICE, BREAK, ...UNUTARNJA)).toBe('pass 4/4');
  });

  it('mentora nema, ili je spomenut samo u izjavi, zahvali ili tijelu', async () => {
    const bez = UNUTARNJA.filter((p) => !p.text.startsWith('Mentor'));
    expect(await mentor(...KORICE)).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, ...bez)).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, ...lines('IZJAVA O AUTORSTVU', 'Fakultet političkih znanosti', 'DIPLOMSKI RAD', 'Mentorica: Iva Ivić', 'Zagreb, 2026.'))).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, { text: 'Izjavljujem da sam diplomski rad predala mentorici i napisala samostalno.' }, ...lines('Fakultet političkih znanosti', 'Zagreb, 2026.'))).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, { text: 'Zahvala' }, { text: 'Hvala mentorici na pomoći.' })).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, ...lines('Mentorica: Iva Ivić'))).toBe('warn 3/4');
  });

  it('ostali elementi i dalje se traže na prvoj stranici', async () => {
    expect(await mentor(...KORICE.slice(2), BREAK, ...UNUTARNJA)).toBe('warn 2/4');
  });
});

describe('doktorske naslovne stranice s marginama 3,0 cm', () => {
  const hr = lines('Fakultet političkih znanosti', 'Ana Anić', 'Odaziv na izbore', 'DOKTORSKI RAD', 'Mentorica: Iva Ivić', 'Zagreb, 2026.');
  const en = lines('Faculty of Political Science', 'Ana Anić', 'Electoral turnout', 'DOCTORAL THESIS', 'Mentor: Iva Ivić', 'Zagreb, 2026');
  const all = (cm: number) => ({ top: cm, right: cm, bottom: cm, left: cm });
  const end = (cm: number, text = ''): ParaSpec => ({ text, section: { marginsCm: all(cm) } });
  const margins = (paragraphs: ParaSpec[], bodyCm = 2.5, id = 'fpzg-doktorski-politologija') => outcome('page.margins', [...paragraphs, ...body], id, { marginsCm: all(bodyCm) });

  it('profil nosi službene margine naslovnice', () => {
    expect(resolveProfile('fpzg-doktorski-politologija').coverMarginsCm).toEqual(all(3));
  });

  it('hrvatska i engleska naslovnica u vlastitom odjeljku nose pune bodove', async () => {
    expect(await margins([...hr, BREAK, ...en, end(3)])).toBe('pass 6/6');
    expect(await margins([...hr, end(3)])).toBe('pass 6/6');
    // Svaka naslovna stranica u vlastitom odjeljku, i četiri zaredom.
    expect(await margins([...hr, end(3), ...en, end(3), ...hr, end(3), ...en, end(3)])).toBe('pass 6/6');
    expect(await margins([...hr, end(3), ...en, end(3), ...body.slice(1, 8), end(3)])).toBe('fail 0/6');
  });

  it('tekst rada, zahvala ili krive margine u tom odjeljku i dalje gube bodove', async () => {
    expect(await margins([...hr, BREAK, ...en, end(3.5)])).toBe('fail 0/6');
    expect(await margins([...hr, BREAK, ...en, end(3)], 3)).toBe('fail 0/6');
    expect(await margins([...hr, BREAK, ...en, BREAK, ...body.slice(1, 6), end(3)])).toBe('fail 0/6');
    expect(await margins([...hr, BREAK, ...en, BREAK, { text: 'Zahvala' }, { text: 'Hvala svima.' }, end(3)])).toBe('fail 0/6');
    expect(await margins([...body.slice(1, 8), end(3)])).toBe('fail 0/6');
    // Profil bez službenih margina naslovnice ostaje kakav je bio.
    expect(await margins([...hr, BREAK, ...en, end(3)], 2.5, 'grf-doktorski')).toBe('fail 0/6');
  });

  it('mutacije izvora ruše granicu naslovnih stranica i izuzeće', async () => {
    const at = (specs: ParaSpec[]) => specs.map((p, i) => ({ index: i + 1, text: p.text, align: p.jc ?? null, pageBreakAfter: p === BREAK }));
    const docs = [[...hr, BREAK, ...en, BREAK, ...body], [...hr, BREAK, { text: 'Zahvala' }, ...en, BREAK, ...body], [...hr, BREAK, ...body, BREAK], [...hr, BREAK, ...lines('Zagreb, 2026.', 'Mentor: Iva'), BREAK, ...body]].map(at);
    const observe = (m: typeof pages) => docs.map((d) => m.titlePagesEnd(d));
    expect(observe(pages)).toEqual([14, 7, 7, 7]);
    const run = (mutate: (s: string) => string) => withMutants([{ relative: 'src/analysis/inner-title-page.ts', mutate }], observe);
    expect(await run((s) => s)).toEqual([14, 7, 7, 7]);
    expect(await run((s) => once(s, 'if (text.some(opensOtherPart)) return false;', ''))).not.toEqual([14, 7, 7, 7]);
    expect(await run((s) => once(s, 'text.some(isInstitution) && ', ''))).not.toEqual([14, 7, 7, 7]);

    const section = (cm: number, paragraphIndex: number, titlePages?: true) => ({ margins: all(cm), paragraphIndex, ...(titlePages ? { titlePages } : {}) }) as any;
    const profile = { margins: all(2.5), coverMarginsCm: all(3) };
    const score = (evaluate: typeof evaluateMargins) => [[section(3, 14, true), section(2.5, 90)], [section(3, 14), section(2.5, 90)], [section(3.5, 14, true), section(2.5, 90)]].map((s) => evaluate(s, profile, 0.05).check.earned);
    expect(score(evaluateMargins)).toEqual([6, 0, 0]);
    const runMargins = (mutate: (s: string) => string) => withMutants([{ relative: 'src/scoring/evaluate/margins.ts', mutate }], (m) => score(m.evaluateMargins));
    expect(await runMargins((s) => s)).toEqual([6, 0, 0]);
    expect(await runMargins((s) => once(s, 'sections[i].titlePages === true', 'true'))).not.toEqual([6, 0, 0]);
  });
});
