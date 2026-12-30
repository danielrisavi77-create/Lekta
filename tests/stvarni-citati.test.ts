// @vitest-environment node
/**
 * Lazni citatni nalazi nadeni na stvarnim radovima (2026-12-24). Svi primjeri su IZMISLJENI, istog oblika.
 * Svaka skupina ima pozitivan oblik i susjedne oblike koji se ne smiju promijeniti.
 */
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { hasAccessDate } from '../src/citations/access-date';
import { dodatniAliasi, drugiAutor } from '../src/citations/author-aliases';
import { extractCitationOccurrences, extractCitations, extractReferences, isIncompleteReference } from '../src/citations/author-year';
import type { Check } from '../src/scoring/checks';
import { body, heading, line } from './corpus/builder/baseline';
import { allConformanceCases, buildComposedProfile } from './helpers/conformance';
import { buildDocxFile } from './helpers/docx-builder';

const citati = (text: string) => extractCitations([{ text }], { puniDatumi: true }).map((c: any) => `${c.author} ${c.year}`);
const zapisi = (...lines: Array<string | { text: string; headingLevel: number }>) => extractReferences(
  [{ text: 'Literatura', headingLevel: 1 }, ...lines.map((x) => (typeof x === 'string' ? { text: x } : x))], 'hr').entries;

async function analiza(tekst: string[], literatura: string[]) {
  const c = allConformanceCases().find((x) => x.profileId === 'fpzg-politologija-diplomski')!;
  const profile = buildComposedProfile(c);
  const settings = { profileId: c.profileId, workType: c.workType, citationStyle: profile.recommendedCitation, language: 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {} };
  const file = buildDocxFile({ paragraphs: [heading('Uvod'), ...body(80), ...tekst.map((t) => line(t)), heading('Literatura'), ...literatura.map((t) => line(t))] });
  const result: any = await analyzeDocx(file, profile, settings, () => {});
  return (id: string) => (result.checks as Check[]).find((x) => x.id === id)!;
}

describe('1. glagolski oblici datuma pristupa', () => {
  const url = 'Kovač, A. (2015). Izvješće. Dostupno na https://primjer.hr/a.pdf';
  it.each(['Autor pristupio 14. veljače 2017.', 'autorica pristupila 5.11.2016.', 'Pristupili 03. ožujka 2018.', 'Pristup ostvaren: 26.7.2025.', 'Posjetila 1. lipnja 2020.'])('prihvaća "%s"', (x) => {
    expect(hasAccessDate(`${url}. ${x}`)).toBe(true);
  });
  it.each(['Autor pristupio', 'Hrvatska pristupila Uniji 2013.', 'Pristupio 31. veljače 2017.', 'Nepristupio 14. veljače 2017.'])('ne prihvaća "%s"', (x) => {
    expect(hasAccessDate(`${url}. ${x}`)).toBe(false);
  });
});

