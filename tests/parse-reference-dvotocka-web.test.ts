// @vitest-environment node
// Hrvatski zapis "Prezime, I.: Naslov, ..." i mrezni izvori s datumom pristupa. Svi podaci su izmisljeni.
// Golden biljezi cijeli izlaz parsera za svaki oblik; prvi commit te datoteke je stanje PRIJE popravka.
import { describe, it, expect } from 'vitest';
import { parseReference } from '../src/citations/parse-reference';
import { analyzeBibliographyStructure } from '../src/analysis/bibliography-structure';
import { repairReferencesFrom } from '../src/ui/server-repair-request';

const DVOTOCKA = [
  'Horvat, I.: Primjer naslova o ustroju grada, Naklada Primjer, Zagreb, 2015.',
  'Horvat, I.; Kovač, A.: Primjer naslova, Naklada Primjer, Zagreb, 2015.',
  'Horvat, I., Kovač, A.: Primjer naslova, Zagreb, 2015.',
  'Horvat I.: Primjer naslova, Naklada Primjer, Zagreb, 2015.',
  'Horvat I., Kovač A.: Primjer naslova. Naklada Primjer, Zagreb, 2015.',
  'Horvat, Ivan: Primjer naslova, Zagreb, 2015.',
  'Ivan Horvat: Primjer naslova, Zagreb, 2015.',
  'Horvat, I.: Primjer 1990. godine, Naklada Primjer, Zagreb, 2015.',
  'Horvat, I.: Primjer naslova: podnaslov, uvod u temu, Naklada Primjer, Zagreb, 2015.',
  'Horvat, I. (ur.): Primjer zbornika, Naklada Primjer, Zagreb, 2015.',
  'Horvat, I.: „Primjer naslova", Časopis Primjer, vol. 3, br. 2, 2015., str. 10-20.',
  'Horvat I.: Primjer naslova. Časopis Primjer. 2015;3(2):10-20.',
  'Horvat, I.: Primjer naslova. Zagreb: Naklada Primjer, 2015.',
  'Horvat, I.: Rat, Mir, Pravo, 2015.',
];
const WEB = [
  'Državni zavod za primjere, Primjer naslova o ustroju grada, https://example.org/a (10.5.2020.)',
  'Horvat I. Primjer naslova [Internet]. 2015 [pristupljeno 10.5.2020.]. Dostupno na: https://example.org/a',
  'Zavod za primjere: Primjer naslova (2019). Zavod za primjere [online]. Dostupno na: https://example.org/a [1.2.2020.]',
  'Primjer Portal: Primjer naslova (2019). Primjer Portal [online]. Dostupno na: https://example.org/a [1.2.2020.]',
  'Primjer Portal: Primjer naslova (2019). Dostupno na: https://example.org/a [1.2.2020.]',
  'Primjer naslova o gradu, https://example.org/a (1.2.2020.)',
  'Horvat, I., „Primjer naslova“, 12.3.2019. [online]. https://example.org/a',
  'Horvat, I., Primjer naslova, Primjer Portal, 12.3.2019., https://example.org/a (pristupljeno 1. veljače 2020.)',
  'https://example.org/a',
  'https://example.org/2018/a (1.2.2020.)',
  'Primjer naslova stranice, https://example.org/a, pristupljeno 10. svibnja 2020.',
  'Primjer naslova stranice. Dostupno na: https://example.org/a (Pristupljeno: 10.05.2020.)',
  'Primjer Portal, Primjer naslova, https://example.org/a, 10.5.2020.',
  'Zavod za primjere (b.d.). Primjer naslova. https://example.org/a (10.5.2020.)',
  'Zavod za primjere. Primjer naslova. Retrieved May 10, 2020, from https://example.org/a',
  'Preuzeto s https://example.org/a dana 5. 11. 2020.',
  'Zavod za primjere, https://example.org/a (10.5.2020.)',
];
/** Oblici koje popravak ne smije promijeniti ni u jednom polju. */
const NETAKNUTO = [
  'Horvat, I. (2019). Primjer naslova: podnaslov rada. Zagreb: Naklada Primjer.',
  'Horvat, I. (2019). Primjer naslova. https://example.org/a',
  'Horvat, I. (2019). Primjer naslova. https://example.org/a (10.5.2020.)',
  'Državni zavod za primjere (2021). Primjer popisa. https://example.org/popis',
  'Hrvatska akademija primjera i umjetnosti (2015). Primjer rječnika. Zagreb: Naklada Primjer.',
  'Horvat A, Kovač I. Primjer naslova. Lijec Prim. 2019;141(3):45-52.',
  'Horvat I. Primjer naslova. Zagreb: Naklada; 2015.',
  'A. Horvat and I. Kovač, "Primjer naslova," IEEE Trans. Test, vol. 5, no. 2, pp. 10-20, 2019.',
  'Horvat, Ana. "Primjer naslova." Časopis Primjer 12, no. 3 (2019): 45-67.',
  'Horvat, Ana. Primjer naslova: podnaslov. Zagreb: Naklada Primjer, 2015.',
  'Ana Horvat, Primjer naslova (Zagreb: Naklada Primjer, 2015), 33.',
  'Zakon o primjeru, Narodne novine, 10/15, 20/18, https://example.org/zakon (10.5.2020.)',
  'Zakon o primjeru. Narodne novine, 93/14.',
  'Primjer naslova: podnaslov, Zagreb, 2015.',
  'Zagreb: primjer grada, Naklada Primjer, 2015.',
  'Horvat, I. (2019). Primjer naslova. Časopis Primjer, 28(3), 45-67. https://doi.org/10.1234/abc',
];

