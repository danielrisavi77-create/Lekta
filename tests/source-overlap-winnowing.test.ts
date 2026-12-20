// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildSourceOverlapReport, maskedFingerprintSet, ngramKeySet, winnowPositions, DEFAULT_WINNOW_WINDOW } from '../src/analysis/source-overlap';
import { withMutants, once } from './helpers/source-mutant';

/** Deterministicki PRNG (mulberry32), bez Math.random. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const vocab = (size: number) => Array.from({ length: size }, (_, i) => `rijec${i.toString(36).replace(/\d/g, (d) => 'abcdefghij'[Number(d)])}`);
const WORDS = vocab(3000); // samo slova, pa prolaze wordsOf i u izvjestajnom testu

interface Case { source: string[]; paragraph: string[]; runLen: number }

/** Izvor i odlomak s tocno jednim zajednickim nizom zadane duljine na nasumicnim pozicijama. */
function makeCase(seed: number, runLen: number): Case {
  const r = rng(seed);
  const pick = (n: number) => Array.from({ length: n }, () => WORDS[Math.floor(r() * 1000)]);
  const enc = (n: number) => n.toString(10).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]);
  let counter = 0;
  const pad = (n: number, prefix: string) => Array.from({ length: n }, () => `${prefix}${enc(counter++)}`);
  const run = pick(runLen);
  const sp = Math.floor(r() * 30);
  const pp = Math.floor(r() * 30);
  return {
    source: [...pad(sp, 'zs'), ...run, ...pad(40 - sp, 'zs')],
    paragraph: [...pad(pp, 'zp'), ...run, ...pad(40 - pp, 'zp')],
    runLen,
  };
}

/** Neovisna provjera klase ulaza: najdulji zajednicki neprekinuti niz rijeci (O(n*m), male duljine). */
function longestCommonRun(a: string[], b: string[]): number {
  let best = 0;
  const prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    for (let j = b.length; j >= 1; j--) {
      prev[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : 0;
      if (prev[j] > best) best = prev[j];
    }
  }
  return best;
}

const sharesFingerprint = (c: Case, k: number, w: number, mod?: any) => {
  const fp = (mod?.maskedFingerprintSet ?? maskedFingerprintSet) as typeof maskedFingerprintSet;
  const s = fp(c.source, k, w, false);
  return [...fp(c.paragraph, k, w, false)].some((h) => s.has(h));
};

const PAIRS: Array<[number, number]> = [[8, 4], [8, 1], [8, 2], [5, 3], [8, 7]];

describe('winnowing: generator dokazano proizvodi ciljanu klasu', () => {
  it('svaki generirani slucaj ima zajednicki niz tocno zadane duljine, a rubni (L = k+w-2) ga nema dovoljno', () => {
    for (const [k, w] of PAIRS) {
      for (let seed = 1; seed <= 20; seed++) {
        const atLimit = makeCase(seed, k + w - 1);
        expect(longestCommonRun(atLimit.source, atLimit.paragraph)).toBe(k + w - 1);
        const below = makeCase(seed, k + w - 2);
        expect(longestCommonRun(below.source, below.paragraph)).toBe(k + w - 2);
      }
    }
  });

  it('ispod granice garancije postoje promasaji (test je osjetljiv), na granici ih nema', () => {
    let missesBelow = 0;
    for (let seed = 1; seed <= 200; seed++) {
      if (!sharesFingerprint(makeCase(seed, 8 + 4 - 2), 8, 4)) missesBelow++;
    }
    expect(missesBelow).toBeGreaterThan(0);
  });
});