describe('2. brojčane citatnice', () => {
  const tri = ['[1] A. Kovač, Uvod u mreže, Zagreb: Primjer, 2010.', '[2] B. Marić, Osnove prototipa, Split: Ogled, 2012.', '[3] „Vodič za početnike“. Pristupljeno: 28. srpanj 2024. [Na internetu]. Dostupno na: https://primjer.hr/vodic'];
  it('prati broj kad je literatura označena s "[n]"', async () => {
    const check = await analiza(['Prototip je model [1], [2].', 'Isto vrijedi za mreže [1, 3].'], tri);
    expect(check('citation.author-year.missing-reference')).toMatchObject({ status: 'pass', earned: 10, max: 10 });
    expect(check('reference.uncited')).toMatchObject({ status: 'pass', earned: 7, max: 7 });
    expect(check('citation.recognized')).toMatchObject({ status: 'unmeasurable', max: 0 });
    expect(check('reference.completeness')).toMatchObject({ status: 'pass' });
  });
  it('stvarna rupa i dalje pada: broj bez zapisa i necitiran zapis', async () => {
    const check = await analiza(['Prototip je model [1], a mreža sustav [7].'], tri);
    expect(check('citation.author-year.missing-reference')).toMatchObject({ status: 'fail', earned: 8 });
    expect(check('citation.author-year.missing-reference').issue?.detail).toBe('[7]');
    expect(check('reference.uncited')).toMatchObject({ status: 'warn', earned: 5 });
  });
  it('bez pouzdane veze broja i zapisa nalaz je nemjerljiv', async () => {
    const check = await analiza(['Prototip je model [1], a mreža sustav [2].'], [tri[0], tri[2]]);
    for (const id of ['citation.author-year.missing-reference', 'reference.uncited']) expect(check(id)).toMatchObject({ status: 'unmeasurable', max: 0 });
  });
  it('autor-godina rad s uglatim zagradama ostaje na postojećoj provjeri', async () => {
    const check = await analiza(['Model je opisan (Kovač, 2010), a kasnije i drukčije (Marić, 2012) [1].'], ['Kovač, A. (2010). Uvod u mreže. Zagreb: Primjer.', 'Marić, B. (2012). Osnove prototipa. Split: Ogled.']);
    expect(check('citation.recognized')).toMatchObject({ status: 'pass', earned: 3 });
    expect(check('reference.uncited')).toMatchObject({ status: 'pass' });
  });
});

describe('3. "Prezime, Ime (godina)" u oznaci izvora', () => {
  it.each([
    ['Izvor: Kovačenko, Jurij (2015a). Nova politika kao strategija.', 'Kovačenko 2015a'],
    ['Izvor: Izradio autor, prema: Marić, Ana (2013). Teorija sukoba.', 'Marić 2013'],
    ['Kovač, Ivan i Marić, Ana (2012). Razumijevanje utjecaja.', 'Kovač 2012'],
  ])('%s', (text, ocekivano) => {
    expect(citati(text)).toEqual([ocekivano]);
    expect(extractCitationOccurrences([{ text }]).map((c) => `${c.author} ${c.year}`)).toEqual([ocekivano]);
  });
  it.each([
    ['Nadalje, Kovač (2019) tvrdi suprotno.', 'Kovač 2019'],
    ['Također, Marić (2022) napominje kako je to važno.', 'Marić 2022'],
    ['Prema: Kovač (2019) i drugima.', 'Kovač 2019'],
  ])('susjedni oblik ostaje: %s', (text, ocekivano) => expect(citati(text)).toEqual([ocekivano]));
});

describe('4. oblici imena za spajanje', () => {
  it('ime ispred prezimena, kratica i puni naziv', async () => {
    const check = await analiza(['Prvo (Kovač i Marić, 2008), zatim (ZPIR, 2014: 5), pa (US Department of Examples, 2007).'],
      ['Department of Examples (2007). A Strategy for Samples. Washington: Primjer.', 'Ivan Kovač and Ana S. Marić (2008). Pohod i budućnost. Zagreb: Primjer.', 'ZPIR - Zavod za primjere i razvoj (2014). Znanstveno pismo o istini. Zagreb: Primjer.']);
    expect(check('citation.author-year.missing-reference')).toMatchObject({ status: 'pass' });
    expect(check('reference.uncited')).toMatchObject({ status: 'pass' });
  });
  it('ne spaja ustanove po zadnjoj riječi ni citatnicu po prezimenu druge osobe', () => {
    expect(dodatniAliasi('Prva News', false)).toEqual([]);
    expect(dodatniAliasi('Ivan Kovač', true)).toEqual([]);
    expect(dodatniAliasi('Kovač, Ivan', false)).toEqual([]);
    expect(dodatniAliasi('UK Department of Examples', true)).toEqual([]);
  });
  it('isti prvi autor s drugim koautorom nije nerazlučen duplikat, isti koautor jest', () => {
    expect(drugiAutor('Kovač, T., i Marić, B. (2014). Analiza.')).toBe('marić');
    expect(drugiAutor('Kovač, Tin (2014). Rat i mir (Zagreb: Primjer).')).toBe('');
  });
});

