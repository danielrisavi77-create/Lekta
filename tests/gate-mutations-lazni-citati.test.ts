// @vitest-environment node
/** Mutacije ograda koje cuvaju stvarne greske uz popravak laznih citatnih nalaza. */
import { describe, expect, it } from 'vitest';
import * as autori from '../src/citations/author-year';
import * as kontekst from '../src/citations/reference-context';
import * as datumi from '../src/citations/access-date';
import * as struktura from '../src/analysis/bibliography-structure';
import * as fixer from '../src/repair/bibliography-repair-fixer';
import * as poredak from '../src/repair/bibliography-order';
import { lazniNalazi } from './helpers/lazni-citatni-nalazi';
import { once, withMutants } from './helpers/source-mutant';

const AUTORI = 'src/citations/author-year.ts';
const KONTEKST = 'src/citations/reference-context.ts';
const DATUMI = 'src/citations/access-date.ts';
const POREDAK = 'src/repair/bibliography-order.ts';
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
  ['navod ispred posrednog', '(Kos, 2010, Lah, 2012, u: Zec, 2019: 4)', ['Zec, Ana (2019) Prva.'], ['Kos 2010'], []],
  ['izvornik sa zapisom', '(Kos, 2010, u: Zec, 2019: 4)', [KOS, 'Zec, Ana (2019) Prva.'], [], []],
  ['padez na -in', 'Prema Martinu (2019) to vrijedi.', ['Marta, Ana (2019) Prva.'], ['Martinu 2019'], ['Marta 2019']],
];

