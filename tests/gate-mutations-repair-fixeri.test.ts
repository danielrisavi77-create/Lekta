// @vitest-environment node
/**
 * Mutacije gardova iz audita placenog popravka (2026-12-09): sufiksi literature, brana naslova nad
 * literaturom i sadrzajem, polozaj umetnutog obveznog dijela, red w:pPr u odlomku naslova.
 *
 * Kopija izvora s jednom izmjenom zivi u privremenom direktoriju (`tests/helpers/source-mutant.ts`);
 * helper vrti stvarne scenarije nad kopijom. Svaki mutant vraca jedan uvjet u stanje prije
 * popravka i mora proizvesti TOCAN popis problema.
 */
import { describe, expect, it } from 'vitest';
import { detectHeadingStructure } from '../src/analysis/heading-structure';
import { bibliographyRepairFixer } from '../src/repair/bibliography-repair-fixer';
import { requiredSectionFixer } from '../src/repair/required-section-fixer';
import { bibliographySuffixProblems } from './helpers/repair-bibliography-suffix';
import { headingGuardProblems } from './helpers/repair-heading-guard';
import { requiredSectionOrderProblems } from './helpers/repair-required-section-order';
import { once, withMutants } from './helpers/source-mutant';

type Mutate = (src: string) => string;
const same: Mutate = (s) => s;

const BIB = 'src/repair/bibliography-repair-fixer.ts';
const HS = 'src/analysis/heading-structure.ts';
const GUARD = 'src/repair/heading-style-fixer-guard.ts';
const CHAPTERS = 'src/analysis/chapter-sequence.ts';
const RS = 'src/repair/required-section-fixer.ts';

const bib = (mutate: Mutate) =>
  withMutants([{ relative: BIB, mutate }], (mod) => bibliographySuffixProblems(mod.bibliographyRepairFixer));
const heading = (mutate: Mutate) =>
  withMutants([{ relative: HS }, { relative: GUARD, mutate }], (mod) => headingGuardProblems(mod.detectHeadingStructure));
const questionnaire = (mutate: Mutate) =>
  withMutants([{ relative: HS }, { relative: CHAPTERS, mutate }], (mod) => headingGuardProblems(mod.detectHeadingStructure));
const order = (mutate: Mutate) =>
  withMutants([{ relative: RS, mutate }], (mod) => requiredSectionOrderProblems(mod.requiredSectionFixer));

describe('mutacije: sufiksi a/b/c u bibliography-repair-fixer', () => {
  it('baseline: stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(bibliographySuffixProblems(bibliographyRepairFixer)).toEqual([]);
    expect(await bib(same)).toEqual([]);
  }, 60_000);

  it('MUTANT "samotni zapis": sufiks i kad u grupi ostane jedan zapis', async () => {
    expect(await bib((s) => once(s, 'members.length < 2 || ', ''))).toEqual([
      'S7 duplikat uklonjen, ostaje jedan zapis, bez citata: ocekivano ["Uvod bez citata.","Literatura","Antić, A. (2020). Naslov."], dobiveno ["Uvod bez citata.","Literatura","Antić, A. (2020a). Naslov."]',
    ]);
  }, 60_000);

  it('MUTANT "citat se ne gleda": sufiks i kad tekst citira autora i godinu', async () => {
    expect(await bib((s) => once(s, ' || citedOutsideBibliography(outsideTexts, surname, year)', ''))).toEqual([
      'S2 dva zapisa, citat u tekstu: ocekivano ["Kako navodi (Antić, 2021), tako je.","Literatura","Antić, A. (2021). Prvi naslov.","Antić, A. (2021). Drugi naslov."], dobiveno ["Kako navodi (Antić, 2021), tako je.","Literatura","Antić, A. (2021a). Prvi naslov.","Antić, A. (2021b). Drugi naslov."]',
    ]);
  }, 60_000);

  it('MUTANT "prva godina": sufiks uz prvu godinu u odlomku, ne uz godinu izdanja', async () => {
    expect(await bib((s) => once(s, '  const at = publicationYearOffset(text);\n', '  const at = text.search(/\\b(?:18|19|20)\\d{2}(?![a-z])/i); if (at < 0) return text;\n'))).toEqual([
      'S3 godina iz naslova ispred godine izdanja, bez citata: ocekivano ["Uvod bez citata.","Literatura","Antić, Ana. Rat 1991. Zagreb: Školska knjiga, 2021a.","Antić, Ana. Mir. Zagreb: Školska knjiga, 2021b."], dobiveno ["Uvod bez citata.","Literatura","Antić, Ana. Rat 1991a. Zagreb: Školska knjiga, 2021.","Antić, Ana. Mir. Zagreb: Školska knjiga, 2021b."]',
    ]);
  }, 60_000);

  it('MUTANT "slovo iz zahtjeva": uklonjeni duplikat ostavlja rupu u slovima', async () => {
    expect(await bib((s) => once(s, 'const suffix = plan.letters.get(id);', 'const suffix = plan.letters.has(id) ? params.suffixes?.find((x) => x.entryId === id)?.suffix : undefined;'))).toEqual([
      'S4 tri zapisa, srednji je duplikat, bez citata: ocekivano ["Uvod bez citata.","Literatura","Babić, B. (2019a). Alfa.","Babić, B. (2019b). Beta."], dobiveno ["Uvod bez citata.","Literatura","Babić, B. (2019a). Alfa.","Babić, B. (2019c). Beta."]',
    ]);
  }, 60_000);

  it('MUTANT "djelomicna grupa": clan bez sigurnog bloka ne obara grupu', async () => {
    expect(await bib((s) => once(s, ' || members.some((member) => !member.ok)', ''))).toEqual([
      'S5 jedan clan grupe ima dva <w:t>, bez citata: ocekivano ["Uvod bez citata.","Literatura","Bagić, Dragan (2011) Prvi naslov. Zagreb: FPZG.","Bagić, Dragan (2011) Drugi naslov. Zagreb: FPZG."], dobiveno ["Uvod bez citata.","Literatura","Bagić, Dragan (2011a) Prvi naslov. Zagreb: FPZG.","Bagić, Dragan (2011) Drugi naslov. Zagreb: FPZG."]',
    ]);
  }, 60_000);
});