describe('5. citatnica s punim datumom', () => {
  it.each([
    ['Struja je nestala (Prve Vijesti, 11.01.2017).', 'Prve Vijesti 2017'],
    ['Struja je nestala (Udruga Primjer, 11. siječnja 2017.).', 'Udruga Primjer 2017'],
    ['Struja je nestala (Prve Vijesti, May 2014).', 'Prve Vijesti 2014'],
  ])('%s', (text, ocekivano) => expect(citati(text)).toEqual([ocekivano]));
  it('mjesto i nadnevak nisu nalaz, a ustanova iz literature se spaja', async () => {
    const check = await analiza(['Struja je nestala (Prve Vijesti, 11.01.2017). Potpisano je (Ogledgrad, 5. svibnja 1991.).'], ['Prve Vijesti (2017). Nestanak struje. Zagreb: Primjer.']);
    expect(check('citation.recognized').detail).toMatch(/^1 autor-godina/);
    expect(check('citation.author-year.missing-reference')).toMatchObject({ status: 'pass' });
    expect(check('reference.uncited')).toMatchObject({ status: 'pass' });
  });
  it('bez izričitog izbora puni datum se ne vraća, a prezime May ostaje autor', () => {
    expect(extractCitations([{ text: 'Potpisano je (Ogledgrad, 5. svibnja 1991.).' }])).toEqual([]);
    expect(citati('Tako i drugi (May, 2015).')).toEqual(['May 2015']);
  });
});

describe('6. godina izdanja', () => {
  const jedan = (text: string) => { const [r] = zapisi(text); return [r.author, r.year, isIncompleteReference(r)]; };
  it('datum pristupa i URL putanja nisu godina izdanja', () => {
    expect(jedan('Kovač Van. Ravnoteža sustava kao preduvjet. Pristup ostvaren: 26.7.2025. https://primjer.hr/a')).toEqual(['Kovač Van', '', false]);
    expect(jedan('Kronologija primjera. Dostupno preko: http://primjer.hr/wp- content/uploads/2013/06/popis.pdf')).toEqual(['Kronologija primjera', '', true]);
    expect(jedan('[20] „Vrste obrazaca“. Pristupljeno: 22. kolovoz 2025. [Na internetu]. Dostupno na: https://primjer.hr/o')).toEqual(['Vrste obrazaca', '', false]);
    expect(jedan('Kovač, A. Vodič. Preuzeto s https://primjer.hr/2019/a dana 5. 11. 2025.')).toEqual(['Kovač', '', false]);
  });
  it('goli URL nije potpun zapis', () => {
    expect(jedan('3. https://primjer.hr/blog/2014/08/duga-putanja-do-clanka')).toEqual(['', '', true]);
    expect(jedan('4. https://primjer.hr/blog/duga-putanja Pristupljeno 1. 2. 2020.')).toEqual(['', '', true]);
  });
  it('stvarna godina izdanja ostaje', () => {
    expect(jedan('Kovač, A. (2015). Vodič. https://primjer.hr/2019/a. Pristupljeno 1. 2. 2020.')).toEqual(['Kovač', '2015', false]);
    expect(jedan('[2] A. Kovač, Vodič kroz primjere, Zagreb: Primjer, 2010.')).toEqual(['A. Kovač', '2010', false]);
    expect(jedan('Kovač, A. Pristup problemu 2011. Zagreb: Primjer.')).toEqual(['Kovač', '2011', false]);
  });
  it('ostatak datuma u novom odlomku nastavlja zapis', () => {
    const r = zapisi('Kovač, A. (2015). Vodič. https://primjer.hr/a. Autor pristupio', '07. ožujka 2018.', 'Marić, B. (2016). Ogled o primjerima. Zagreb: Primjer.');
    expect(r.map((x: any) => [x.author, x.year, x.ps.length])).toEqual([['Kovač', '2015', 2], ['Marić', '2016', 1]]);
  });
});

