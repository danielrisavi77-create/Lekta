// @vitest-environment node
/** Sto obrazac naslovnice smije procitati uz oznaku, a sto ostavlja praznim: u sumnji upisuje korisnik. */
import { describe, expect, it } from 'vitest';
import { buildTitlePageRepairPlan, type TitlePageRepairPlan } from '../src/analysis/title-page-repair';
import { ensureTemplatesHeavy, findTitlePageTemplate } from '../src/title-pages/template-loader';
import { once, withMutants } from './helpers/source-mutant';

await ensureTemplatesHeavy();
const template = findTitlePageTemplate('fpzg', 'graduate');
type Build = typeof buildTitlePageRepairPlan;
/** Redak s `#` je naslov po stilu. */
const values = (front: string[], build: Build = buildTitlePageRepairPlan): TitlePageRepairPlan['values'] => {
  const paragraphs = [...front, '#1. UVOD'].map((line, i) => (
    { index: i + 1, text: line.replace(/^#/, ''), headingLevel: line.startsWith('#') ? 1 : null, pageEnd: i === front.length - 1, pProps: {}, runs: [] }));
  return build({ preview: { paragraphs }, documentStructure: {}, selection: {} }, { checkTitlePage: true }, template)!.values;
};
const TOP = ['Sveučilište u Zagrebu', 'Fakultet političkih znanosti'];
const TITLE = '#Ustav i praksa';
const END = 'Zagreb, 2026.';

const NOT_A_PERSON = [
  'Kolegij: Ustavno pravo', 'Povjerenstvo: Ivo Ivić, Eva Ević', 'Broj indeksa: 12345', 'Smjer: Međunarodni odnosi', 'Politologija', 'Ustavno pravo', 'Smjer Politologija',
  'Odsjek za povijest', 'Katedra za ustavno pravo', 'Diplomski rad', 'Fakultet političkih znanosti', '0123456789', 'Zagreb', 'Zagreb, 2026.', 'rujan 2026.', 'Akademska godina 2025./2026.',
  'prof. dr. sc.', 'USTAVNO SUDOVANJE', 'Ustavno sudovanje u praksi', '#Ustav Republike Hrvatske', 'Rad je izrađen na katedri.', '',
];
const PERSON = ['Ana Primjer', 'prof. dr. sc. Iva Uzorak', 'doc. dr. sc. Ana-Marija Uzorak Primjer', 'Ivo Čičak, univ. bacc. pol.', 'izv. prof. dr. sc. Šime Đurić'];
const LABELS: Array<[string, 'author' | 'mentor' | 'comentor', string[]]> = [
  ['Studentica', 'author', ['Mentor: Iva Druga']], ['Student', 'author', ['Mentor: Iva Druga']], ['Kandidatkinja', 'author', ['Mentor: Iva Druga']], ['Autor', 'author', ['Mentor: Iva Druga']], ['Ime i prezime studenta', 'author', ['Mentor: Iva Druga']],
  ['Mentor', 'mentor', ['Student: Ivo Drugi']], ['Mentorica', 'mentor', ['Student: Ivo Drugi']], ['Mentor rada', 'mentor', ['Student: Ivo Drugi']], ['Komentorica', 'comentor', ['Student: Ivo Drugi', 'Mentor: Iva Druga']],
];

describe.each(LABELS)('prazna oznaka "%s"', (label, key, others) => {
  const read = (next: string, colon: string, build?: Build) => values([...TOP, TITLE, ...others, label + colon, next, END].filter(Boolean), build)[key];

  it.each([':', ''])('dvotočka "%s": redak koji nije osoba ostavlja polje praznim', (colon) => {
    expect(NOT_A_PERSON.filter((next) => read(next, colon))).toEqual([]);
  });
  it.each([':', ''])('dvotočka "%s": ime iz sljedećeg retka se preuzima', (colon) => {
    const names = key === 'author' ? PERSON.filter((name) => !/prof|doc/.test(name)) : PERSON;
    expect(names.map((next) => read(next, colon))).toEqual(names.map((name) => (key === 'author' ? `${label}: ${name}` : name)));
  });
});

it.each<[string, string[], Partial<TitlePageRepairPlan['values']>]>([
  ['ime iznad oznake', ['Iva Uzorak', 'Mentorica', 'Ana Primjer', 'Studentica'], { author: '', mentor: '' }],
  ['ime iznad jedine oznake', ['Ana Primjer', 'Student', 'Mentor: Iva Uzorak'], { author: '', mentor: 'Iva Uzorak' }],
  ['oznaka s dvotočkom pa ime s oznakom ispod', ['Mentorica:', 'Ana Primjer', 'Studentica'], { author: '', mentor: '' }],
  ['oznake bez dvotočke iznad imena', ['Kandidat', 'Ana Primjer', 'Mentor', 'Iva Uzorak'], { author: 'Kandidat: Ana Primjer', mentor: 'Iva Uzorak' }],
  ['jedino ime uz mentora može biti student', ['Mentor:', 'Ana Primjer'], { author: '', mentor: '' }],
  ['ime iznad oznake, ispod praznog JMBAG-a', ['JMBAG:', 'Iva Uzorak', 'Mentorica', 'Ana Primjer'], { mentor: '' }],
  ['zvanje ispod oznake studenta', ['Studentica:', 'prof. dr. sc. Iva Uzorak'], { author: '' }],
  ['mentor rada', ['Student: Ana Primjer', 'Mentor rada: Iva Uzorak'], { mentor: 'Iva Uzorak', mentorLabel: 'Mentor rada' }],
  ['mentor i komentor zajedno', ['Student: Ana Primjer', 'Mentor i komentor: Iva Uzorak'], { mentor: '', comentor: '' }],
  ['ime i prezime mentora nije student', ['Ime i prezime mentora: Iva Uzorak'], { author: '', mentor: 'Iva Uzorak' }],
  ['dvije oznake u istom retku', ['Mentor: Iva Uzorak Student: Ana Primjer'], { author: '', mentor: '' }],
  ['velika slova', ['STUDENTICA:', 'ANA PRIMJER', 'MENTORICA:', 'IVA UZORAK'], { author: 'STUDENTICA: ANA PRIMJER', mentor: 'IVA UZORAK' }],
  ['JMBAG u sljedećem retku', ['JMBAG:', '0123456789'], { studentId: '0123456789' }],
  ['JMBAG bez broja', ['JMBAG:', 'Ana Primjer'], { studentId: '' }],
])('%s', (_name, lines, expected) => {
  expect(values([...TOP, TITLE, ...lines, END])).toMatchObject(expected);
});

it('naslov nepoznat: redak velikim slovima može biti naslov, ne ime', () => {
  expect(values([...TOP, 'STUDENTICA:', 'USTAVNO SUDOVANJE', END]).author).toBe('');
});

describe('akademska godina, mjesto i godina', () => {
  it.each(['#Školstvo u Hrvatskoj 1990./1991.', '#Studijski boravak 2015./2016.', '#Akademska godina 1990./1991. u Hrvatskoj', 'Školstvo u Hrvatskoj 1990./1991.', 'Studijski boravak 2015./2016.',
    'Studijska grupa 2020-2025', 'Akademska zajednica 1990.-1991.', '1990./1991.', 'Akademska godina 1990.-2000.', 'Godina upisa: 2020./2021.'])('"%s" nije akademska godina', (line) => {
    expect(values([...TOP, line, 'Diplomski rad', 'Student: Ana Primjer', END])).toMatchObject({ place: 'Zagreb', year: '2026' });
    expect(values([...TOP, line, 'Diplomski rad', 'Student: Ana Primjer', END]).academicYear).toBeUndefined();
  });
  it.each(['Akademska godina 2025./2026.', 'Ak. god. 2025./26.', 'Školska godina: 2025/2026', 'Studijska godina 2025.-2026.', 'Zagreb, ak. god. 2025./2026.', 'U akademskoj godini 2025./2026.', '2025./2026.'])('"%s" jest', (line) => {
    expect(values([...TOP, TITLE, 'Student: Ana Primjer', line, END])).toMatchObject({ academicYear: line, place: 'Zagreb', year: '2026' });
  });
  it.each<[string, string[], string, string]>([
    ['mjesec bez mjesta', ['rujan 2026.'], '', '2026'],
    ['mjesto pa mjesec', ['Zagreb', 'rujan 2026.'], 'Zagreb, rujan', '2026'],
    ['smjer pa mjesec', ['Politologija', 'rujan 2026.'], '', '2026'],
    ['mjesec uz mjesto', ['Osijek, rujan 2026.'], 'Osijek, rujan', '2026'],
    ['obrana iza mjesta', ['Zagreb, 2026.', 'Obranjeno, 2027.'], 'Zagreb', '2026'],
    ['bez godine', ['Zagreb'], '', ''],
    ['ponovljen naslov s godinom ispod mentora', ['Izbori 2024', 'Zagreb'], '', ''],
    ['potpis ispod mjesta', ['Zagreb, 2026.', '____________', '(potpis)', 'Ana Primjer'], 'Zagreb', '2026'],
  ])('%s', (_name, end, place, year) => {
    expect(values([...TOP, 'Izbori 2024', 'Hrvatska, 1991.', 'Diplomski rad', 'Student: Ana Primjer', ...end])).toMatchObject({ place, year });
  });
});

it.each([
  ['provjere imena', "if (at < 0 || !isPersonName(value) || ", 'if (at < 0 || ', ['Mentor:', 'Kolegij: Ustavno pravo'], 'mentor'],
  ['provjere imena iznad oznake', 'if (isBareLabel(lines[at]) && ', 'if (false && ', ['Iva Uzorak', 'Mentorica', 'Ana Primjer'], 'mentor'],
  ['riječi uz akademsku godinu', 'if (rest) continue;', 'if (rest) return line;', ['Studijski boravak 2015./2016.'], 'academicYear'],
] as const)('MUTANT bez %s upisuje krivi redak', async (_name, anchor, change, lines, key) => {
  const front = [...TOP, TITLE, 'Student: Ivo Drugi', ...lines, END];
  expect(values(front)[key] ?? '').toBe('');
  await withMutants([{ relative: 'src/analysis/title-page-repair.ts', mutate: (s) => once(s, anchor, change) }], (mod) => {
    expect(values(front, mod.buildTitlePageRepairPlan)[key]).toBeTruthy();
  });
});