describe('mutacije: brana kandidata naslova (heading-style-fixer-guard)', () => {
  it('baseline: stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(headingGuardProblems(detectHeadingStructure)).toEqual([]);
    expect(await heading(same)).toEqual([]);
  }, 60_000);

  it('MUTANT "odjeljak literature": brana ne prepoznaje odjeljak literature', async () => {
    expect(await heading((s) => once(s, '  const rejected = bibliographySectionIndices(paragraphs);\n', '  const rejected = new Set<number>();\n'))).toEqual([
      'effectus: literatura s Heading stilom: ocekivano [], dobiveno ["8 7. Hrvatska enciklopedija mrezno izdanje"]',
    ]);
  }, 60_000);

  it('MUTANT "oblik zapisa": zapis "N. Prezime, Ime." izvan literature prolazi', async () => {
    expect(await heading((s) => once(s, 'if (looksLikeAuthorFirstEntry(text) || YEAR_PREFIX.test(text))', 'if (YEAR_PREFIX.test(text))'))).toEqual([
      'zapis "Prezime, Ime." pod naslovom koji nije prepoznat kao literatura: ocekivano ["1 1. Uvod"], dobiveno ["1 1. Uvod","4 2. Bariše, Nikola. Financijsko izvješćivanje i povjerenje tržišta. Zagreb: Naklada Kolarić, 2019."]',
    ]);
  }, 60_000);

  it('MUTANT "rucni sadrzaj": stavka sadrzaja s brojem stranice prolazi', async () => {
    expect(await heading((s) => once(s, '    if (tail && texts.has(headingKey(tail[1]))) out.add(paragraph.index);\n', ''))).toEqual([
      'rucni sadrzaj nakon prvog prolaza (tabulator je razmak): ocekivano [], dobiveno ["6 2.1. Pojmovni okvir 9"]',
    ]);
  }, 60_000);

  it('MUTANT "vodilica": stavka s vodilicom od tocaka prolazi', async () => {
    expect(await heading((s) => once(s, '    if (hasTocLeader(text)) { out.add(paragraph.index); continue; }\n', ''))).toEqual([
      'vodilice od tocaka i godina kao broj: ocekivano ["4 2. Agenda 2030"], dobiveno ["1 1. UVOD..............................................................","2 2.1. Naslov ……………………………………………..3","4 2. Agenda 2030"]',
    ]);
  }, 60_000);

  it('MUTANT "godina kao broj": odlomak koji pocinje godinom prolazi', async () => {
    expect(await heading((s) => once(s, 'if (looksLikeAuthorFirstEntry(text) || YEAR_PREFIX.test(text))', 'if (looksLikeAuthorFirstEntry(text))'))).toEqual([
      'vodilice od tocaka i godina kao broj: ocekivano ["4 2. Agenda 2030"], dobiveno ["3 1995. Acta Theriologica, 44, 67-75.","4 2. Agenda 2030"]',
    ]);
  }, 60_000);

  it('MUTANT "niz stavki": rucni sadrzaj odvojen od naslova Sadrzaj prolazi', async () => {
    expect(await heading((s) => once(s, '  for (const index of tocRunIndices(paragraphs)) out.add(index);\n', ''))).toEqual([
      'rucni sadrzaj odvojen od naslova Sadrzaj: ocekivano ["11 2. Agenda 2030","13 3. Strategija 2050"], dobiveno ["7 2.1. Metode 7","8 3. Zakljucak 21","11 2. Agenda 2030","13 3. Strategija 2050"]',
    ]);
  }, 60_000);

  it('MUTANT "upitnik": pitanja upitnika prolaze kao naslovi', async () => {
    expect(await questionnaire(same)).toEqual([]);
    expect(await questionnaire((s) => once(s, 'const skip = questionnaireRows(rows);', 'const skip = new Set<number>();'))).toEqual([
      'pitanja i rasponi odgovora u upitniku: ocekivano ["8 2.1. Upute za ispunjavanje","10 1. Postupak"], dobiveno ["3 1. Spol","5 2. Udaljenost od knjiznice","6 150 – 300 km","7 1.100 – 1.200 km","8 2.1. Upute za ispunjavanje","10 1. Postupak"]',
      'upitnik naveden u rucnom sadrzaju prije poglavlja: ocekivano ["2 1. Uvod","4 2. Metoda"], dobiveno ["2 1. Uvod","4 2. Metoda","7 1. Spol"]',
      'upitnik ponovljen u popisu priloga na kraju rada: ocekivano [], dobiveno ["2 1. Spol"]',
    ]);
  }, 60_000);

  it('MUTANT "raspon odgovora": ponudeni raspon prolazi kao naslov', async () => {
    expect(await questionnaire((s) => once(s, ' || ANSWER_RANGE.test(t)', ''))).toEqual([
      'pitanja i rasponi odgovora u upitniku: ocekivano ["8 2.1. Upute za ispunjavanje","10 1. Postupak"], dobiveno ["6 150 – 300 km","7 1.100 – 1.200 km","8 2.1. Upute za ispunjavanje","10 1. Postupak"]',
    ]);
  }, 60_000);

  it('MUTANT "redak sadrzaja": upitnik iz sadrzaja sakrije poglavlja', async () => {
    expect(await questionnaire((s) => once(s, 'open = !listed && ', 'open = '))).toEqual([
      'upitnik naveden u rucnom sadrzaju prije poglavlja: ocekivano ["2 1. Uvod","4 2. Metoda"], dobiveno []',
    ]);
  }, 60_000);

  it('MUTANT "popis priloga": popis na kraju rada ukloni zastitu upitnika', async () => {
    expect(await questionnaire((s) => once(s, ' && same < lastItem', ''))).toEqual([
      'upitnik ponovljen u popisu priloga na kraju rada: ocekivano [], dobiveno ["2 1. Spol"]',
    ]);
  }, 60_000);
});

