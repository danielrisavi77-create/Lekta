// @vitest-environment node
// L5: mjera propustenog i laznog po pravilu nad oglednim skupom (tests/fixtures/grammar-hr/corpus.ts).
import { describe, it, expect } from 'vitest';
import { grammarLint, type GrammarFinding } from '../src/audits/grammar-hr';
import { ISPRAVNE, POGRESNE } from './fixtures/grammar-hr/corpus';

const NAJVISE_LAZNIH_NA_100 = 2;

/** Pogresne recenice koje pravilo NAMJERNO ne hvata. Popis smije samo padati. */
const POZNATI_PROPUSTI: Readonly<Record<string, readonly string[]>> = {
  // case-sensitive zbog prezimena i naslova: recenicno-inicijalni oblici se propustaju
  'ne-spojeno': ['Neznam kako protumačiti nalaz.'],
  srbizam: ['Takođe se navodi izvor.', 'Uticaj medija je velik.'],
  // "Mi, autori, mogli bi": umetnuta apozicija, trazi sintaksu
  'kondicional/mi': ['Mi, autori, mogli bi zaključiti da je tako.'],
  // "pr" je skup pa se ne prijavljuje; "sifram" nema nastavak instrumentala koji pravilo priznaje
  's-sa/suglasnik': ['Usporedba sa prethodnim valom nije moguća.', 'Tablica s šifram nije priložena.'],
};

function izmjeri(lint: (p: string[]) => GrammarFinding[]) {
  const propusteno: Record<string, string[]> = {};
  for (const [pravilo, recenice] of Object.entries(POGRESNE)) {
    const kind = pravilo.split('/')[0];
    propusteno[pravilo] = recenice.filter((s) => !lint([s]).some((f) => f.kind === kind));
  }
  const lazni = ISPRAVNE.flatMap((s) => lint([s]).map((f) => `${f.kind}: ${s}`));
  return { propusteno, lazni, lazniNa100: (lazni.length / ISPRAVNE.length) * 100 };
}

describe('grammar-hr: ogledni skup', () => {
  const mjera = izmjeri(grammarLint);

  it('skup je dovoljno velik i bez duplikata', () => {
    expect(ISPRAVNE.length).toBeGreaterThanOrEqual(150);
    expect(new Set(ISPRAVNE).size).toBe(ISPRAVNE.length);
  });

  it('nijedno pravilo ne propusta nista osim poznatog', () => {
    for (const [kind, recenice] of Object.entries(mjera.propusteno)) {
      const novi = recenice.filter((s) => !(POZNATI_PROPUSTI[kind] ?? []).includes(s));
      expect(novi, kind).toEqual([]);
    }
  });

  it('lazni nalazi su unutar granice i imenovani', () => {
    expect(mjera.lazni).toEqual([]);
    expect(mjera.lazniNa100).toBeLessThanOrEqual(NAJVISE_LAZNIH_NA_100);
  });

  it('negativna kontrola: mjera vidi i lint koji sve oznacava i lint koji ne radi nista', () => {
    const sve = izmjeri((p) => [{ paragraphIndex: 0, kind: 'zarez', excerpt: p[0], suggestion: '' }]);
    expect(sve.lazniNa100).toBe(100);
    const nista = izmjeri(() => []);
    for (const [kind, recenice] of Object.entries(POGRESNE)) expect(nista.propusteno[kind]).toEqual(recenice);
  });
});
