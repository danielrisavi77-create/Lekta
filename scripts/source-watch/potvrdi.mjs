#!/usr/bin/env node
/**
 * Vlasnikova odluka o prijedlozima rokova. Jedini put kojim prijedlog ulazi u registar rokova.
 * Ova naredba radi nad datotekama u stablu; na GitHubu istu odluku provodi `objavi.mjs --odluka`.
 *
 *   npm run source-watch:decide -- --potvrdi <oznaka,oznaka> [--program "<naziv iz kataloga>"]
 *   npm run source-watch:decide -- --odbij <oznaka,oznaka>
 */
import { applyDecision } from './odluka.mjs';
import { readResult, readUnits, ROOT, writeResult } from './files.mjs';

const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); return i < 0 ? '' : argv[i + 1] ?? ''; };
try {
  const { result, summary } = applyDecision(readResult(ROOT), { confirm: option('--potvrdi'), reject: option('--odbij'), program: option('--program') }, readUnits());
  writeResult(ROOT, { file: result.file, registry: result.registry, report: result.report });
  console.log(summary);
} catch (error) { console.error(error.message); process.exitCode = 1; }