describe('mutacije: polozaj umetnutog obveznog dijela (required-section-fixer)', () => {
  it('baseline: stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(requiredSectionOrderProblems(requiredSectionFixer)).toEqual([]);
    expect(await order(same)).toEqual([]);
  }, 60_000);

  it('MUTANT "odmah iza naslova": sidro naslov umece izmedu naslova i tijela', async () => {
    expect(await order((s) => once(s, ': isHeadingRange(target.range.xml) ? endOfSectionOffset(parts.documentXml, ranges, target.range) : target.range.end,', ': target.range.end,'))).toEqual([
      'sidro je naslov sazetka, polozaj after: ocekivano ["Sazetak","Tijelo sazetka.","Ključne riječi","1. Uvod","Tijelo uvoda."], dobiveno ["Sazetak","Ključne riječi","Tijelo sazetka.","1. Uvod","Tijelo uvoda."]',
      'sidro je zadnji naslov, polozaj after: ocekivano ["1. Uvod","Tijelo uvoda.","Abstract","Abstract body.","Keywords"], dobiveno ["1. Uvod","Tijelo uvoda.","Abstract","Keywords","Abstract body."]',
    ]);
  }, 60_000);

  it('MUTANT "obrnut redoslijed": dva dijela na istom sidru zamijene mjesta', async () => {
    expect(await order((s) => once(s, 'b.offset - a.offset || b.order - a.order', 'b.offset - a.offset || a.order - b.order'))).toEqual([
      'dva dijela na istom sidru before: ocekivano ["sažetak / abstract","ključne riječi / keywords","Uvod","Tijelo uvoda."], dobiveno ["ključne riječi / keywords","sažetak / abstract","Uvod","Tijelo uvoda."]',
    ]);
  }, 60_000);
});

describe('mutacije: w:pPr kao prvo dijete odlomka (heading-style-fixer, xml-patch)', () => {
  const DOC = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Uvod</w:t></w:r></w:p></w:body></w:document>';
  const patched = (mutate: Mutate) =>
    withMutants([{ relative: 'src/repair/xml-patch.ts', mutate }], (mod) => mod.patchHeadingParagraphs(DOC, [{ paragraphIndex: 1, level: 1 }]).xml as string);

  it('baseline: nemutirana kopija stavlja w:pPr ispred runa', async () => {
    expect(await patched(same)).toContain('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r>');
  }, 60_000);

  it('MUTANT "red svojstava": s CT_PPR_ORDER w:pPr zavrsava iza runa', async () => {
    expect(await patched((s) => once(s, "    ['w:pPr'],\n    ['w:rPr'],\n", '    CT_PPR_ORDER,\n    [\'w:rPr\'],\n'))).toContain('</w:r><w:pPr><w:pStyle w:val="Heading1"/></w:pPr></w:p>');
  }, 60_000);
});
