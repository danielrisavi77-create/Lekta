// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildSourceOverlapReport, splitAtStopPhrases, wordsOf } from '../src/analysis/source-overlap';
import { STOP_PHRASES } from '../src/analysis/source-overlap-stop-phrases';
import { withMutants, once } from './helpers/source-mutant';

const KOPIJA =
  'Pametni gradovi koriste senzore i digitalne platforme kako bi nadzirali promet, potrošnju energije i kvalitetu zraka te na temelju prikupljenih podataka planirali ulaganja u komunalnu infrastrukturu.';
const FORMULE_IZVOR =
  'U ovom radu na temelju provedenog istraživanja može se zaključiti da rezultati istraživanja pokazuju da su službe slabo povezane i da je potrebna bolja koordinacija između odjela.';
const FORMULE_RAD =
  'Cilj ovog rada je analizirati cijene stanova u Splitu. U ovom radu na temelju provedenog istraživanja može se zaključiti da rezultati istraživanja pokazuju da potražnja nadmašuje ponudu u svim gradskim četvrtima.';
const sources = [
  { fileName: 'a.docx', paragraphs: [KOPIJA] },
  { fileName: 'b.docx', paragraphs: [FORMULE_IZVOR] },
];

describe('popis stop fraza', () => {
  it('ima 20-40 normaliziranih fraza (isti oblik kao wordsOf), bez duplikata', () => {
    expect(STOP_PHRASES.length).toBeGreaterThanOrEqual(20);
    expect(STOP_PHRASES.length).toBeLessThanOrEqual(40);
    for (const p of STOP_PHRASES) expect(wordsOf(p).join(' ')).toBe(p);
    expect(new Set(STOP_PHRASES).size).toBe(STOP_PHRASES.length);
  });

  it('splitAtStopPhrases izbacuje najduzu frazu i reze niz', () => {
    const segs = splitAtStopPhrases(wordsOf('Uvod. U ovom radu na temelju provedenog istraživanja može se zaključiti da gradovi rastu.'));
    expect(segs).toEqual([['uvod'], ['da', 'gradovi', 'rastu']]);
  });
});

describe('stop fraze u detekciji preklapanja', () => {
  const run = (text: string, mod: any = { buildSourceOverlapReport }) =>
    mod.buildSourceOverlapReport([{ index: 1, text }], sources);

  it('odlomak koji dijeli samo formulaicne fraze nije oznacen', () => {
    expect(run(FORMULE_RAD).findings).toHaveLength(0);
  });

  it('stvarno kopiranje je i dalje oznaceno, takodjer kad je ugradjeno medju formulaicne fraze', () => {
    expect(run(KOPIJA).flaggedCount).toBe(1);
    const umetnuto = `U ovom radu ${KOPIJA} Rezultati istraživanja pokazuju da je to tako.`;
    const r = run(umetnuto);
    expect(r.flaggedCount).toBe(1);
    expect(r.findings[0].bestMatch?.sourceFileName).toBe('a.docx');
  });

  it('mutacija: bez stop fraza (maskiranje iskljuceno) formulaicni odlomak postaje nalaz', async () => {
    const baseline = run(FORMULE_RAD).findings.length;
    const mutated = await withMutants(
      [{ relative: 'src/analysis/source-overlap.ts', mutate: (s) => once(s, 'const stop = options.ignoreStopPhrases !== false;', 'const stop = false;') }],
      (mod) => run(FORMULE_RAD, mod).findings.length,
    );
    expect(baseline).toBe(0);
    expect(mutated).toBeGreaterThan(0);
  });
});
