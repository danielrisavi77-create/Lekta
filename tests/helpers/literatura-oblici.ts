/**
 * Gard parsera literature nad oblikom "Prezime, I.: Naslov" i mreznim izvorom s datumom pristupa, te nad
 * popravkom koji ta polja cita. Vraca popis problema; prazan je cisto. Svi podaci su izmisljeni.
 */
import type { parseReference } from '../../src/citations/parse-reference';
import { runSuffixScenario, type BibliographyFixer, type SuffixScenario } from './repair-bibliography-suffix';

type Polja = { authors?: string; editor?: string; title?: string; year?: string; publisher?: string; place?: string; pages?: string; doi?: string };
const A = 'https://example.org/a';

/** [oznaka, zapis, ocekivana polja, siguran]. Usporedjuje se SVAKO polje iz `KLJUCEVI`, i ono koje mora ostati prazno. */
const SLUCAJEVI: Array<[string, string, Polja, boolean]> = [
  ['jedan', 'Horvat, I.: Primjer naslova o gradu, Naklada Primjer, Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Primjer naslova o gradu', publisher: 'Naklada Primjer', place: 'Zagreb', year: '2015' }, true],
  ['vise-tocka-zarez', 'Horvat, I.; Kovač, A.: Primjer naslova, Zagreb, 2015.', { authors: 'Horvat, I.; Kovač, A.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  ['veznik', 'Horvat, I. i Kovač, A.: Primjer naslova, Zagreb, 2015.', { authors: 'Horvat, I.; Kovač, A.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  ['bez-zareza', 'Horvat I.: Primjer naslova, Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  ['podnaslov', 'Horvat, I.: Primjer: podnaslov, uvod, Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Primjer: podnaslov, uvod', place: 'Zagreb', year: '2015' }, true],
  ['godina-u-naslovu', 'Horvat, I.: Primjer 1990. godine, Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Primjer 1990. godine', place: 'Zagreb', year: '2015' }, true],
  ['urednik', 'Horvat, I. (ur.): Primjer zbornika, Zagreb, 2015.', { editor: 'Horvat, I.', title: 'Primjer zbornika', place: 'Zagreb', year: '2015' }, true],
  ['nabrajanje', 'Horvat, I.: Rat, Mir, Pravo, 2015.', { authors: 'Horvat, I.', title: 'Rat, Mir, Pravo', year: '2015' }, false],
  ['diplomski', 'Horvat, I.: Primjer naslova, diplomski rad, Fakultet primjera, Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Primjer naslova', year: '2015' }, false],
  // Dvotocka bez sigurnog imena osobe ostaje kakva je bila.
  ['nije-osoba-naslov', 'Primjer naslova: podnaslov, Zagreb, 2015.', { authors: 'Primjer naslova: podnaslov, Zagreb, 2015', year: '2015' }, false],
  ['nije-osoba-gradovi', 'Zagreb, Split: primjer gradova, Zagreb, 2015.', { authors: 'Zagreb, Split: primjer gradova, Zagreb, 2015', year: '2015' }, false],
  ['puno-ime', 'Ivan Horvat: Primjer naslova, Zagreb, 2015.', { authors: 'Ivan Horvat: Primjer naslova, Zagreb, 2015', year: '2015' }, false],

  ['web-ustanova', `Državni zavod za primjere, Primjer naslova o gradu, ${A} (10.5.2020.)`, { authors: 'Državni zavod za primjere', title: 'Primjer naslova o gradu' }, true],
  ['web-internet', `Horvat I. Primjer naslova [Internet]. 2015 [pristupljeno 10.5.2020.]. Dostupno na: ${A}`, { authors: 'Horvat, I.', title: 'Primjer naslova', year: '2015' }, true],
  ['web-org-dvotocka', `Primjer Portal: Primjer naslova (2019). Primjer Portal [online]. Dostupno na: ${A} [1.2.2020.]`, { authors: 'Primjer Portal', title: 'Primjer naslova', year: '2019' }, true],
  ['web-naslov', `Primjer naslova stranice, ${A} (1.2.2020.)`, { title: 'Primjer naslova stranice' }, false],
  ['web-navodnici', `Horvat, I., „Primjer naslova“, 12.3.2019. [online]. ${A}`, { authors: 'Horvat, I.', title: 'Primjer naslova', year: '2019' }, true],
  ['web-samo-adresa', `${A} (1.2.2020.)`, {}, false],
  ['web-godina-u-adresi', 'https://example.org/2018/a (1.2.2020.)', {}, false],
  ['web-dvojbeno', `Primjer Portal, Primjer naslova, ${A} (1.2.2020.)`, { title: 'Primjer Portal, Primjer naslova' }, false],
  ['web-doi-ostaje', `Zavod za primjere, Primjer naslova, ${A}, doi:10.1234/abc`, { authors: 'Zavod za primjere', title: 'Primjer naslova', doi: '10.1234/abc' }, true],
  ['web-pristup-rijecima', `Horvat, I. (2019). Primjer naslova. ${A}, pristupljeno 10. svibnja 2020.`, { authors: 'Horvat, I.', title: 'Primjer naslova', year: '2019' }, true],
  ['web-engleski', `Zavod za primjere. Primjer naslova. Retrieved May 10, 2020, from ${A}`, { authors: 'Zavod za primjere', title: 'Primjer naslova' }, true],
  ['web-objava-i-pristup', `Horvat, I., Primjer naslova, Primjer Portal, 12.3.2019., ${A} (pristupljeno 1. veljače 2020.)`, { authors: 'Horvat, I.', title: 'Primjer naslova', year: '2019' }, true],
  ['web-ime-tocka-godina', `Horvat, Ivan. 2019. Primjer naslova. ${A} (10.5.2020.)`, { authors: 'Horvat, Ivan', title: 'Primjer naslova', year: '2019' }, true],

  // Pregled 67ffce8 (1): godina ranijeg izdanja nije godina ovog izdanja.
  ['pretisak-zagrada', 'Horvat, I.: Primjer naslova, Zagreb, 1989 (1905).', { authors: 'Horvat, I.', title: 'Primjer naslova', place: 'Zagreb', year: '1989' }, true],
  ['prvo-izdanje-zagrada', 'Horvat, I.: Primjer naslova, Zagreb, 2015. (1. izdanje 1987.)', { authors: 'Horvat, I.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  ['pretisak-iz', 'Horvat, I.: Primjer naslova, Zagreb, 2015. (pretisak iz 1987)', { authors: 'Horvat, I.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  ['prvo-izdanje', 'Horvat, I.: Primjer naslova, Zagreb, 2015. Prvo izdanje: 1987.', { authors: 'Horvat, I.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  ['godine-na-kraju', 'Horvat, I.: Primjer naslova, Zagreb, 2015. godine', { authors: 'Horvat, I.', title: 'Primjer naslova', place: 'Zagreb', year: '2015' }, true],
  // (2): interpunkcija izvan skinutog datuma ostaje ista.
  ['web-dva-autora', `Horvat, I., Marić, M. Primjer naslova. ${A}`, { authors: 'Horvat, I.; Marić, M.', title: 'Primjer naslova' }, true],
  ['web-tri-tocke', `Horvat, I. Čekaj... što je primjer? ${A} (1.2.2020.)`, { authors: 'Horvat, I.', title: 'Čekaj... što je primjer?' }, true],
  ['chicago-pristup', 'Horvat, Ivan, i Ana Marić. Primjer naslova. Zagreb: Naklada Primjer, 2015. Accessed May 10, 2020.', { authors: 'Horvat, Ivan; Marić, Ana', title: 'Primjer naslova', publisher: 'Naklada Primjer', place: 'Zagreb', year: '2015' }, true],
  // (3): uz oznaceni datum pristupa neoznaceni je datum objave.
  ['web-objava-iza-adrese', `Horvat, I.: Primjer naslova, ${A}, 12.3.2018., pristupljeno 1.2.2020.`, { authors: 'Horvat, I.', title: 'Primjer naslova', year: '2018' }, true],
  // (4): "preuzela" i "pristup" u naslovu nisu oznaka pristupa.
  ['naslov-preuzela', 'Horvat, I. (2015). Vlast koju je preuzela 10. travnja 1941. godine. Zagreb: Naklada Primjer.', { authors: 'Horvat, I.', title: 'Vlast koju je preuzela 10. travnja 1941. godine', publisher: 'Naklada Primjer', place: 'Zagreb', year: '2015' }, true],
  ['naslov-pristup', 'Horvat, I.: Prvi pristup, svibanj 2018., Zagreb, 2019.', { authors: 'Horvat, I.', title: 'Prvi pristup, svibanj 2018', place: 'Zagreb', year: '2019' }, true],
  // (5): godina ili raspon na kraju naslova ostaje u naslovu.
  ['naslov-godina', 'Horvat, I.: Primjer rata 1991., Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Primjer rata 1991', place: 'Zagreb', year: '2015' }, true],
  ['naslov-raspon', 'Horvat, I.: Povijest primjera 1918. - 2008., Zagreb, 2015.', { authors: 'Horvat, I.', title: 'Povijest primjera 1918. - 2008', place: 'Zagreb', year: '2015' }, true],
  ['web-naslov-godina', `Primjer Europa 2020, ${A} (1.2.2020.)`, { title: 'Primjer Europa 2020' }, false],

  // Mjerenje na stvarnim zapisima: APA par i godina ostaju kad mrezna podjela nije sigurna.
  ['apa-par-ostaje', `Primjer portala. Primjer naslova stranice. ${A} (1.2.2020.)`, { authors: 'Primjer portala', title: 'Primjer naslova stranice' }, true],
  ['apa-popis-autora', `Horvat A, Marić IB, Kovač C, skupina. Primjer naslova rada. Prim Čas [Internet]. 2015 Mar 3 [cited 2020 May 10];5(2):1. Available from: ${A}`, { authors: 'Horvat, A.; Marić, I. B.; Kovač, C.; skupina', title: 'Primjer naslova rada', year: '2015' }, true],
  ['godina-dvotocka', `Primjer portala 2015: Primjer naslova, ${A} (1.2.2020.)`, { authors: 'Primjer portala', title: 'Primjer naslova', year: '2015' }, true],
  ['apa-dvotocka', 'Horvat, I. (2019): Primjer naslova: podnaslov. Zagreb: Naklada Primjer.', { authors: 'Horvat, I.', title: 'Primjer naslova: podnaslov', publisher: 'Naklada Primjer', place: 'Zagreb', year: '2019' }, true],
  ['web-samo-autor', `Horvat, I. (2019.) Izvor: ${A}`, { authors: 'Horvat, I.', year: '2019' }, false],
];
const KLJUCEVI = ['authors', 'editor', 'title', 'year', 'publisher', 'place', 'pages', 'doi'] as const;

export function oblikProblemi(parse: typeof parseReference): string[] {
  const out: string[] = [];
  for (const [ime, raw, polja, siguran] of SLUCAJEVI) {
    const r = parse(raw, 'auto');
    for (const k of KLJUCEVI) if ((r.fields[k] ?? '') !== (polja[k] ?? '')) out.push(`${ime}: ${k}=${r.fields[k] ?? ''}`);
    if (r.lowConfidence === siguran) out.push(`${ime}: lowConfidence=${r.lowConfidence}`);
  }
  return out;
}

const par = (name: string, uvod: string, zapisi: [string, string], ocekivano: [string, string] = zapisi): SuffixScenario => ({
  name,
  body: [uvod, 'Literatura', ...zapisi],
  entries: [{ index: 3, id: 'x1' }, { index: 4, id: 'x2' }],
  suffixes: [{ entryId: 'x1', suffix: 'a' }, { entryId: 'x2', suffix: 'b' }],
  expected: [uvod, 'Literatura', ...ocekivano],
});
/** Sufiks a/b nikad uz datum pristupa; uz dvotocku tek kad citat u tekstu ne spominje autora i godinu. */
const POPRAVCI: SuffixScenario[] = [
  par('pristup', 'Uvod bez citata.', [`Zavod za primjere, Prvi primjer naslova, ${A} (10.5.2020.)`, `Zavod za primjere, Drugi primjer naslova, ${A} (10.5.2020.)`]),
  par('dvotocka', 'Uvod bez citata.', ['Horvat I.: Prvi primjer, Zagreb, 2015.', 'Horvat I.: Drugi primjer, Zagreb, 2015.'], ['Horvat I.: Prvi primjer, Zagreb, 2015a.', 'Horvat I.: Drugi primjer, Zagreb, 2015b.']),
  par('dvotocka-citat', 'Uvod (Horvat, 2015).', ['Horvat I.: Primjer, Zagreb, 2015.', 'Horvat I.: Primjer, Split, 2015.']),
  par('pretisak', 'Uvod bez citata.', ['Horvat, I.: Prvi primjer, Zagreb, 1989 (1905).', 'Horvat, I.: Drugi primjer, Zagreb, 1989 (1905).'], ['Horvat, I.: Prvi primjer, Zagreb, 1989a (1905).', 'Horvat, I.: Drugi primjer, Zagreb, 1989b (1905).']),
];

export function popravakProblemi(fixer: BibliographyFixer): string[] {
  const out: string[] = [];
  for (const s of POPRAVCI) {
    const { first, second, texts } = runSuffixScenario(fixer, s);
    if (JSON.stringify(texts) !== JSON.stringify(s.expected)) out.push(`${s.name}: ${texts.slice(2).join(' | ')}`);
    if (second.applied || second.parts.documentXml !== first.parts.documentXml) out.push(`${s.name}: druga primjena mijenja dokument`);
  }
  return out;
}
