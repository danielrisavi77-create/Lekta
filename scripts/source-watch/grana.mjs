#!/usr/bin/env node
/**
 * Stanje otvorene grane pregleda, spojeno s masterom. Kao naredba zapisuje polaziste za `pregled.mjs --polaz`.
 *
 *   node scripts/source-watch/grana.mjs <mapa>
 */
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { mergeResults } from './core.mjs';
import { FILES, parseWatchFiles, ROOT, writeResult } from './files.mjs';

const BRANCH = 'bot/godisnji-pregled';
export const REF = `refs/heads/${BRANCH}`;
export const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

export function gitIn(cwd) {
  const run = (args, ok = [0], env = {}) => {
    const r = spawnSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (r.error || !ok.includes(r.status)) throw new Error(`git ${args[0]}: ${(r.stderr || String(r.error ?? '')).trim() || `izlaz ${r.status}`}`);
    return { code: r.status, out: r.stdout };
  };
  return { run, text: (...args) => run(args).out.trim() };
}

const lines = (text) => text.split('\n').filter(Boolean);

/**
 * { tip, view }: vrh grane (null kad je nema ili je spojena) i datoteke spojene s masterom iz HEAD-a.
 * Kvar mreze rusi posao: "ne mogu procitati granu" nije isto sto i "grane nema".
 */
export function readBranch(git) {
  const at = (sha) => parseWatchFiles((path) => { const r = git.run(['cat-file', '-e', `${sha}:${path}`], [0, 1, 128]); return r.code === 0 ? git.run(['show', `${sha}:${path}`]).out : null; });
  const master = at('HEAD');
  const found = git.run(['ls-remote', '--exit-code', 'origin', REF], [0, 2]);
  if (found.code === 2) return { tip: null, master, view: master };
  const tip = found.out.split(/\s/)[0];
  git.run(['fetch', '--no-tags', 'origin', REF]);
  if (git.run(['merge-base', '--is-ancestor', tip, 'HEAD'], [0, 1]).code === 0) return { tip: null, master, view: master };
  const blob = (sha, path) => git.run(['rev-parse', '--verify', '--quiet', `${sha}:${path}`], [0, 1]).out.trim();
  const fork = git.text('merge-base', 'HEAD', tip);
  // PR spojen squashom ne ostavlja zajednickog pretka. Prepoznaje se po datotekama koje pise samo pregled: ako
  // ih je neki masterov commit preuzeo s grane, polazi se od tog commita grane, pa se ono sto je na masteru
  // poslije maknuto ne vraca. Najstariji takav commit, da kasnija vlasnikova izmjena na grani ostane izmjena.
  const own = [FILES.state, FILES.file, FILES.report];
  const print = (sha) => own.map((path) => blob(sha, path)).join();
  const onMaster = new Set(lines(git.text('log', '--format=%H', `${fork}..HEAD`, '--', ...own)).map(print));
  const base = lines(git.text('log', '--topo-order', '--reverse', '--format=%H', `${fork}..${tip}`)).find((sha) => print(sha) !== print(fork) && onMaster.has(print(sha))) ?? fork;
  const allowed = Object.values(FILES);
  const foreign = lines(git.text('diff', '--name-only', base, tip)).filter((path) => !allowed.includes(path));
  // Rucno se na grani uredjuju samo stranice; ostalo bi novi krug tiho prepisao.
  const commits = lines(git.text('log', '--topo-order', '--format=%H %ae', tip, '--not', 'HEAD')).map((l) => l.split(' '));
  const lastOwn = commits.find(([, email]) => email === BOT_EMAIL)?.[0] ?? base;
  const manual = commits.filter(([, email]) => email !== BOT_EMAIL)
    .flatMap(([sha]) => lines(git.text('diff-tree', '--no-commit-id', '--name-only', '-r', '--cc', sha)))
    // Vraceno na stanje posla vise nije izmjena, iako commit ostaje u povijesti.
    .filter((path) => path !== FILES.pages && allowed.includes(path) && blob(tip, path) !== blob(lastOwn, path));
  const stray = [...new Set([...foreign, ...manual])];
  if (stray.length) throw new Error(`na grani ${BRANCH} ručno su promijenjene datoteke koje pregled ne prenosi: ${stray.join(', ')}. Prenesi ih zasebnim PR-om i vrati na grani.`);
  return { tip, master, view: mergeResults(at(base), master, at(tip)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { tip, view } = readBranch(gitIn(ROOT));
    writeResult(process.argv[2], view);
    console.log(tip ? `polazište: master i grana ${BRANCH} (${tip.slice(0, 8)})` : 'polazište: master, otvorene grane nema');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
