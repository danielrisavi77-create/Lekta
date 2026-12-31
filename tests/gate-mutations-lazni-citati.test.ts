// @vitest-environment node
/** Mutacije ograda koje cuvaju stvarne greske uz popravak laznih citatnih nalaza. */
import { describe, expect, it } from 'vitest';
import * as autori from '../src/citations/author-year';
import * as kontekst from '../src/citations/reference-context';
import * as datumi from '../src/citations/access-date';
import { lazniNalazi } from './helpers/lazni-citatni-nalazi';
import { once, withMutants } from './helpers/source-mutant';

const AUTORI = 'src/citations/author-year.ts';
const KONTEKST = 'src/citations/reference-context.ts';
const DATUMI = 'src/citations/access-date.ts';
const MIN = 'Ministarstvo mora, prometa i veza';
const [KOS, CRTICA] = ['Kos, Ana. 2010. First Book. Zagreb: Alfa.', '———. 2012. Second Book. Zagreb: Alfa.'];

const SLUCAJEVI: [string, string, string[], string[], string[]][] = [
  ['ustanova u gradu', 'Prema Institutu u Zagrebu (2019) rast je spor.', [], ['Zagrebu 2019'], []],
  ['prezime iza u', 'O tome piše u Kovaču (2019) autorica.', [], ['Kovaču 2019'], []],
  ['mjesto', 'Izbori u Splitu (2019) bili su mirni.', [], [], []],
  ['veznik', 'Moreover, Kos and Lah (2010) agree.', ['Zec, Ana. 2010. First Book. Zagreb: Alfa.'], ['Kos 2010'], ['Zec 2010']],
  ['drugo ime', 'Kako ističe Petra Kos (2019: 4), to vrijedi.', ['Kos, Ana (2019) Prva.'], [], ['Kos 2019']],
  ['drugi suautor', 'To pokazuju Ana Kos i Ivo Lah (2019: 4).', ['Kos, Ana i Zec, Ivan (2019) Prva.'], [], ['Kos 2019']],
  ['drugi inicijal', '(B. Kos 2019)', ['Kos, Ana. 2019. First Book. Zagreb: Alfa.'], ['B. Kos 2019'], ['Kos 2019']],
  ['necitirano slovo', `(${MIN}, 2024: A)`, [`${MIN} (2024: A) Prvo izvješće.`, `${MIN} (2024: B) Drugo izvješće.`], [], ['Ministarstvo mora 2024', 'Ministarstvo mora 2024']],
  ['druga ustanova', 'River House (2021) navodi rast.', ['Harbour House (2021) Izvješće.'], ['House 2021'], ['Harbour House 2021']],
  ['naslov bez glagola', 'Roman Ana Karenjina (2012) čitaju svi.', [], [], []],
  ['ponovljen autor', '(Kos 2012)', [KOS, CRTICA], [], ['Kos 2010']],
];

function greske(a: typeof autori, k: typeof kontekst): string[] {
  const van = SLUCAJEVI.filter(([, tekst, lit, missing, uncited]) =>
    JSON.stringify(lazniNalazi(tekst, lit, a, k)) !== JSON.stringify({ missing, uncited })).map(([ime]) => ime);
  const autoriZapisa = (...r: string[]) => a.extractReferences(r.map((text) => ({ text })), 'hr').entries.map((e: { author: string }) => e.author);
  if (autoriZapisa('Literatura', KOS, 'Pravni akti', CRTICA)[1] === 'Kos') van.push('crtica iza podnaslova');
  if (autoriZapisa('REFERENCES', 'Ovaj odlomak opisuje kako se navode izvori u radu.').length) van.push('naslov bez zapisa');
  return van;
}
const uAutorima = (from: string, to: string) => withMutants([{ relative: AUTORI, mutate: (s) => once(s, from, to) }], (m) => greske(m, kontekst));
const uKontekstu = (from: string, to: string) => withMutants([{ relative: KONTEKST, mutate: (s) => once(s, from, to) }], (m) => greske(autori, m));

describe('ograde popravka laznih citatnih nalaza', () => {
  it('cist izvor prolazi sve slucajeve', () => expect(greske(autori, kontekst)).toEqual([]));

  it.each([
    ['if(MOGUCI_IZVOR.test(recenica))return false;', '', ['ustanova u gradu']],
    ['&&U_MJESTU.test(ime))', ')', ['prezime iza u']],
    ['||mjestoPrijeZagrade(text,start,ime)', '', ['mjesto']],
    ['if(VEZNIK.test(m[0]))', 'if(false)', ['veznik']],
    ['&&referenceMeta(prvi.text.trim()).pocinje;', ';', ['naslov bez zapisa']],
    ['if(paragraphs.slice(prije.ps[prije.ps.length-1],e.p-1).some((p: Redak)=>/\\p{L}/u.test(p.text)))return;', '', ['crtica iza podnaslova']],
    ['e.author=prije.author;', '', ['ponovljen autor']],
  ])('author-year: %s', async (from, to, pada) => expect(await uAutorima(from, to)).toEqual(pada));

  it.each([
    ['imePotvrdeno(r,puno[1]) &&', 'true &&', ['drugo ime']],
    ['(!puno[3] ||', '(true ||', ['drugi suautor']],
    ['?.startsWith(inicijal[1])', '', ['drugi inicijal']],
    ['if(oznake.every(', 'if(true || oznake.every(', ['necitirano slovo']],
    ['mjesta.every(m=>zavrsavaNazivom(m,n))', 'true', ['druga ustanova']],
    ['GLAGOL_NAVODENJA.test(before.slice(0,puno.index))', 'true', ['naslov bez glagola']],
  ])('reference-context: %s', async (from, to, pada) => expect(await uKontekstu(from, to)).toEqual(pada));

  it('datum pristupa: bez tocke razmak ostaje obvezan', async () => {
    const krivi = 'Naslov. https://example.org Pristupljeno 28kolovoza 2025.';
    expect(datumi.hasAccessDate(krivi)).toBe(false);
    expect(await withMutants([{ relative: DATUMI, mutate: (s) => once(s, '|\\s?\\.\\s?)', '|\\s?\\.?\\s?)') }], (m) => m.hasAccessDate(krivi))).toBe(true);
  });
});