describe('winnowing: garancija (svaki zajednicki niz >= k+w-1 rijeci ima zajednicki otisak)', () => {
  it('drzi na generiranim slucajevima za vise (k, w) i duljina', () => {
    let checked = 0;
    for (const [k, w] of PAIRS) {
      for (const extra of [0, 1, 5, 20]) {
        for (let seed = 1; seed <= 60; seed++) {
          const c = makeCase(seed * 7 + extra, k + w - 1 + extra);
          expect(longestCommonRun(c.source, c.paragraph)).toBeGreaterThanOrEqual(k + w - 1);
          expect(sharesFingerprint(c, k, w), `k=${k} w=${w} extra=${extra} seed=${seed}`).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBe(PAIRS.length * 4 * 60);
  });

  it('mutacija: odabir minimuma po nepreklapajucim blokovima (kriva shema) krsi garanciju', async () => {
    const baselineAll = Array.from({ length: 200 }, (_, i) => sharesFingerprint(makeCase(i + 1, 11), 8, 4)).every(Boolean);
    const mutatedMisses = await withMutants(
      [{ relative: 'src/analysis/source-overlap.ts', mutate: (s) => once(s, 'start + win <= hashes.length; start++) {', 'start + win <= hashes.length; start += win) {') }],
      (mod) => Array.from({ length: 200 }, (_, i) => sharesFingerprint(makeCase(i + 1, 11), 8, 4, mod)).filter((x) => !x).length,
    );
    expect(baselineAll).toBe(true);
    expect(mutatedMisses).toBeGreaterThan(0);
  });

  it('mutacija: minimum se bira samo kad je na kraju prozora (prozori bez odabira) krsi garanciju', async () => {
    const misses = await withMutants(
      [{ relative: 'src/analysis/source-overlap.ts', mutate: (s) => once(s, 'if (m !== last) {', 'if (m !== last && m === start + win - 1) {') }],
      (mod) => Array.from({ length: 200 }, (_, i) => sharesFingerprint(makeCase(i + 1, 11), 8, 4, mod)).filter((x) => !x).length,
    );
    expect(misses).toBeGreaterThan(0);
  });

  it('winnowPositions bira minimum prozora (desnije kod izjednacenja)', () => {
    // winnowPositions mora birati minimum prozora, desnije kod izjednacenja
    expect(winnowPositions([5, 3, 9, 3, 7, 8], 3)).toEqual([1, 3]);
    expect(winnowPositions([9, 1, 9, 9, 9, 0], 3)).toEqual([1, 4, 5]);
    expect(winnowPositions([4], 3)).toEqual([0]);
    expect(winnowPositions([], 3)).toEqual([]);
  });
});

describe('winnowing: determinizam i semantika izvjestaja', () => {
  it('otisci su deterministicki (dva poziva daju isti skup)', () => {
    const w = makeCase(3, 30).source;
    expect([...maskedFingerprintSet(w, 8, 4, false)]).toEqual([...maskedFingerprintSet(w, 8, 4, false)]);
  });

  it('w=1 odabire svaki n-gram (jednak broj kao nekadasnji skup osmograma)', () => {
    const w = makeCase(4, 50).source;
    expect(maskedFingerprintSet(w, 8, 1, false).size).toBe(ngramKeySet(w, 8).size);
  });

  it('kopiran niz >= 2w+k-1 rijeci uvijek je oznacen u izvjestaju (zadano w, prag 2)', () => {
    const k = 8;
    const w = DEFAULT_WINNOW_WINDOW;
    for (let seed = 1; seed <= 80; seed++) {
      const c = makeCase(seed, 2 * w + k - 1);
      const report = buildSourceOverlapReport(
        [{ index: 1, text: c.paragraph.join(' ') }],
        [{ fileName: 'izvor.docx', paragraphs: [c.source.join(' ')] }],
      );
      expect(report.flaggedCount, `seed=${seed}`).toBe(1);
    }
  });
});

describe('winnowing: velicina indeksa na velikom generiranom izvoru', () => {
  it('indeks otisaka je manji od skupa svih osmograma (mjerenje se ispisuje)', () => {
    const r = rng(42);
    const words = Array.from({ length: 400_000 }, () => WORDS[Math.floor(r() * WORDS.length)]);
    const before = ngramKeySet(words, 8);
    let beforeChars = 0;
    for (const key of before) beforeChars += key.length;
    const after = maskedFingerprintSet(words, 8, DEFAULT_WINNOW_WINDOW, false);
    const afterBytes = after.size * 8; // number = 8 B, bez overheada Set-a
    const beforeBytes = beforeChars * 2; // UTF-16, bez overheada stringa/Seta
    // eslint-disable-next-line no-console
    console.log(
      `[winnowing-mjerenje] rijeci=${words.length} osmograma(prije)=${before.size} otisaka(poslije)=${after.size} ` +
        `omjer=${(after.size / before.size).toFixed(3)} kljucevi_prije=${(beforeBytes / 1e6).toFixed(1)}MB otisci_poslije=${(afterBytes / 1e6).toFixed(2)}MB`,
    );
    expect(after.size).toBeLessThan(before.size * 0.75);
    expect(afterBytes).toBeLessThan(beforeBytes / 10);
  });
});
