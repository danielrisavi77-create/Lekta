/**
 * T57: mjera brzine analize (savjetodavna, nije u obveznom CI gateu).
 *
 *   node scripts/with-gate-lock.mjs brzina -- npx vite-node scripts/measure-analysis-speed.mts -- [--runs 15] [--update-baseline] [--check] [--slow-ms N]
 *
 * Bez zastavica ispisuje izvjestaj. --update-baseline zapisuje docs/generated/analysis-speed.json
 * (mjerenja + bazu ratcheta). --check izlazi s 1 ako omjer p95 prelazi bazu s tolerancijom.
 * Artefakt NIJE u regen:all: brojke ovise o stroju, pa ga regeneracija ne smije "popravljati".
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { baselineFrom, measureSpeed, speedProblems, DEFAULT_TOLERANCE, type SpeedBaseline } from './analysis-speed-core.mts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, 'docs/generated/analysis-speed.json');

const report = await measureSpeed(ROOT, { runs: Number(opt('--runs') ?? 15), slowMs: Number(opt('--slow-ms') ?? 0) });
console.log(`kalibracija ${report.calibrationMs} ms, ${report.docs.length} dokumenata x ${report.runs} prolaza`);
for (const d of report.docs) console.log(`  ${d.id}: p50 ${d.p50} ms, p95 ${d.p95} ms, omjer ${d.ratioP95}`);
console.log(`ukupno: p50 ${report.total.p50} ms, p95 ${report.total.p95} ms, omjer ${report.total.ratioP95}`);

if (args.includes('--update-baseline')) {
  writeFileSync(OUT, JSON.stringify({
    napomena: 'T57 savjetodavna mjera brzine analize. Milisekunde ovise o stroju (informativno); ratchet cita samo omjer p95/kalibracija iz polja baseline. Nije u regen:all. Osvjezi: npx vite-node scripts/measure-analysis-speed.mts -- --update-baseline',
    tolerance: DEFAULT_TOLERANCE,
    baseline: baselineFrom(report),
    lastMeasurement: report,
  }, null, 2) + '\n');
  console.log(`zapisano ${OUT}`);
}
if (args.includes('--check')) {
  const base = JSON.parse(readFileSync(OUT, 'utf8')).baseline as SpeedBaseline;
  const problems = speedProblems(report, base);
  if (problems.length) { console.error('BRZINA PREKORACENA:\n  ' + problems.join('\n  ')); process.exit(1); }
  console.log('brzina u granicama baze');
}
