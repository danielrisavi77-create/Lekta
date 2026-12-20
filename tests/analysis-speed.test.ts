/**
 * T57: gard brzine analize (savjetodavna mjera, ne dira analizator). Dokazuje: percentil, ratchet nad
 * omjerom p95/kalibracija i negativnu kontrolu (umjetno usporenje obara gard, tocno za usporeni dokument).
 * Cisti baseline nad stvarnom analizom vrti `measure-analysis-speed.mts --check` (savjetodavno: ovisi o stroju).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TOLERANCE, SPEED_FIXTURES, baselineFrom, measureSpeed, percentile, speedProblems, type SpeedReport,
} from '../scripts/analysis-speed-core.mts';

const ROOT = process.cwd();
const artifact = JSON.parse(readFileSync(join(ROOT, 'docs/generated/analysis-speed.json'), 'utf8'));

describe('mjera brzine analize (T57)', () => {
  it('percentil: najblizi rang, prazan uzorak pada', () => {
    const v = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(v, 50)).toBe(10);
    expect(percentile(v, 95)).toBe(19);
    expect(percentile([5], 95)).toBe(5);
    expect(() => percentile([], 95)).toThrow();
  });

  it('artefakt: baza pokriva tocno fiksni skup fixtura s brojkama > 0', () => {
    expect(Object.keys(artifact.baseline.docs).sort()).toEqual([...SPEED_FIXTURES].sort());
    for (const v of [...Object.values(artifact.baseline.docs), artifact.baseline.total]) expect(v).toBeGreaterThan(0);
    expect(artifact.tolerance).toEqual(DEFAULT_TOLERANCE);
  });

  it('ratchet: unutar tolerancije cisto, preko nje tocan popis (po id-u dokumenta)', () => {
    const base = artifact.baseline as ReturnType<typeof baselineFrom>;
    const mk = (docMul: Record<string, number>, totalMul: number): SpeedReport => ({
      runs: 1, calibrationMs: 30,
      docs: SPEED_FIXTURES.map((id) => ({ id, samples: 1, p50: 1, p95: 1, max: 1, ratioP95: base.docs[id] * (docMul[id] ?? 1) })),
      total: { samples: 6, p50: 1, p95: 1, ratioP95: base.total * totalMul },
    });
    expect(speedProblems(mk({}, 1), base)).toEqual([]);
    expect(speedProblems(mk({ [SPEED_FIXTURES[0]]: DEFAULT_TOLERANCE.perDoc - 0.01 }, DEFAULT_TOLERANCE.total - 0.01), base)).toEqual([]);
    const bad = speedProblems(mk({ [SPEED_FIXTURES[2]]: DEFAULT_TOLERANCE.perDoc + 0.5 }, DEFAULT_TOLERANCE.total + 0.5), base);
    expect(bad).toHaveLength(2);
    expect(bad[0]).toContain(SPEED_FIXTURES[2]);
    expect(bad[1]).toContain('ukupno');
    const missing = { ...mk({}, 1), docs: mk({}, 1).docs.slice(1) };
    expect(speedProblems(missing, base)).toEqual([`${SPEED_FIXTURES[0]}: nije izmjeren`]);
  });

  it('pad fixture ili prazan popis obara mjerenje (ne preskace se, nema djelomicnog broja)', { timeout: 60_000 }, async () => {
    await expect(measureSpeed(ROOT, { runs: 2, only: [] })).rejects.toThrow();
    await expect(measureSpeed(ROOT, { runs: 2, only: ['ne-postoji--fixture'] })).rejects.toThrow();
    await expect(measureSpeed(ROOT, { runs: 1 })).rejects.toThrow('runs');
  });

  it('negativna kontrola: umjetno usporenje stvarne analize obara gard, nedirnuti dokument ne', { timeout: 90_000 }, async () => {
    const only = [SPEED_FIXTURES[0], SPEED_FIXTURES[2]];
    const slow = await measureSpeed(ROOT, { runs: 2, slowMs: 6000, only: [SPEED_FIXTURES[0]] });
    expect(slow.docs[0].samples).toBe(2);
    expect(slow.docs[0].p95).toBeGreaterThan(6000);
    const base = artifact.baseline as ReturnType<typeof baselineFrom>;
    const sub = { docs: Object.fromEntries(only.map((i) => [i, base.docs[i]])), total: base.total };
    const problems = speedProblems({ ...slow, docs: slow.docs }, { docs: { [only[0]]: sub.docs[only[0]] }, total: sub.total });
    expect(problems.some((p) => p.startsWith(`${only[0]}: omjer p95`))).toBe(true);
    expect(problems.some((p) => p.startsWith('ukupno'))).toBe(true);
  });
});