function greske(a: typeof autori, k: typeof kontekst): string[] {
  const van = SLUCAJEVI.filter(([, tekst, lit, missing, uncited]) =>
    JSON.stringify(lazniNalazi(tekst, lit, a, k)) !== JSON.stringify({ missing, uncited })).map(([ime]) => ime);
  const autoriZapisa = (...r: string[]) => a.extractReferences(r.map((text) => ({ text })), 'hr').entries.map((e: { author: string }) => e.author);
  if (autoriZapisa('Literatura', KOS, 'Pravni akti', CRTICA)[1] === 'Kos') van.push('crtica iza podnaslova');
  if (autoriZapisa('REFERENCES', 'Ovaj odlomak opisuje kako se navode izvori u radu.').length) van.push('naslov bez zapisa');
  if (autoriZapisa('REFERENCES', 'In 1990 the country changed for good.').length) van.push('recenica s godinom');
  const pocetak = (redovi: [string, number?][]) => a.extractReferences(redovi.map(([text, headingLevel]) => ({ text, headingLevel })), 'hr').start;
  if (pocetak([['References'], ['Politics, society and change after 1990', 1], ['Tekst.']]) !== -1) van.push('naslov iza kandidata');
  if (pocetak([['Contents'], ['References'], ['Politics, society and change after 1990'], ['References'], [KOS]]) !== 4) van.push('redak sadrzaja');
  const spojeni = (...r: string[]) => a.extractReferences(['Literatura', ...r].map((text) => ({ text })), 'hr').entries.length;
  if (spojeni('Zec, Ivo (2010) Vijesti. Portal na.', 'internet', 'stranici. Zagreb: Alfa.') !== 1) van.push('podnaslov malim slovom');
  if (spojeni('Zec, Ivo (2010) Pravni akti i', 'Statistički podaci', 'zbornik koji nema kraja. Zagreb: Alfa.') !== 1
    || a.extractReferences(['Literatura', 'Zec, Ivo (2010) Pravni akti i', 'Statistički podaci'].map((text) => ({ text })), 'hr').entries[0].ps.length !== 2) van.push('nezavrsen zapis');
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

  it.each([
    ['const zadnji=found.splice(j);', 'const zadnji=found.splice(od);', ['navod ispred posrednog']],
    ['if(opcije.puniDatumi)for(const c of zadnji)', 'if(false)for(const c of zadnji)', ['izvornik sa zapisom']],
    ['&&!prvi.headingLevel', '', ['naslov iza kandidata']],
    ['if(!p.headingLevel&&iznadJeSadrzaj(paragraphs,i)&&', 'if(false&&', ['redak sadrzaja']],
    ['(prethodni===undefined||zavrsenZapis(prethodni))', 'true', ['nezavrsen zapis']],
    ['&&/^\\P{L}*\\p{Lu}/u.test(t)&&(prethodni', '&&(prethodni', ['podnaslov malim slovom']],
    ["/^[^\\d]*[.,([]/.test(", "/^/.test(", ['recenica s godinom']],
  ])('author-year, pregled: %s', async (from, to, pada) => expect(await uAutorima(from, to)).toEqual(pada));

  it.each([
    ['kljuc bez zapisa autora', 'canonical(glava ? `${glava} ${rawText}` : rawText)', 'canonical(rawText)', ['Kos, Ana. 2010. Prva. Zagreb: Alfa.', '———. 2012. Uvod. Zagreb: Alfa.', 'Kos, Ivan. 2009. Druga. Zagreb: Alfa.', '———. 2012. Uvod. Zagreb: Alfa.']],
    ['crtica bez autora', 'if (!bezRazrijesenogAutora.has(entry.id))', 'if (true)', ['Abel, Ivo. Treća. Alfa, 2011.', '---. Uvod. Alfa, 2012.', 'Kos, Ana. Prva. Alfa, 2010.', '---. Uvod. Alfa, 2012.']],
  ])('duplikat: %s', async (_ime, from, to, redovi) => {
    const grupe = (m: typeof struktura) => m.analyzeBibliographyStructure(['Literatura', ...redovi].map((text, i) => ({ text, index: i + 1 }))).duplicateGroups.length;
    expect(grupe(struktura)).toBe(0);
    expect(await withMutants([{ relative: 'src/analysis/bibliography-structure.ts', mutate: (s) => once(s, from, to) }], grupe)).toBe(1);
  });

  it('uklonjen duplikat: niz prestaje na prekidu', async () => {
    const tekst = ['Literatura', 'Abel (2011).', 'Abel (2011).', 'Pravni akti', 'Zec (2009).'];
    const documentXml = `<w:document><w:body>${tekst.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
    const entries = [2, 3, 5].map((n) => ({ id: String(n), paragraphIndices: [n], anchorFingerprint: struktura.bibliographyAnchorFingerprint([n], tekst[n - 1]), ...(n === 3 ? { remove: true } : {}) }));
    const zecIzaPodnaslova = (m: typeof fixer) => {
      const xml = m.bibliographyRepairFixer({ documentXml, stylesXml: '' }, { version: 1, entries, order: ['2', '3', '5'] }).parts.documentXml;
      return xml.indexOf('Zec') > xml.indexOf('Pravni');
    };
    expect(zecIzaPodnaslova(fixer)).toBe(true);
    expect(await withMutants([{ relative: 'src/repair/bibliography-repair-fixer.ts', mutate: (s) => once(s, ' && targetPositions[to] === targetPositions[to - 1] + 1', '') }], zecIzaPodnaslova)).toBe(false);
  });

  it('posvojni pridjev samo u nastavcima koje imenica nema', async () => {
    expect(await uKontekstu('in(?:oj|og|im|ih)$', 'in(?:u|oj|og|im|ih)$')).toEqual(['padez na -in']);
  });

  it.each([
    ['blok', 'if(blokovi.length && bezAutora(e))', 'if(false)', ['z', 'k', 'd', 'a'], [1, 2, 3, 4], undefined],
    ['prekid u bloku', 'b.every((e,n)=>n===0 || slijedi(b[n-1],e))', 'true', ['z', 'k', 'd', 'a'], [1, 2, 4, 5], undefined],
    ['neodabran clan', '(!odabrani || odabrani.has(String(e.id))) &&', 'true &&', ['z', 'k', 'd', 'a'], [1, 2, 3, 4], ['z', 'k', 'a']],
    ['prva crtica', ' && !bezAutora(b[0])', '', ['d', 'a'], [1, 2], undefined],
  ] as [string, string, string, string[], number[], string[] | undefined][])('poredak: %s', async (_ime, from, to, ids, mjesta, odabrani) => {
    const kljuc: Record<string, string> = { z: 'zec', k: 'kos', d: 'kos', a: 'abel' };
    const zapisi = ids.map((id, i) => ({ id, paragraphIndices: [mjesta[i]], rawText: id === 'd' ? CRTICA : kljuc[id], sortKey: kljuc[id] }));
    const red = (m: typeof poredak) => m.localBibliographyOrder(zapisi, odabrani && new Set(odabrani));
    expect(await withMutants([{ relative: POREDAK, mutate: (s) => once(s, from, to) }], red)).not.toEqual(red(poredak));
  });

  it('datum pristupa: bez tocke razmak ostaje obvezan', async () => {
    const krivi = 'Naslov. https://example.org Pristupljeno 28kolovoza 2025.';
    expect(datumi.hasAccessDate(krivi)).toBe(false);
    expect(await withMutants([{ relative: DATUMI, mutate: (s) => once(s, '|\\s?\\.\\s?)', '|\\s?\\.?\\s?)') }], (m) => m.hasAccessDate(krivi))).toBe(true);
  });
});
