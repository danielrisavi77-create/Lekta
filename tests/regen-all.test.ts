// @vitest-environment node
/**
 * Gard nad `npm run regen:all` (jedna naredba za sve pecene artefakte).
 *
 * Testira se JEZGRA nad privremenim direktorijem i lazim prolazom, bez pravih generatora: stanja
 * koja su ovdje bitna (zastarjeli artefakt, generator koji nije idempotentan, redoslijed) u
 * stvarnom stablu se ne mogu naruciti. Pravi `--check` vrti CI posao `regen-check`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  STEPS,
  buildSteps,
  changedPaths,
  converge,
  formatCheckReport,
  outputsOf,
  restoreCosmetic,
  selectSteps,
  snapshotOutputs,
  uncoveredProjections,
} from '../scripts/regen-all-core.mjs';
import { PROJECTIONS } from '../scripts/projection-freshness-core.mjs';

interface Step { id: string; cmd: string; outputs: string[]; tier: string }
const steps = STEPS as Step[];

const tmpDirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lekta-regen-test-'));
  tmpDirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const idx = (id: string) => steps.findIndex((s) => s.id === id);

describe('popis i redoslijed koraka', () => {
  it('svaka registrirana projekcija ima korak s istom naredbom i svim izlazima', () => {
    expect(uncoveredProjections(PROJECTIONS, steps)).toEqual([]);
  });

  // NEGATIVNA KONTROLA: projekcija koju nijedan korak ne pokriva mora biti imenovana.
  it('nova projekcija bez koraka se prijavljuje', () => {
    const nova = { id: 'nova', artifacts: ['docs/generated/nova.json'], sources: [], regenerate: 'npm run nova' };
    expect(uncoveredProjections([...PROJECTIONS, nova], steps)).toEqual(['nova']);
  });

  it('buildSteps baca za projekciju koja ne postoji', () => {
    expect(() => buildSteps([], [{ id: 'x', projection: 'nema', tier: 'fast' }])).toThrow(/nema/);
  });

  it('korak ima id, naredbu, izlaze i razinu; id-evi su jedinstveni', () => {
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    for (const s of steps) {
      expect(s.cmd, s.id).toBeTruthy();
      expect(s.outputs.length, s.id).toBeGreaterThan(0);
      expect(['fast', 'heavy'], s.id).toContain(s.tier);
    }
  });

  // Redoslijed je ono sto alat postoji da cuva: ulaz generatora mora biti ispecen PRIJE njega.
  it('ulancani generatori idu iza svojih ulaza', () => {
    const prije: Array<[string, string]> = [
      ['closed-loop', 'faculty-matrix'],
      ['real-corpus', 'faculty-matrix'],
      ['faculty-matrix', 'real-corpus-backlog'],
      ['faculty-matrix', 'completion-ledger'],
      ['repair-coverage', 'completion-ledger'],
      ['scored-coverage', 'completion-ledger'],
      ['completion-ledger', 'profile-claims'],
      ['profile-rules-server', 'site-stats'],
      ['scored-coverage', 'site-stats'],
      ['verified-split', 'synthetic-corpus-manifest'],
      ['profile-runtime-maps', 'profile-rules-server'],
    ];
    for (const [a, b] of prije) {
      expect(idx(a), a).toBeGreaterThanOrEqual(0);
      expect(idx(b), b).toBeGreaterThanOrEqual(0);
      expect(idx(a), `${a} prije ${b}`).toBeLessThan(idx(b));
    }
  });

  it('--fast izbacuje samo tesku razinu, --only suzava i odbija nepoznat korak', () => {
    const fast = selectSteps(steps, { fast: true }) as Step[];
    expect(fast.length).toBeGreaterThan(0);
    expect(fast.length).toBeLessThan(steps.length);
    expect(fast.every((s) => s.tier === 'fast')).toBe(true);
    expect((selectSteps(steps, { only: ['worklist'] }) as Step[]).map((s) => s.id)).toEqual(['worklist']);
    expect(() => selectSteps(steps, { only: ['nema-tog'] })).toThrow(/nepoznat korak/);
    expect(outputsOf(steps).length).toBeGreaterThan(steps.length);
  });

  it('--list ispisuje sve korake i ne dira stablo', () => {
    const r = spawnSync(process.execPath, ['scripts/regen-all.mjs', '--list'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    for (const s of steps) expect(r.stdout).toContain(s.id);
  });
});

describe('usporedba: sto je promjena', () => {
  const prov = (x: number, at: string) => JSON.stringify({ x, generatedAt: at, generatedFromCommit: at });

  it('EOL i provenijencija nisu razlika, sadrzaj jest, nedostajuca datoteka jest', () => {
    const a = new Map<string, string | null>([['a.json', prov(1, 't1')], ['b.md', 'x\ny\n'], ['c.json', prov(1, 't1')], ['d', null]]);
    const b = new Map<string, string | null>([['a.json', prov(1, 't2')], ['b.md', 'x\r\ny\r\n'], ['c.json', prov(2, 't2')], ['d', 'novo']]);
    expect(changedPaths(a, b)).toEqual(['c.json', 'd']);
  });
});

describe('konvergencija do no-op prolaza', () => {
  function fixture() {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'out'), { recursive: true });
    fs.writeFileSync(path.join(root, 'out/a.json'), JSON.stringify({ v: 1 }) + '\n');
    fs.writeFileSync(path.join(root, 'out/b.json'), JSON.stringify({ v: 1 }) + '\n');
    const snapshot = () => snapshotOutputs(root, ['out']);
    return { root, snapshot };
  }

  // CISTI BASELINE: generatori daju isto sto je commitano, pa je vec prvi prolaz no-op.
  it('svjezi artefakti: jedan prolaz, nista zastarjelo', () => {
    const { snapshot } = fixture();
    const r = converge({ snapshot, runPass: () => {}, maxPasses: 3 });
    expect(r).toMatchObject({ converged: true, passes: 1, changed: [], unstable: [] });
    expect(formatCheckReport(r, 'npm run regen:all')).toContain('svjezi');
  });

  // NEGATIVNA KONTROLA: zastarjeli artefakt mora biti imenovan, uz tocno jednu naredbu za popravak.
  it('zastarjeli artefakt je prijavljen po imenu i konvergira u drugom prolazu', () => {
    const { root, snapshot } = fixture();
    const r = converge({
      snapshot,
      maxPasses: 3,
      runPass: () => fs.writeFileSync(path.join(root, 'out/b.json'), JSON.stringify({ v: 2 }) + '\n'),
    });
    expect(r.converged).toBe(true);
    expect(r.passes).toBe(2);
    expect(r.changed).toEqual(['out/b.json']);
    const report = formatCheckReport(r, 'npm run regen:all -- --fast');
    expect(report).toContain('ZASTARJELO 1 datoteka');
    expect(report).toContain('out/b.json');
    expect(report).not.toContain('out/a.json');
    expect(report.match(/npm run regen:all -- --fast/g)).toHaveLength(1);
  });

  // Redoslijed koraka: kasniji generator cita izlaz ranijeg. Krivi redoslijed treba dodatni prolaz,
  // ali alat ga NE smije proglasiti konvergiranim dok prolaz nije no-op.
  it('lanac od dva koraka konvergira tek kad prolaz ne mijenja nista', () => {
    const { root, snapshot } = fixture();
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(root, 'out', f), 'utf8')).v as number;
    const put = (f: string, v: number) => fs.writeFileSync(path.join(root, 'out', f), JSON.stringify({ v }) + '\n');
    const r = converge({
      snapshot,
      maxPasses: 3,
      runPass: () => {
        put('b.json', read('a.json') + 10); // b prije a: krivi redoslijed
        put('a.json', 2);
      },
    });
    expect(r.converged).toBe(true);
    expect(r.passes).toBe(3);
    expect(r.changed).toEqual(['out/a.json', 'out/b.json']);
  });

  it('generator koji se mijenja u svakom prolazu pada s popisom nestabilnih datoteka', () => {
    const { root, snapshot } = fixture();
    let n = 0;
    const r = converge({
      snapshot,
      maxPasses: 3,
      runPass: () => fs.writeFileSync(path.join(root, 'out/a.json'), JSON.stringify({ v: 100 + n++ }) + '\n'),
    });
    expect(r.converged).toBe(false);
    expect(r.passes).toBe(3);
    expect(r.unstable).toEqual(['out/a.json']);
    expect(formatCheckReport(r, 'npm run regen:all')).toContain('NIJE KONVERGIRALO');
  });

  it('samo vremenska oznaka ne cini artefakt zastarjelim, i vraca se na commitani sadrzaj', () => {
    const root = tmp();
    const f = path.join(root, 'm.json');
    const before = JSON.stringify({ x: 1, generatedAt: 'T1', generatedFromCommit: 'a' }, null, 2) + '\n';
    fs.writeFileSync(f, before);
    const snapshot = () => snapshotOutputs(root, ['m.json']);
    const r = converge({
      snapshot,
      maxPasses: 3,
      runPass: () => fs.writeFileSync(f, JSON.stringify({ x: 1, generatedAt: 'T2', generatedFromCommit: 'b' }, null, 2) + '\n'),
    });
    expect(r).toMatchObject({ converged: true, passes: 1, changed: [] });
    expect(restoreCosmetic(root, r.initial, r.final)).toEqual(['m.json']);
    expect(fs.readFileSync(f, 'utf8')).toBe(before);
  });

  it('restoreCosmetic ne dira sadrzajno promijenjenu datoteku', () => {
    const root = tmp();
    const f = path.join(root, 'm.json');
    fs.writeFileSync(f, JSON.stringify({ x: 1, generatedAt: 'T1' }) + '\n');
    const initial = snapshotOutputs(root, ['m.json']);
    fs.writeFileSync(f, JSON.stringify({ x: 2, generatedAt: 'T2' }) + '\n');
    const final = snapshotOutputs(root, ['m.json']);
    expect(restoreCosmetic(root, initial, final)).toEqual([]);
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).x).toBe(2);
  });

  it('direktorij se razvija u datoteke: nova datoteka u njemu je razlika', () => {
    const { root, snapshot } = fixture();
    const r = converge({
      snapshot,
      maxPasses: 3,
      runPass: (n: number) => {
        if (n === 1) fs.writeFileSync(path.join(root, 'out/novo.md'), 'x\n');
      },
    });
    expect(r.changed).toEqual(['out/novo.md']);
  });
});