describe('7. podnaslovi unutar literature', () => {
  const a = 'Kovač, A. (2015). Vodič kroz primjere. Zagreb: Primjer.';
  const b = 'Marić, B. (2016). Ogled o primjerima. Zagreb: Primjer.';
  it.each(['Internet stranice', 'Internetski izvori', 'Knjige', 'Članci', '7.2. Mrežne stranice'])('"%s" ne prekida popis', (text) => {
    expect(zapisi(a, { text, headingLevel: 1 }, b).map((r) => r.author)).toEqual(['Kovač', 'Marić']);
  });
  it.each(['Popis ilustracija', 'Životopis', 'Knjige i njihova uloga u društvu'])('"%s" i dalje završava popis', (text) => {
    expect(zapisi(a, { text, headingLevel: 1 }, b).map((r) => r.author)).toEqual(['Kovač']);
  });
});

describe('8. godina u rečenici nije citatnica', () => {
  it.each([
    'Napad je uslijedio (primjerice, slučaj Ogledovo 1991. godine).',
    'Tekst je objavljen ranije (Kovačev zbornik običaja i zakona iz 1849.).',
    'Vojska je vježbala (kao što je vojna vježba Istok 2017 ).',
    'Nacrt je gotov (Report prepared for Workshop #5; Town, VA: The Example Foundation, January 2015).',
    'Roman „Dugi Ponor (1971)“ ima dva dijela.',
    'U razdoblju Listopad (2014) nije bilo promjena.',
  ])('%s', (text) => {
    expect(citati(text)).toEqual([]);
    expect(extractCitationOccurrences([{ text }])).toEqual([]);
  });
  it.each([
    ['Vidi (npr. Kovač 2017).', 'Kovač 2017'],
    ['Autorica „Kovač (2017) griješi“, kaže.', 'Kovač 2017'],
    ['Usporedi (Kovač, 1991; Marić, 2002).', 'Kovač 1991,Marić 2002'],
    ['Tako i (primjerice: Kovač, 2016: 172 i Marić, 2017: 66).', 'Kovač 2016,Marić 2017'],
  ])('prava citatnica ostaje: %s', (text, ocekivano) => expect(citati(text).join()).toBe(ocekivano));
});

it('dugi nizovi ne usporavaju prepoznavanje', () => {
  const t0 = performance.now();
  for (const niz of ['Prema: Kovač, Ivan i ', '[1, 2, ', '/2013', '/a', 'pristupljeno ', 'http://a/', '(Kovač, 5. svibnja ', '„Kovač ', 'Kovač; ']) {
    const text = niz.repeat(Math.ceil(40_000 / niz.length));
    extractCitations([{ text }], { puniDatumi: true });
    zapisi(text, `https://a.hr ${text}`);
    drugiAutor(text);
  }
  expect(performance.now() - t0).toBeLessThan(4000);
});

import { confirmedShortDative } from '../src/citations/author-year';
it('short dative requires a preposition, an independent citation and a unique same-year entry',()=>{
  const c={kind:'narrative',author:'Sovi',raw:'Sovi (2012)',year:'2012'};
  const ref={author:'Sova',year:'2012'};
  const t='Prema Sovi (2012) ...';
  expect(confirmedShortDative(c,t,[ref],[ref])).toBe(true);
  expect(confirmedShortDative(c,t,[],[ref])).toBe(false);
  expect(confirmedShortDative(c,t,[ref],[ref,ref])).toBe(false);
  expect(confirmedShortDative(c,t,[ref],[{...ref,year:'2011'}])).toBe(false);
  expect(confirmedShortDative(c,c.raw,[ref],[ref])).toBe(false);
});
