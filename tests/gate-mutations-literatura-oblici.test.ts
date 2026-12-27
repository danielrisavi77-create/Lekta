// @vitest-environment node
/**
 * Mutacije parsera literature (dvotocka iza autora, mrezni izvor, datum pristupa) i popravka koji ga cita.
 * Svaki mutant u kopiji izvora vraca jedan uvjet i mora proizvesti TOCAN popis problema.
 */
import { describe, expect, it } from 'vitest';
import { parseReference } from '../src/citations/parse-reference';
import { bibliographyRepairFixer } from '../src/repair/bibliography-repair-fixer';
import { oblikProblemi, popravakProblemi } from './helpers/literatura-oblici';
import { once, withMutants, type MutantFile } from './helpers/source-mutant';

const PARSER = 'src/citations/parse-reference.ts';
const OBLICI = 'src/citations/slobodni-oblici.ts';
const DATUMI = 'src/citations/zapis-datumi.ts';
const FIXER = 'src/repair/bibliography-repair-fixer.ts';

const skup = (relative: string, od: string, u: string): MutantFile[] =>
  [PARSER, OBLICI, DATUMI].map((r) => (r === relative ? { relative: r, mutate: (s) => once(s, od, u) } : { relative: r }));
const parser = (relative: string, od: string, u: string) => withMutants(skup(relative, od, u), (m) => oblikProblemi(m.parseReference));
const popravak = (relative: string, od: string, u: string) => withMutants([{ relative: FIXER }, ...skup(relative, od, u)], (m) => popravakProblemi(m.bibliographyRepairFixer));

const BEZ_SKIDANJA: [string, string, string] = [PARSER, "bezDatumaPristupa(stripMarker((raw || '').replace(/\\s+/g, ' ').trim()))", "stripMarker((raw || '').replace(/\\s+/g, ' ').trim())"];
const BEZ_DVOTOCKE: [string, string, string] = [PARSER, "style === 'auto' ? parseColonAuthor(original, fields) : null", 'null'];

describe('mutacije: oblici zapisa literature', () => {
  it('baseline: stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(oblikProblemi(parseReference)).toEqual([]);
    expect(popravakProblemi(bibliographyRepairFixer)).toEqual([]);
    expect(await parser(PARSER, 'export function parseReference', 'export function parseReference')).toEqual([]);
    expect(await popravak(PARSER, 'export function parseReference', 'export function parseReference')).toEqual([]);
  }, 60_000);

  it('MUTANT "datum pristupa ostaje": njegova godina postaje godina izdanja', async () => {
    expect(await parser(...BEZ_SKIDANJA)).toEqual([
      'web-ustanova: year=2020',
      'web-naslov: year=2020',
      'web-samo-adresa: year=2020',
      'web-godina-u-adresi: year=2020',
      'web-dvojbeno: year=2020',
      'web-engleski: year=2020',
      'web-objava-i-pristup: year=2020',
      'web-tri-tocke: year=2020',
      'web-objava-iza-adrese: year=2020',
      'web-naslov-godina: year=2020',
      'apa-par-ostaje: authors=',
      'apa-par-ostaje: title=Primjer portala. Primjer naslova stranice',
      'apa-par-ostaje: year=2020',
      'apa-par-ostaje: lowConfidence=true',
      'apa-popis-autora: year=',
    ]);
  }, 60_000);

  it('MUTANT "datum pristupa ostaje" u popravku: sufiks a/b dobiva datum pristupa', async () => {
    expect(await popravak(...BEZ_SKIDANJA)).toEqual([
      'pristup: Zavod za primjere, Prvi primjer naslova, https://example.org/a (10.5.2020a.) | Zavod za primjere, Drugi primjer naslova, https://example.org/a (10.5.2020b.)',
    ]);
  }, 60_000);

  it('MUTANT "neoznacen datum uz adresu" nije datum pristupa', async () => {
    expect(await parser(DATUMI, ".replace(DATUM_IZA_ADRESE, uz)", '')).toEqual([
      'web-ustanova: year=2020',
      'web-naslov: year=2020',
      'web-samo-adresa: year=2020',
      'web-godina-u-adresi: year=2020',
      'web-dvojbeno: year=2020',
      'web-tri-tocke: year=2020',
      'web-naslov-godina: year=2020',
      'apa-par-ostaje: authors=',
      'apa-par-ostaje: title=Primjer portala. Primjer naslova stranice',
      'apa-par-ostaje: year=2020',
      'apa-par-ostaje: lowConfidence=true',
    ]);
  }, 60_000);

  it('MUTANT "bez grane za dvotocku" u popravku: citat se ne prepozna pa sufiks nastane samo u literaturi', async () => {
    expect(await popravak(...BEZ_DVOTOCKE)).toEqual([
      'dvotocka: Horvat I.: Prvi primjer, Zagreb, 2015. | Horvat I.: Drugi primjer, Zagreb, 2015.',
      'dvotocka-citat: Horvat I.: Primjer, Zagreb, 2015a. | Horvat I.: Primjer, Split, 2015b.',
    ]);
  }, 60_000);

  it('MUTANT "grad je osoba": naslov s gradovima dobiva autora', async () => {
    expect(await parser(OBLICI, ' || (GRAD.test(m[1]) && /\\p{Ll}$/u.test(m[2]))', '')).toEqual([
      'nije-osoba-gradovi: authors=Zagreb, Split',
      'nije-osoba-gradovi: title=primjer gradova',
      'nije-osoba-gradovi: place=Zagreb',
      'nije-osoba-gradovi: lowConfidence=false',
    ]);
  }, 60_000);

  it('MUTANT "nabrajanje": jedna rijec ispred nabrajanja uzima se kao naslov', async () => {
    expect(await parser(OBLICI, "if (!cijela && !/\\s/.test(naslov) && prvi", "if (false && prvi")).toEqual(['nabrajanje: title=Rat', 'nabrajanje: lowConfidence=false']);
  }, 60_000);

  it('MUTANT "nesigurna podjela istiskuje APA par"', async () => {
    expect(await parser(PARSER, '(mrezni || !cistPar(fields))', 'true')).toEqual([
      'apa-par-ostaje: authors=',
      'apa-par-ostaje: title=Primjer portala. Primjer naslova stranice',
      'apa-par-ostaje: lowConfidence=true',
      'godina-dvotocka: authors=',
      'godina-dvotocka: title=Primjer portala 2015: Primjer naslova',
      'godina-dvotocka: year=',
      'godina-dvotocka: lowConfidence=true',
    ]);
  }, 60_000);

  it('MUTANT "ranije izdanje": godina iz zagrade postaje godina izdanja', async () => {
    expect(await parser(OBLICI, 'RANIJE_IZDANJE.reduce((t, re) => t.replace(re, \' \'), s)', 's')).toEqual([
      'pretisak-zagrada: year=1905',
      'prvo-izdanje-zagrada: year=1987',
      'pretisak-iz: year=1987',
      'prvo-izdanje: year=1987',
    ]);
  }, 60_000);

  it('MUTANT "ranije izdanje" u popravku: sufiks a/b dobiva godina pretiska', async () => {
    expect(await popravak(OBLICI, 'RANIJE_IZDANJE.reduce((t, re) => t.replace(re, \' \'), s)', 's')).toEqual([
      'pretisak: Horvat, I.: Prvi primjer, Zagreb, 1989 (1905a). | Horvat, I.: Drugi primjer, Zagreb, 1989 (1905b).',
    ]);
  }, 60_000);
});
