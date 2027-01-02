// @vitest-environment node
// L9: mjera propustenog i laznog po izrazu nad oglednim skupom i jedini popis stilskih izraza.
import { describe, it, expect } from 'vitest';
import { registerLint, registerSpots, KIND_PRVO_LICE, type RegisterFinding } from '../src/audits/register';
import { superlinear } from './helpers/growth';
import { ISPRAVNE, POGRESNE } from './fixtures/register/corpus';

const NAJVISE_LAZNIH_NA_100 = 2;

/** Pogresne recenice koje popis NAMJERNO ne hvata. Popis smije samo padati. */
const POZNATI_PROPUSTI: Readonly<Record<string, readonly string[]>> = {
  // "puno vode" i "puno ime" imaju isti oblik; bez rjecnika roda ne razlikuju se
  'kolokvijalizam/puno': ['U naselju se troši puno vode.'],
  // "vezano uz" usred surecenice najcesce je pravilan pridjev
  'kolokvijalizam/vezano': ['Literatura je oskudna, a vezano uz temu nema ni podataka.'],
  // "sam" odvojen od glagola ili ispred njega mogao bi biti i zamjenica
  'prvo-lice/perfekt': ['U radu sam analizirala tri romana.'],
};

function izmjeri(lint: (p: string[]) => RegisterFinding[]) {
  const propusteno: Record<string, string[]> = {};
  for (const [pravilo, recenice] of Object.entries(POGRESNE)) {
    propusteno[pravilo] = recenice.filter((s) => !lint([s]).some((f) => f.kind === pravilo.split('/')[0]));
  }
  const lazni = ISPRAVNE.flatMap((s) => lint([s]).map((f) => `${f.kind}: ${s}`));
  return { propusteno, lazni, lazniNa100: (lazni.length / ISPRAVNE.length) * 100 };
}

describe('registar: ogledni skup', () => {
  const mjera = izmjeri((p) => registerLint(p));

  it('skup je dovoljno velik i bez duplikata', () => {
    expect(ISPRAVNE.length).toBeGreaterThanOrEqual(90);
    expect(new Set(ISPRAVNE).size).toBe(ISPRAVNE.length);
  });

  it('propusta se tocno ono sto je imenovano', () => {
    for (const [pravilo, recenice] of Object.entries(mjera.propusteno)) {
      expect(recenice, pravilo).toEqual(POZNATI_PROPUSTI[pravilo] ?? []);
    }
  });

  it('lazni nalazi su unutar granice i imenovani', () => {
    expect(mjera.lazni).toEqual([]);
    expect(mjera.lazniNa100).toBeLessThanOrEqual(NAJVISE_LAZNIH_NA_100);
  });

  it('negativna kontrola: mjera vidi i lint koji sve oznacava i lint koji ne radi nista', () => {
    const sve = izmjeri((p) => [{ paragraphIndex: 0, kind: 'kolokvijalizam', excerpt: p[0], suggestion: '' }]);
    expect(sve.lazniNa100).toBe(100);
    const nista = izmjeri(() => []);
    for (const [pravilo, recenice] of Object.entries(POGRESNE)) expect(nista.propusteno[pravilo]).toEqual(recenice);
  });
});

describe('registerSpots: popis za editor', () => {
  it('vraca tocan polozaj, oblik iz teksta i zamjene', () => {
    const text = 'Nova je metoda Puno bolja i to dokazuje razliku, a opisat ću je niže.';
    const spots = registerSpots(text);
    expect(spots.map((s) => [s.kind, s.word, s.alts])).toEqual([
      ['colloquial', 'Puno', ['mnogo', 'znatno']],
      ['absolute', 'dokazuje', ['upućuje na', 'pokazuje']],
      ['first-person', 'opisat ću', []],
    ]);
    for (const s of spots) expect(text.slice(s.from, s.to)).toBe(s.word);
  });

  it('zna svaki izraz koji je editor dosad imao u vlastitom popisu', () => {
    const editor = {
      colloquial: ['jako', 'puno', 'stvarno', 'u biti', 'dosta', 'super'],
      absolute: ['dokazuje', 'dokazuju', 'uvijek', 'nikad', 'nikada', 'svi', 'sigurno', 'nedvojbeno', 'očito'],
      'first-person': ['mislim', 'smatram', 'analizirat ću', 'istražit ću', 'pokušat ću'],
    };
    for (const [kind, words] of Object.entries(editor)) {
      for (const word of words) {
        const [spot, ...rest] = registerSpots(`Ovdje ${word} radi.`);
        expect([spot?.kind, spot?.word, rest.length], word).toEqual([kind, word, 0]);
        expect(spot.alts.length, word).toBeGreaterThan(0);
      }
    }
  });

  it('kategoricne izraze registerLint ne prijavljuje', () => {
    expect(registerLint(['Ovo uvijek dokazuje da svi sigurno znaju.'])).toEqual([]);
  });

  it('radi u vremenu razmjernom duljini teksta', () => {
    const mjeri = (unit: string) => (size: number) => {
      const text = unit.repeat(size);
      const start = performance.now();
      registerSpots(text);
      return performance.now() - start;
    };
    for (const unit of ['a', 'puno „', 'sam ću ', '"', '„a', 'stvarno aaaaaaa ']) expect(superlinear(mjeri(unit), 20_000), unit).toBeNull();
  }, 30_000);
});

describe('prvo lice prema uputi fakulteta', () => {
  const tekst = ['Rad ima tri dijela.', 'Smatram da je zakon jasan.'];
  const prvo = (firstPerson?: 'allowed' | 'avoid') => registerLint(tekst, { firstPerson }).filter((f) => f.kind === KIND_PRVO_LICE);

  it('uputa dopusta: nalaza nema', () => expect(prvo('allowed')).toEqual([]));
  it('uputa trazi bezlicni oblik: nalaz to kaze', () => {
    expect(prvo('avoid')).toMatchObject([{ paragraphIndex: 1, count: 1, suggestion: 'prvo lice jednine (1 mjesto); uputa tvojeg fakulteta traži bezlični oblik ili treće lice' }]);
  });
  it('bez podatka: poziv na provjeru, kao dosad', () => {
    expect(prvo()[0].suggestion).toBe('prvo lice jednine (1 mjesto); mnoge upute traže bezlični oblik ili treće lice, provjeri uputu kolegija');
  });
});
