#!/usr/bin/env node
/**
 * Vlasnikova odluka o prijedlozima rokova. Jedini put kojim prijedlog ulazi u registar rokova.
 *
 *   npm run source-watch:decide -- --potvrdi <oznaka,oznaka | fakultet> [--program "<naziv iz kataloga>"]
 *   npm run source-watch:decide -- --odbij <oznaka,oznaka | fakultet>
 *   dodatno --odluke <mapa>: polazi od datoteka s otvorene grane pregleda
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { carryConfirmed, decide, reportAfterDecision } from './core.mjs';
import { FILES, readUnits, ROOT } from './files.mjs';

const readJson = (root, path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const listOf = (value) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function main(argv) {
  const option = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1] ?? null; };
  const confirmIds = listOf(option('--potvrdi'));
  const rejectIds = listOf(option('--odbij'));
  const programId = option('--program')?.trim() || null;
  const from = option('--odluke');
  const bad = [...confirmIds, ...rejectIds].filter((id) => !/^[a-z0-9-]{2,80}$/.test(id));
  if (bad.length) throw new Error(`oznaka nije ispravna: ${JSON.stringify(bad)}`);
  const source = from && existsSync(join(from, FILES.proposals)) ? from : ROOT;
  const file = readJson(source, FILES.proposals);
  const units = readUnits();
  if (programId) {
    // Program vrijedi za jedan fakultet i mora biti doslovno iz kataloga, inace ga aplikacija nikad ne bi nasla.
    const faculties = new Set(confirmIds.map((id) => file.proposals.find((p) => p.id === id || p.facultyId === id)?.facultyId));
    const unit = faculties.size === 1 ? units.find((u) => faculties.has(u.id)) : null;
    if (!unit?.programs?.includes(programId)) throw new Error(`program nije u katalogu tog fakulteta: ${JSON.stringify(programId)}`);
  }
  const registry = carryConfirmed(readJson(ROOT, FILES.registry), source === ROOT ? [] : readJson(source, FILES.registry));
  const result = decide({ file, registry, confirmIds, rejectIds, programId });
  const names = Object.fromEntries(units.map((u) => [u.id, u.name]));
  const report = reportAfterDecision(readFileSync(join(source, FILES.report), 'utf8'), result.file.proposals, (id) => names[id] ?? id);
  if (source !== ROOT) for (const path of [FILES.pages, FILES.state]) copyFileSync(join(source, path), join(ROOT, path));
  writeFileSync(join(ROOT, FILES.proposals), `${JSON.stringify(result.file, null, 2)}\n`);
  writeFileSync(join(ROOT, FILES.registry), `${JSON.stringify(result.registry, null, 2)}\n`);
  writeFileSync(join(ROOT, FILES.report), report);
  console.log(`potvrđeno ${file.proposals.length - result.file.proposals.length - (result.file.rejectedIds.length - file.rejectedIds.length)}, odbijeno ${result.file.rejectedIds.length - file.rejectedIds.length}, čeka ${result.file.proposals.length}`);
}

try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
