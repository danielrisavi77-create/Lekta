// @vitest-environment node
/**
 * `src/repair/page-tail.ts` zamjenjuje tri regularna izraza koji su bili kvadratni (ili gori) u
 * duljini odlomka. Referenca su DOSLOVNI stari izrazi: svaka razlika u ishodu je pad.
 */
import { describe, expect, it } from 'vitest';
import { hasTocEntryTail, hasTocLeader, matchPageTail, runPageNumber } from '../src/repair/page-tail';

const OLD_PAGE_TAIL = /^(.*\p{L}.*?)\s+(\d{1,4})\s*$/u;
const OLD_RUN_PAGE_TAIL = /\p{L}.*?\s+(\d{1,3})\s*$/u;
const OLD_TOC_LEADER = /[.…]{3,}[\s.…]*\d{0,4}\s*$/u;
const OLD_TOC_ENTRY_TAIL = /\t[.\s…]*\d+\s*$/;

type Impl = { page: (s: string) => readonly string[] | null; run: (s: string) => number | null; leader: (s: string) => boolean; entry: (s: string) => boolean };
const REAL: Impl = { page: matchPageTail, run: runPageNumber, leader: hasTocLeader, entry: hasTocEntryTail };

function differences(impl: Impl, inputs: Iterable<string>): string[] {
  const out: string[] = [];
  for (const text of inputs) {
    const page = text.match(OLD_PAGE_TAIL);
    const run = text.match(OLD_RUN_PAGE_TAIL);
    const got = [impl.page(text)?.slice(1) ?? null, impl.run(text), impl.leader(text), impl.entry(text)];
    const want = [page ? [page[1], page[2]] : null, run ? Number(run[1]) : null, OLD_TOC_LEADER.test(text), OLD_TOC_ENTRY_TAIL.test(text)];
    if (JSON.stringify(got) !== JSON.stringify(want)) out.push(`${JSON.stringify(text)}: ${JSON.stringify(got)} umjesto ${JSON.stringify(want)}`);
  }
  return out;
}

/** Znakovi na kojima se stari izraz mogao ponasati neocito. */
const ATOMS = [
  'a', 'Š', 'đ', '𝒜', '\uD835', '3', '12', '2030', '12345', '٣', '²', ' ', '  ', '\t', '\u00a0', '\u2009', '\ufeff', '\u200b',
  '\n', '\r', '\u2028', '.', '...', '…', '……', '-', '\u2013', '\u2014', ',', ':', '_', '·', ')', '\u0301',
];

/** Svi nizovi do tri atoma, pa deterministicki uzorak duljih. */
function* corpus(): Generator<string> {
  yield '';
  for (const a of ATOMS) {
    yield a;
    for (const b of ATOMS) {
      yield a + b;
      for (const c of ATOMS) yield a + b + c;
    }
  }
  let seed = 20261222;
  const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  for (let i = 0; i < 60_000; i++) {
    let s = '';
    for (let k = 4 + next(9); k > 0; k--) s += ATOMS[next(ATOMS.length)];
    yield s;
  }
}

const REALISTIC = [
  '1. Uvod 3', '1. Uvod\t3', '2.1. Pojmovni okvir ......... 14', 'Zaključak … … … 9', 'Agenda 2030', 'Agenda 2030.', 'Sažetak',
  'Tablica 1. Broj ispitanika 120', 'Uvod\n3', 'Uvod\nu temu 3', '12 34', '... 3 4', 'Potpis ............ (mjesto)', 'str. 5–12', 'Prilog\u00a0A\u00a07 ',
];

describe('page-tail: isti ishod kao stari izrazi', () => {
  it('na svim kratkim nizovima rubnih znakova, uzorku duljih i stvarnim oblicima', () => {
    expect(differences(REAL, corpus()).slice(0, 5)).toEqual([]);
    expect(differences(REAL, REALISTIC)).toEqual([]);
  });

  it('korpus stvarno pogadja oba ishoda svakog izraza', () => {
    const all = [...corpus()];
    for (const re of [OLD_PAGE_TAIL, OLD_RUN_PAGE_TAIL, OLD_TOC_LEADER, OLD_TOC_ENTRY_TAIL]) {
      const hits = all.filter((s) => re.test(s)).length;
      expect(hits).toBeGreaterThan(500);
      expect(all.length - hits).toBeGreaterThan(500);
    }
  });

  it('negativna kontrola: ocita pojednostavljenja daju razliku', () => {
    // Bez zabrane prijeloma retka u naslovu.
    expect(differences({ ...REAL, page: (s) => { const m = s.match(/^([\s\S]*\p{L}[\s\S]*?)\s+(\d{1,4})\s*$/u); return m ? [...m] : null; } }, corpus())).not.toEqual([]);
    // Slovo bilo gdje, ne u zadnjem retku.
    expect(differences({ ...REAL, run: (s) => { const m = matchPageTail(s.replace(/[\n\r\u2028]/g, ' ')); return m && m[2].length <= 3 ? Number(m[2]) : null; } }, corpus())).not.toEqual([]);
    // Tri tocke razdvojene razmakom nisu vodilica.
    expect(differences({ ...REAL, leader: (s) => /(?:[.…]\s*){3}\d{0,4}\s*$/u.test(s) }, corpus())).not.toEqual([]);
    // Obican razmak nije tabulator.
    expect(differences({ ...REAL, entry: (s) => /\s[.\s…]*\d+\s*$/.test(s) }, corpus())).not.toEqual([]);
  });
});

describe('page-tail: dug odlomak', () => {
  /**
   * Bez mjerenja omjera vremena: ulazi su toliko dugi da bi kvadratni prolaz trajao satima, a
   * linearni traje milisekunde. Zadano vrijeme testa je zato siguran signal i na sporom stroju.
   */
  const N = 2_000_000;
  it.each([
    ['obican tekst', 'rijec '.repeat(N / 6)],
    ['tekst pa tocka', 'rijec '.repeat(N / 6) + '3.'],
    ['tocke pa tekst', '.'.repeat(N) + ' (potpis)'],
    ['razmaci', 'a' + ' '.repeat(N) + 'b'],
    ['znamenke', 'a ' + '1'.repeat(N)],
    ['tabulatori', 'a' + '\t'.repeat(N) + 'b'],
    ['prijelomi retka', 'a\n'.repeat(N / 2) + '- 3'],
  ])('%s: linearno', (_ime, text) => {
    expect(matchPageTail(text)).toBeNull();
    expect(runPageNumber(text)).toBeNull();
    expect(hasTocLeader(text)).toBe(false);
    expect(hasTocEntryTail(text)).toBe(false);
  });

  it('stavka sadrzaja smije zavrsiti rimskim brojem stranice', () => {
    expect(['1.\tUvod\ti', 'Predgovor\t.... xiv', '\tiv'].map(hasTocEntryTail)).toEqual([true, true, true]);
    expect(['1. Uvod i', 'Stupac\trazvoj', 'tekst\tali'].map(hasTocEntryTail)).toEqual([false, false, false]);
  });
});
