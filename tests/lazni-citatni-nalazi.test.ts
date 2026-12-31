// @vitest-environment node
/**
 * Lazni citatni nalazi izmjereni na stvarnim radovima FPZG-a i jednom doktorskom radu na engleskom.
 * Primjeri su izmisljeni; negativne kontrole su ovdje i u `lazni-citatni-nalazi-golden.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { extractCitationOccurrences, extractReferences, referenceOrderBreaks } from '../src/citations/author-year';
import { analyzeBibliographyStructure } from '../src/analysis/bibliography-structure';
import { hasAccessDate } from '../src/citations/access-date';
import { lazniNalazi } from './helpers/lazni-citatni-nalazi';

const CISTO = { missing: [], uncited: [] };

describe('ispravan navod nije nalaz', () => {
  it.each<[string, string, string[]]>([
    ['puno ime', 'Kako ističe Ana Kovač (2019: 104), to vrijedi.', ['Kovač, Ana (2019) Prva.']],
    ['puno ime, inicijal u literaturi', 'To navodi Ana Kovač (2019, str. 4).', ['Kovač, A. (2019) Prva.']],
    ['sklonjeno puno ime', 'Prema Luciji Ćosić (2019) to vrijedi.', ['Ćosić, Lucija (2019) Prva.']],
    ['puna imena dvaju autora', 'Autori su Ana Kovač i Ivo Lah (1997: 1-7).', ['Kovač, Ana i Lah, Ivo (1997) Prva.']],
    ['genitiv stranog prezimena na -y', 'Teorija Roberta Bellija (1967) to objašnjava.', ['Belli, Robert (1967) Prva.']],
    ['mjesto u lokativu', 'Izbori održani u Splitu (2019) bili su mirni.', []],
    ['drzava u lokativu', 'Rat u Hrvatskoj (1991) promijenio je sve.', []],
    ['dogadaj i drzava', 'Nakon osamostaljenja Hrvatske (1991) slijedi obnova.', []],
    ['ustanova od vise rijeci', 'Harbour House (2021) navodi rast.', ['Harbour House (2021) Izvješće.']],
    ['ustanova sa zarezom', '(Ministarstvo mora, prometa i veza, 2025)', ['Ministarstvo mora, prometa i veza (2025) Plan razvoja.']],
    ['slova iste ustanove i godine', '(Ministarstvo mora, prometa i veza, 2024: A) i (Ministarstvo mora, prometa i veza, 2024: B)', ['Ministarstvo mora, prometa i veza (2024: A) Prvo izvješće.', 'Ministarstvo mora, prometa i veza (2024: B) Drugo izvješće.']],
    ['skracena drzava', '(Vlada RH, 2020)', ['Vlada Republike Hrvatske (2020) Plan razvoja.']],
    ['poglavlje u zborniku', '(Kovač u Zec, 2005: 12)', ['Kovač, Ana (2005) Prva. U: Zec, Ivan (ur.) Zbornik.']],
    ['posvojni pridjev', 'Prema Kovačevoj (2010) definiciji.', ['Kovač, Ana (2010) Prva.']],
    ['posvojni pridjev na -in', 'Prema Sosinoj (2010) definiciji.', ['Sosa, Ana (2010) Prva.']],
    ['vise godina', 'U radovima Kovača (2008, 2009) to piše.', ['Kovač, Ana (2008) Prva.', 'Kovač, Ana (2009) Druga.']],
    ['vise godina iza prema', 'Prema Kovaču (2008, 2009) to vrijedi.', ['Kovač, Ana (2008) Prva.', 'Kovač, Ana (2009) Druga.']],
    ['naziv malim slovom', '(obzor, 2026)', ['obzor (2026) Vijest o nečemu.']],
    ['razgovor s brojem', '(Intervju 1, 2016)', ['Intervju 1 (2016) Razgovor s ispitanikom.']],
    ['posredni izvor', '(Prvi, 1975, u: Drugi, 2019: 204)', ['Drugi, Ana (2019) Prva.']],
    ['izvornik s vlastitim zapisom', '(Prvi, 1975, u: Drugi, 2019: 204)', ['Drugi, Ana (2019) Prva.', 'Prvi, Ana (1975) Prva.']],
    ['lanac posrednih navoda', '(Prvi, 1950, u: Treći, 1975, u: Drugi, 2019)', ['Drugi, Ana (2019) Prva.']],
    ['cited in', '(Prvi, 2010: 138, cited in Drugi, 2011)', ['Drugi, Ana (2011) Prva.']],
    ['zakon s brojem glasila', 'Zakona o moru (Narodne novine, 45/2026)', ['Zakon o moru (2026) Narodne novine, br. 45/2026.']],
    ['uredba', 'Uredba (EU, Euratom) 2019/1234 to traži.', ['Uredba (EU, Euratom) 2019/1234 Europskog parlamenta i Vijeća.']],
    ['veznik ispred niza', 'Moreover, Kos and Lah (2010) agree.', ['Kos, Ana, and Ivo Lah. 2010. First Book. Zagreb: Alfa.']],
    ['inicijal ispred prezimena', '(A. Kos 2019)', ['Kos, Ana. 2019. First Book. Zagreb: Alfa.']],
    ['inicijali ispred niza autora', '(A. B. Kos, Lah, and Zec 2019)', ['Kos, Ana, Ivo Lah, and Ivan Zec. 2019. First Book. Zagreb: Alfa.', 'Kos, Ana. 2019. Second Book. Zagreb: Alfa.']],
    ['ponovljen autor', '(Kos 2010; Kos 2012)', ['Kos, Ana. 2010. First Book. Zagreb: Alfa.', '———. 2012. Second Book. Zagreb: Alfa.']],
  ])('%s', (_ime, tekst, literatura) => {
    expect(lazniNalazi(tekst, literatura)).toEqual(CISTO);
  });
});

describe('greska uz novi oblik i dalje je nalaz', () => {
  it.each<[string, string, string[], { missing: string[]; uncited: string[] }]>([
    ['puno ime bez zapisa', 'Kako ističe Ana Kovač (2019: 104), to vrijedi.', ['Zec, Ana (2019) Prva.'], { missing: ['Kovač 2019'], uncited: ['Zec 2019'] }],
    ['jedna od vise godina', 'U radovima Kovača (2008, 2009) to piše.', ['Kovač, Ana (2008) Prva.', 'Kovač, Ana (2010) Druga.'], { missing: [], uncited: ['Kovač 2010'] }],
    ['necitirani zapis B', '(Ministarstvo mora, prometa i veza, 2024: A)', ['Ministarstvo mora, prometa i veza (2024: A) Prvo izvješće.', 'Ministarstvo mora, prometa i veza (2024: B) Drugo izvješće.'], { missing: [], uncited: ['Ministarstvo mora 2024', 'Ministarstvo mora 2024'] }],
    ['posredni izvor kojeg nema', '(Prvi, 1975, u: Drugi, 2019: 204)', ['Prvi, Ana (1975) Prva.'], { missing: ['Drugi 2019'], uncited: [] }],
    ['navod ispred posrednog', '(Kos, 2010, Lah, 2012, u: Zec, 2019: 4)', ['Zec, Ana (2019) Prva.'], { missing: ['Kos 2010'], uncited: [] }],
    ['izvornik naveden i samostalno', '(Kos, 1975, u: Zec, 2019) i (Kos, 1975)', ['Zec, Ana (2019) Prva.'], { missing: ['Kos 1975'], uncited: [] }],
    ['padez prezimena na -in (dativ)', 'Prema Martinu (2019) to vrijedi.', ['Marta, Ana (2019) Prva.'], { missing: ['Martinu 2019'], uncited: ['Marta 2019'] }],
    ['padez prezimena na -in (genitiv)', 'Teorija Benjamina (2019) to objašnjava.', ['Benjam, Ana (2019) Prva.'], { missing: ['Benjamina 2019'], uncited: ['Benjam 2019'] }],
    ['veznik i izvor kojeg nema', 'Moreover, Kos and Lah (2010) agree.', ['Zec, Ana. 2010. First Book. Zagreb: Alfa.'], { missing: ['Kos 2010'], uncited: ['Zec 2010'] }],
    ['kriva godina ponovljenog autora', '(Kos 2010; Kos 2013)', ['Kos, Ana. 2010. First Book. Zagreb: Alfa.', '———. 2012. Second Book. Zagreb: Alfa.'], { missing: ['Kos 2013'], uncited: ['Kos 2012'] }],
  ])('%s', (_ime, tekst, literatura, ocekivano) => {
    expect(lazniNalazi(tekst, literatura)).toEqual(ocekivano);
  });
});

const odlomci = (tekst: string[]) => tekst.map((text, i) => ({ text, index: i + 1 }));

describe('popis literature', () => {
  const popis = (...redovi: string[]) => { const ps = odlomci(['Literatura', ...redovi]); return referenceOrderBreaks(extractReferences(ps, 'hr').entries, ps); };
  const PRVI = 'Zec, P. (2022). Druga knjiga. Zagreb: Alfa.';
  it.each(['Pravni akti', 'Popis internetskih izvora', 'Knjige i zbornici', 'Znanstveni radovi', 'Članci iz časopisa'])('%s zapocinje zaseban popis', (naslov) => {
    expect(popis(PRVI, naslov, 'Babić, A. (2016). Treći naslov. Zagreb: Alfa.')).toEqual([]);
    expect(popis(PRVI, naslov, 'Vidić, A. (2016). Peti naslov. Zagreb: Alfa.', 'Babić, A. (2016). Treći naslov. Zagreb: Alfa.')).toEqual([5]);
  });
  it('nepopunjena oznaka i naziv s vodecom znamenkom ne kvare red', () => {
    expect(popis(PRVI, '[UPISATI: Autor] (2020). Naslov. Zagreb: Alfa.')).toEqual([]);
    expect(popis(PRVI, '24sata (2020). Naslov članka. Zagreb: Alfa.')).toEqual([]);
  });
});

describe('ponovljen autor u obliku Chicago', () => {
  const REDOVI = ['Tekst (Kos 2010; Kos 2012).', 'Literatura', 'Kos, Ana. 2010. First Book. Zagreb: Alfa.', '———. 2012. Second Book. Zagreb: Alfa.', '———. , eds. 2013. Third Book. Zagreb: Alfa.', 'Lah, Ivo. 2009. Fourth Book. Zagreb: Alfa.', '———. 2012. Fifth Book. Zagreb: Alfa.'];
  it('nasljeduje autora, red i godinu cita kao za pun zapis', () => {
    const ps = odlomci(REDOVI);
    const { entries } = extractReferences(ps, 'hr');
    expect(entries.map((r) => `${r.author} ${r.year}`)).toEqual(['Kos 2010', 'Kos 2012', 'Kos 2013', 'Lah 2009', 'Lah 2012']);
    expect(entries.map((r) => r.text)).toEqual(REDOVI.slice(2));
    expect(referenceOrderBreaks(entries, ps)).toEqual([]);
    const s = analyzeBibliographyStructure(ps);
    expect([s.missingFromBibliography, s.authorYearGroups, s.alphabetical.expected]).toEqual([[], [], true]);
  });
  it('odlomljen broj stranice izmedju zapisa ne prekida niz', () => {
    const ps = odlomci(['Literatura', 'Kos, Ana. 1996. “First Article.” Journal 44 (1):49–', '71.', '———. 2002. Second Book. Zagreb: Alfa.']);
    expect(extractReferences(ps, 'hr').entries.map((r) => r.author)).toEqual(['Kos', 'Kos']);
  });
  it('dva zapisa istog autora i godine jesu nalaz za oznake a i b', () => {
    const s = analyzeBibliographyStructure(odlomci(['Tekst.', 'Literatura', REDOVI[2], '———. 2010. Second Book. Zagreb: Alfa.']));
    expect(s.authorYearGroups.map((g) => g.authorYearKey)).toEqual(['kos|2010']);
  });
  it('prva crtica i crtica iza podnaslova nemaju koga naslijediti', () => {
    const autori = (...r: string[]) => extractReferences(odlomci(['Literatura', ...r]), 'hr').entries.map((e) => e.author);
    expect(autori(REDOVI[3], REDOVI[3])).not.toContain('Kos');
    expect(autori(REDOVI[2], 'Pravni akti', REDOVI[3])[1]).not.toBe('Kos');
  });
});

it('engleski naslov popisa vrijedi i pod hrvatskim profilom', () => {
  const ps = odlomci(['References', 'Opis u uvodu rada.', 'Tekst (Kos 2010).', 'REFERENCES', 'Kos, Ana. 2010. First Book. Zagreb: Alfa.', 'Appendix A', 'Table 2010 of something else entirely.']);
  expect(extractReferences(ps, 'hr')).toMatchObject({ start: 4, entries: [{ author: 'Kos', year: '2010', p: 5 }] });
});

describe('engleski naslov pod hrvatskim profilom: sto nije popis', () => {
  const KOS = 'Kos, Ana. 2010. First Book. Zagreb: Alfa.';
  const pocetak = (redovi: Array<[string, number?]>) => extractReferences(redovi.map(([text, headingLevel], i) => ({ text, index: i + 1, headingLevel: headingLevel ?? null })), 'hr').start;
  it('redak sadrzaja iza kojeg slijedi naslov poglavlja s godinom', () => {
    expect(pocetak([['Contents'], ['Change, 1990 and after it'], ['References'], ['Change, 1990 and after it', 1], ['Tekst.'], ['References', 1], [KOS]])).toBe(6);
  });
  it('redak sadrzaja bez oznacenih naslova', () => {
    expect(pocetak([['Contents'], ['References'], ['Politics, society and change after 1990'], ['Tekst.'], ['References'], [KOS]])).toBe(5);
  });
  it('naslov iza kandidata i recenica s godinom nisu zapis', () => {
    expect(pocetak([['References'], ['Politics, society and change after 1990', 1], ['Tekst.']])).toBe(-1);
    expect(pocetak([['REFERENCES'], ['In 1990 the country changed for good.']])).toBe(-1);
  });
});

describe('rijeci za vrste izvora u prelomljenom zapisu nisu podnaslov', () => {
  const PRVI = 'Zošić, Ana (2011) Prva knjiga. Zagreb: Alfa.';
  it.each<[string, string[]]>([
    ['malo slovo', ['Zec, Ivo (2010) Vijesti s portala na', 'internet', 'stranici. Zagreb: Alfa.']],
    ['veliko slovo iza nezavrsenog zapisa', ['Zec, Ivo (2010) Pravni akti i', 'Statistički podaci', 'Zagreb: Alfa.']],
  ])('%s', (_ime, redovi) => {
    const ps = odlomci(['Literatura', PRVI, ...redovi, 'Abel, Ivo (2011) Treća knjiga. Zagreb: Alfa.']);
    const { entries } = extractReferences(ps, 'hr');
    expect(entries.map((e) => e.ps)).toEqual([[2], [3, 4, 5], [6]]);
    expect(referenceOrderBreaks(entries, ps)).toEqual([3, 6]);
  });
});

describe('duplikat zapisa s crticama', () => {
  const grupe = (...r: string[]) => analyzeBibliographyStructure(odlomci(['Literatura', ...r])).duplicateGroups;
  const [KOS, UVOD, ZEC] = ['Kos, Ana. 2010. First Book. Zagreb: Alfa.', '———. 2012. Uvod. Zagreb: Alfa.', 'Zec, Ivo. 2009. Fourth Book. Zagreb: Alfa.'];
  it.each<[string, string[]]>([
    ['isto prezime, drugo ime', [KOS, UVOD, 'Kos, Ivan. 2009. Fourth Book. Zagreb: Alfa.', UVOD]],
    ['oblik MLA', ['Abel, Ivo. Third Book. Alfa, 2011.', '---. Uvod. Alfa, 2012.', 'Kos, Ana. First Book. Alfa, 2010.', '---. Uvod. Alfa, 2012.']],
    ['iza podnaslova', [KOS, 'Pravni akti', UVOD, ZEC, 'Knjige', UVOD]],
  ])('nije duplikat: %s', (_ime, redovi) => expect(grupe(...redovi)).toEqual([]));
  it('jest duplikat uz isti cijeli zapis autora', () => {
    expect(grupe(KOS, UVOD, UVOD)).toEqual([['bibliography-3', 'bibliography-4']]);
    expect(grupe(KOS, UVOD, ZEC, KOS, UVOD)).toEqual([['bibliography-2', 'bibliography-5'], ['bibliography-3', 'bibliography-6']]);
  });
});

it('struktura popisa broji izvornik sa zapisom i ne spaja iste naslove dvaju autora', () => {
  const s = analyzeBibliographyStructure(odlomci(['Tekst (Kos, 2010, u: Lah, 2009) i (Abel, 1950, u: Lah, 2009).', 'Literatura',
    'Kos, Ana. 2010. First Book. Zagreb: Alfa.', '———. 2012. Uvod. Zagreb: Alfa.', 'Lah, Ivo. 2009. Fourth Book. Zagreb: Alfa.', '———. 2012. Uvod. Zagreb: Alfa.']));
  expect([s.missingFromBibliography, s.uncitedEntryIds, s.duplicateGroups]).toEqual([[], ['bibliography-4', 'bibliography-6'], []]);
});

it('mjesto ispred godine nije citat ni u popravku', () => {
  expect(extractCitationOccurrences([{ text: 'Izbori u Splitu (2019) i Kovač (2019).' }]).map((c) => c.author)).toEqual(['Kovač']);
});

it.each(['Pristupljeno 15.veljače 2025.', 'Pristupljeno 28 .kolovoza 2025.', 'Pristupljeno: 17.lipanj. 2022.'])('datum pristupa bez uobicajenog razmaka: %s', (t) => {
  expect(hasAccessDate(`Naslov. https://example.org ${t}`)).toBe(true);
});

it('crtica iza nerazrijesenog MLA zapisa ne postaje duplikat drugog autora', () => {
  const s = analyzeBibliographyStructure(odlomci(['Literatura',
    'Abel, Ivo. Treća. Alfa, 2011.', '---. Uvod. Alfa, 2012.', '---, ur. Zbornik. Alfa, 2013.',
    'Kos, Ana. Prva. Alfa, 2010.', '---. Uvod. Alfa, 2012.', '---, ur. Zbornik. Alfa, 2013.']));
  expect(s.duplicateGroups).toEqual([]);
});
