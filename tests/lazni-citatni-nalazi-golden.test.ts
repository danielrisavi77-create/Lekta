// @vitest-environment node
/**
 * Golden uz popravak laznih citatnih nalaza na radovima FPZG-a. Biljezi ponasanje koje popravak NE smije
 * promijeniti: zelen je i prije njega. Svi su nazivi izmisljeni.
 */
import { describe, expect, it } from 'vitest';
import { extractCitations, extractReferences, referenceOrderBreaks } from '../src/citations/author-year';
import { hasAccessDate } from '../src/citations/access-date';
import { lazniNalazi } from './helpers/lazni-citatni-nalazi';

describe('stvarne greske ostaju nalaz', () => {
  it.each<[string, string, string[], { missing: string[]; uncited: string[] }]>([
    ['izvor kojeg nema', '(Kovač, 2010)', ['Zec, Ana (2019) Prva.'], { missing: ['Kovač 2010'], uncited: ['Zec 2019'] }],
    ['kriva godina', 'Kako ističe Zec (2018), to vrijedi.', ['Zec, Ana (2019) Prva.'], { missing: ['Zec 2018'], uncited: ['Zec 2019'] }],
    ['drugo ime istog prezimena', 'Kako ističe Petra Kos (2019: 4), to vrijedi.', ['Kos, Ana (2019) Prva.'], { missing: [], uncited: ['Kos 2019'] }],
    ['drugi suautor', 'To pokazuju Ana Kos i Ivo Lah (2019: 4).', ['Kos, Ana i Zec, Ivan (2019) Prva.'], { missing: [], uncited: ['Kos 2019'] }],
    ['druga ustanova istog pocetka', '(Ministarstvo mora, prometa i veza, 2025)', ['Ministarstvo mora, ribarstva i šuma (2025) Plan.'], { missing: [], uncited: ['Ministarstvo mora 2025'] }],
    ['samo zadnja rijec ustanove', 'River House (2021) navodi rast.', ['Harbour House (2021) Izvješće.'], { missing: ['House 2021'], uncited: ['Harbour House 2021'] }],
    ['obicna rijec i domena', '(Glasnik, 2021)', ['Glasnik.hr (2021) Vijest.'], { missing: ['Glasnik 2021'], uncited: ['Glasnik.hr 2021'] }],
    ['prezime uz prijedlog u', 'O tome piše u Kovaču (2019) autorica.', ['Zec, Ana (2019) Prva.'], { missing: ['Kovaču 2019'], uncited: ['Zec 2019'] }],
    ['ustanova u gradu', 'Prema Institutu u Zagrebu (2019) rast je spor.', ['Zec, Ana (2019) Prva.'], { missing: ['Zagrebu 2019'], uncited: ['Zec 2019'] }],
    ['kratica stranke', 'Program SDP-a (2020) to traži.', ['Zec, Ana (2019) Prva.'], { missing: ['SDP-a 2020'], uncited: ['Zec 2019'] }],
    ['drugi broj uredbe', 'Uredba (EU) 2019/123 to traži.', ['Uredba (EU) 2019/1234 Europskog parlamenta i Vijeća.'], { missing: [], uncited: ['Uredba (EU) 2019'] }],
    ['drugi broj glasila', 'Zakona o moru (Narodne novine, 46/2026)', ['Zakon o moru (2026) Narodne novine, br. 45/2026.'], { missing: [], uncited: ['Zakon o moru 2026'] }],
    ['drugi inicijal', '(B. Kos 2019)', ['Kos, Ana. 2019. Prva knjiga. Zagreb: Alfa.'], { missing: ['B. Kos 2019'], uncited: ['Kos 2019'] }],
    ['krivi suautor iza veznika', 'Prema tome, Kovač i Zec (2019) griješe.', ['Lah, Ana (2019) Prva.'], { missing: ['Kovač 2019'], uncited: ['Lah 2019'] }],
  ])('%s', (_ime, tekst, literatura, ocekivano) => {
    expect(lazniNalazi(tekst, literatura)).toEqual(ocekivano);
  });
});

describe('zatecena citanja', () => {
  it('"prema" cita samo sekundarni izvor', () => {
    expect(extractCitations([{ text: '(Prvi, 2010: 138, prema Drugi, 2011: 86)' }]).map((c) => c.author)).toEqual(['Drugi']);
  });
  it('dva autora u istoj zagradi ostaju dva citata', () => {
    expect(extractCitations([{ text: '(Kovač, 2010; Zec, 2011)' }]).map((c) => c.author)).toEqual(['Kovač', 'Zec']);
  });
  it('red unutar skupine i podnaslov popisa', () => {
    const red = (naslov: string) => {
      const ps = ['Literatura', 'Zec, P. (2022). Druga knjiga. Zagreb: Alfa.', naslov, 'Vidić, A. (2016). Peti naslov. Zagreb: Alfa.', 'Babić, A. (2016). Treći naslov. Zagreb: Alfa.'].map((text, i) => ({ text, index: i + 1 }));
      return referenceOrderBreaks(extractReferences(ps, 'hr').entries, ps);
    };
    expect(red('Mrežni izvori')).toEqual([5]);
    expect(red('Običan redak')).toEqual([4, 5]);
  });
  it('crtica kao oznaka natuknice nije ponovljen autor', () => {
    const ps = ['Literatura', 'Kos, Ana. 2010. Prva knjiga. Zagreb: Alfa.', '— Zec, Ivan. 2012. Druga knjiga. Zagreb: Alfa.'].map((text) => ({ text }));
    expect(extractReferences(ps, 'hr').entries.map((r) => r.author)).not.toEqual(['Kos', 'Kos']);
  });
  it('engleski naslov bez zapisa iza sebe nije literatura', () => {
    const ps = ['REFERENCES', 'Ovaj odlomak opisuje kako se navode izvori u radu.', 'Zaključak'].map((text) => ({ text }));
    expect(extractReferences(ps, 'hr')).toEqual({ start: -1, entries: [] });
  });
  it.each([
    ['Pristupljeno 28. kolovoza 2025.', true],
    ['Pristupljeno 31.travnja 2025.', false],
    ['Pristupljeno 28kolovoza 2025.', false],
    ['Pristupljeno .kolovoza 2025.', false],
    ['Pristupljeno 28.nepoznato 2025.', false],
    ['Objavljeno 28.kolovoza 2025.', false],
  ])('datum pristupa: %s', (t, ima) => expect(hasAccessDate(`Naslov. https://example.org ${t}`)).toBe(ima));
});
