// scripts/regen-all.mjs
//
// Jedna naredba za sve pecene artefakte. Logika (popis, redoslijed, konvergencija) je u
// `regen-all-core.mjs`; ovdje je samo orkestracija procesa i datoteka.
//
//   npm run regen:all                    pece SVE redom, ponavlja do prolaza koji je no-op (najvise 3)
//   npm run regen:all -- --fast          samo brza razina (bez closed-loop, real-corpus, repair-net, python mjerila)
//   npm run regen:all -- --only a,b      samo navedeni koraci
//   npm run regen:all -- --check         NE dira radno stablo: regenerira u privremenoj kopiji i javlja sto je zastarjelo
//   npm run regen:all -- --check --fast  isto, samo brza razina (to vrti rani CI posao `regen-check`)
//   npm run regen:all -- --list          popis koraka s razinom
//   --max-passes N                       gornja granica prolaza (zadano 3)
//
// Izlazni kod: 0 svjeze/ispeceno i konvergirano; 1 zastarjelo (--check) ili nekonvergirano; 3 generator pao (2 rezervirano za odbijanje gate locka).
//
// TEZAK DIO ide kroz lock: `node scripts/with-gate-lock.mjs regen -- npm run regen:all`.
// Regeneriraj samo u CISTOM stablu i commitaj izvor i artefakte zajedno (scripts/autonomy/CLAUDE.md).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STEPS,
  selectSteps,
  outputsOf,
  snapshotOutputs,
  converge,
  restoreCosmetic,
  formatCheckReport,
} from './regen-all-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { check: false, fast: false, only: null, list: false, maxPasses: 3 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--fast') opts.fast = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--only') opts.only = (argv[(i += 1)] ?? '').split(',').filter(Boolean);
    else if (a === '--max-passes') opts.maxPasses = Number(argv[(i += 1)]);
    else throw new Error(`nepoznat argument: ${a}`);
  }
  if (!Number.isInteger(opts.maxPasses) || opts.maxPasses < 1) throw new Error('--max-passes mora biti cijeli broj >= 1');
  return opts;
}

/** Datoteke radnog stabla (pracene i nepracene, bez ignoriranih) za privremenu kopiju. */
function worktreeFiles() {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    maxBuffer: 256 * 1024 * 1024,
  });
  return out.toString('utf8').split('\0').filter(Boolean);
}

function makeTempCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lekta-regen-'));
  for (const rel of worktreeFiles()) {
    const src = path.join(ROOT, rel);
    if (rel === 'node_modules' || rel.startsWith('node_modules/')) continue; // symlink u worktreeu nije ignoriran
    if (!fs.existsSync(src)) continue; // pracena, ali obrisana u radnom stablu
    const dst = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  // Bez node_modules generatori padnu na "vite-node: not found", sto izgleda kao kvar koda a nije.
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), os.platform() === 'win32' ? 'junction' : 'dir');
  return dir;
}

function runStep(step, cwd) {
  const started = Date.now();
  const run = spawnSync(step.cmd, { cwd, shell: true, encoding: 'utf8', stdio: 'pipe', maxBuffer: 256 * 1024 * 1024 });
  const secs = Math.round((Date.now() - started) / 1000);
  if (run.status !== 0) {
    const tail = `${run.stderr || ''}\n${run.stdout || ''}`.trim().split('\n').slice(-12).join('\n');
    const err = new Error(`korak "${step.id}" pao (exit ${run.status}, naredba: ${step.cmd}):\n${tail}`);
    err.stepFailure = true;
    throw err;
  }
  console.log(`    ${step.id.padEnd(28)} ${String(secs).padStart(4)} s`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const steps = selectSteps(STEPS, { fast: opts.fast, only: opts.only });
  if (opts.list) {
    for (const s of STEPS) console.log(`${s.tier.padEnd(6)} ${s.id.padEnd(28)} ${s.cmd}`);
    return 0;
  }
  if (!steps.length) throw new Error('nijedan korak nije odabran');

  const outputs = outputsOf(steps);
  const cwd = opts.check ? makeTempCopy() : ROOT;
  const fixCommand = `node scripts/with-gate-lock.mjs regen -- npm run regen:all${opts.fast ? ' -- --fast' : ''}`;
  console.log(`regen:all${opts.check ? ' --check' : ''}: ${steps.length} koraka${opts.check ? `, privremena kopija ${cwd}` : ''}`);

  let result;
  try {
    result = converge({
      maxPasses: opts.maxPasses,
      snapshot: () => snapshotOutputs(cwd, outputs),
      runPass: (n) => {
        console.log(`  prolaz ${n}`);
        for (const step of steps) runStep(step, cwd);
      },
    });
    const net = 'docs/generated/repair-net.json';
    if (opts.check && result.changed.includes(net)) {
      const readNet = dir => JSON.parse(fs.readFileSync(path.join(dir, net), 'utf8'));
      const prev = readNet(ROOT);
      const next = readNet(cwd);
      for (const key of ['fixers', 'documents']) {
        next[key].forEach((row, i) => {
          if (JSON.stringify(row) !== JSON.stringify(prev[key][i])) console.log(key, i, JSON.stringify(row));
        });
      }
    }
    if (!opts.check) {
      const restored = restoreCosmetic(ROOT, result.initial, result.final);
      if (restored.length) console.log(`  vraceno ${restored.length} datoteka koje su se razlikovale samo u provenijenciji/EOL-u`);
    }
  } catch (e) {
    if (e && e.stepFailure) {
      console.error(String(e.message));
      return 3;
    }
    throw e;
  } finally {
    if (opts.check) fs.rmSync(cwd, { recursive: true, force: true });
  }

  console.log('');
  if (opts.check) {
    const report = formatCheckReport(result, fixCommand);
    (result.changed.length || !result.converged ? console.error : console.log)(report);
    return result.changed.length || !result.converged ? 1 : 0;
  }
  if (!result.converged) {
    console.error(`regen:all: NIJE KONVERGIRALO u ${result.passes} prolaza; i dalje se mijenjaju:`);
    for (const f of result.unstable) console.error(`  ~ ${f}`);
    return 1;
  }
  console.log(`regen:all: konvergiralo u ${result.passes} prolaza; sadrzajno promijenjeno ${result.changed.length} datoteka:`);
  for (const f of result.changed) console.log(`  - ${f}`);
  return 0;
}

process.exit(main());