describe('parseReference: dvotocka iza autora i mrezni izvori', () => {
  it('golden cijelog izlaza po oblicima', async () => {
    const out = [...DVOTOCKA, ...WEB, ...NETAKNUTO].map((raw) => ({ raw, ...parseReference(raw) }));
    await expect(JSON.stringify(out, null, 2) + '\n').toMatchFileSnapshot('./fixtures/parse-reference-dvotocka-web.json');
  });
});

describe('pozivatelji parsera: godina pristupa nije godina izdanja', () => {
  const zapisi = [
    'Horvat I.: Primjer naslova, Zagreb, 2015.',
    'Kovač, M. (2018). Primjer rasprave. Zagreb: Naklada Primjer.',
    'Zavod za primjere, Prvi primjer naslova, https://example.org/a (10.5.2020.)',
    'Zavod za primjere, Drugi primjer naslova, https://example.org/b (10.5.2020.)',
  ];
  const tekst = ['Uvod.', 'Tvrdnja (Horvat, 2015).', 'Literatura', ...zapisi];
  const s = analyzeBibliographyStructure(tekst.map((text, i) => ({ index: i + 1, text })));

  it('analiza literature: citat se veze uz zapis s dvotockom, a mrezni zapisi nemaju kljuc autor-godina', () => {
    expect(s.entries.map((e) => [e.rawText, e.authorYearKey, e.cited])).toEqual([
      [zapisi[0], 'horvat|2015', true],
      [zapisi[1], 'kovac|2018', false],
      [zapisi[2], undefined, false],
      [zapisi[3], undefined, false],
    ]);
    expect(s.authorYearGroups).toEqual([]);
    // Datum pristupa bez datuma objave je potpun mrezni zapis, ne nepotpun.
    expect(s.incompleteEntryIds).toEqual([]);
    expect(s.missingFromBibliography).toEqual([]);
  });

  it('adresa bez https ("www.") uz datum pristupa nije zapis bez godine', () => {
    const w = analyzeBibliographyStructure(['Uvod.', 'Literatura', 'Zavod za primjere, Primjer naslova, www.example.org/a (10.5.2020.)'].map((text, i) => ({ index: i + 1, text })));
    expect(w.entries.map((e) => [e.fields.title, e.flags])).toEqual([['Primjer naslova', []]]);
  });

  it('redoslijed popravka ne ovisi o poljima parsera: kljuc je autor iz bodovane provjere', () => {
    expect(s.entries.map((e) => e.sortKey)).toEqual(['horvat i.: primjer naslova', 'kovač', 'zavod za primjere', 'zavod za primjere']);
    expect(s.alphabetical.expected).toBe(true);
  });

  it('provjera izvora na serveru: godina pristupa iz analize ne ide u zahtjev', async () => {
    const refs = await repairReferencesFrom({ details: { references: [{ raw: zapisi[2], year: '2020' }, { raw: zapisi[0], year: '2015' }] } });
    expect(refs).toEqual([
      { title: 'Prvi primjer naslova', year: null, raw: zapisi[2] },
      { title: 'Primjer naslova', year: 2015, raw: zapisi[0] },
    ]);
  });
});
