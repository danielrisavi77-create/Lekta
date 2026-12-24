// @vitest-environment node
// L10: mjera laznog i propustenog nad oglednim skupovima izmisljenih radova (tests/fixtures/cjelina).
// Prvi skup je sluzio za podesavanje; ostali su sastavljeni prije mjere, a prva mjera pise uz svaki.
import { describe, expect, it } from 'vitest';
import { captionsOf, checkAnnouncements, checkElements, coreDocFromParagraphs, type CoreDoc } from '../src/core/index.ts';
import * as elementi from './fixtures/cjelina/elementi';
import * as najave from './fixtures/cjelina/najave';
import { odlomci } from './fixtures/cjelina/rad';

const NAJVISE_LAZNIH_NA_100 = 2;
type Rad = readonly string[];
type Provjera = (r: Rad) => string[];

const doc = (r: Rad): CoreDoc => coreDocFromParagraphs(odlomci(r));
const jedinstveno = (x: readonly string[]) => [...new Set(x)].sort();
const najava: Provjera = (r) => jedinstveno(checkAnnouncements(doc(r)).map((f) => f.id.replace('announced-', '')));
const spomen: Provjera = (r) => checkElements(doc(r)).filter((f) => f.id === 'caption-unreferenced').map((f) => `${f.values.kind} ${f.values.number}`).sort();

function izmjeri(provjera: Provjera, ispravni: readonly Rad[], pogresni: readonly (readonly [string, readonly string[], Rad])[]) {
  const lazni = ispravni.filter((r) => provjera(r).length > 0).map((r) => `${r.slice(0, 2).join(' / ')} -> ${provjera(r).join(', ')}`);
  const promaseni = pogresni.filter(([, ocekivano, r]) => provjera(r).join() !== jedinstveno(ocekivano).join()).map(([opis, , r]) => `${opis} -> ${provjera(r).join(', ')}`);
  return { lazni, promaseni, lazniNa100: (lazni.length / ispravni.length) * 100 };
}

const SKUPOVI = [
  ['najave, prvi skup', najava, najave.ISPRAVNI, najave.POGRESNI],
  ['najave, drugi skup', najava, najave.DRUGI_ISPRAVNI, najave.DRUGI_POGRESNI],
  ['najave, treci skup', najava, najave.TRECI_ISPRAVNI, najave.TRECI_POGRESNI],
  ['najave, cetvrti skup', najava, najave.CETVRTI_ISPRAVNI, najave.CETVRTI_POGRESNI],
  ['najave, peti skup', najava, najave.PETI_ISPRAVNI, najave.PETI_POGRESNI],
  ['spomen, prvi skup', spomen, elementi.ISPRAVNI, elementi.POGRESNI],
  ['spomen, drugi skup', spomen, elementi.DRUGI_ISPRAVNI, elementi.DRUGI_POGRESNI],
  ['spomen, treci skup', spomen, elementi.TRECI_ISPRAVNI, elementi.TRECI_POGRESNI],
] as const;

/**
 * Usamljena recenica bez broja poglavlja, dijela istrazivanja i drugih najava NAMJERNO nije nalaz: jednako glasi
 * recenica o poglavlju romana ili propisa. Popis smije samo padati.
 */
const POZNATI_PROPUSTI = ['naslovi bez brojeva', 'obrnuti red', 'od do', 'naslov uvodna razmatranja', 'objasnjava', 'analizira', 'prezentira', 'nakon toga', 'stanje nadzora', 'usamljena najava bez potvrde'];

describe('natpisi', () => {
  it('redak popisa i recenica koja pocinje oznakom nisu natpis', () => {
    const naslovi = captionsOf(doc(['Popis slika', 'Slika 1. Karta', 'Slika 2. Tlocrt\t9', '# Uvod', 'Slika 1 prikazuje područje.', 'Slika 1. Karta', 'Slika 2: tlocrt.', 'Tablica 3.1 Dob']));
    expect(naslovi.map((c) => [c.kind, c.number, c.block, c.description])).toEqual([['figure', '1', 6, 'Karta'], ['figure', '2', 7, 'tlocrt.'], ['table', '3.1', 8, 'Dob']]);
  });
});

describe('provjere cjeline rada: ogledni skup', () => {
  it('prvi skupovi su dovoljno veliki i bez duplikata', () => {
    for (const s of [najave, elementi]) {
      expect(s.ISPRAVNI.length).toBeGreaterThanOrEqual(40);
      expect(s.POGRESNI.length).toBeGreaterThanOrEqual(15);
      const svi = [...s.ISPRAVNI, ...s.DRUGI_ISPRAVNI, ...s.TRECI_ISPRAVNI, ...[...s.POGRESNI, ...s.DRUGI_POGRESNI, ...s.TRECI_POGRESNI].map(([, , r]) => r)].map((r) => r.join('\n'));
      expect(new Set(svi).size).toBe(svi.length);
    }
  });

  it.each(SKUPOVI)('%s: bez laznog i bez propustenog', (_ime, provjera, ispravni, pogresni) => {
    const m = izmjeri(provjera, ispravni, pogresni);
    expect(m.lazni).toEqual([]);
    expect(m.lazniNa100).toBeLessThanOrEqual(NAJVISE_LAZNIH_NA_100);
    expect(m.promaseni.filter((x) => !POZNATI_PROPUSTI.some((p) => x === `${p} -> `))).toEqual([]);
  });

  it('negativna kontrola: mjera vidi provjeru koja javlja sve i provjeru koja suti', () => {
    for (const [, , ispravni, pogresni] of SKUPOVI) {
      expect(izmjeri(() => ['x'], ispravni, pogresni).lazniNa100).toBe(100);
      expect(izmjeri(() => [], ispravni, pogresni).promaseni).toHaveLength(pogresni.length);
    }
  });
});
