#!/usr/bin/env node
/**
 * L4 (DAN-1627): semver oznaka izdanja na zelenom masteru koji mijenja jezgru ili pakete pravila.
 *
 * Ducturin D1 cita ZADNJI git tag `vX.Y.Z` i SHA njegovog commita (ne GitHub release), pa je ova
 * skripta jedini izvor odluke "treba li tag i koji". Workflow `.github/workflows/release-tag.yml`
 * je samo zove; logika je ovdje da je Vitest moze izvrsiti (tests/release-tag.test.ts).
 *
 * Pravila:
 *   - verzija je max(package.json, zadnji tag s povecanim patchom). package.json je pod: rucno
 *     dizanje minor/major ide kroz package.json, a svaka iduca promjena jezgre bez dizanja dobiva
 *     iduci patch. Nikad se ne ponavlja postojeci tag i nikad se ne ide unatrag.
 *   - tag se stavlja samo kad promjene od zadnjeg taga diraju jezgru ili pakete pravila
 *     (CORE_PATHS). Prvi tag (nema nijednog) se stavlja na trazeni commit bez obzira na putanje.
 *   - commit mora biti tocno trenutni vrh mastera i na njemu zeleni `check`; to provjerava
 *     workflow prije poziva, a ova skripta ponovno odbija sve sto nije 40-znamenkasti SHA.
 *
 * Uporaba (workflow):
 *   node scripts/release-tag.mjs plan --sha <sha>   ispis JSON-a {tag, version, previous, reason}
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/**
 * Jezgra (parser, analiza, provjere, auditi, citati, fixeri, motor profila i serverski popravak) i
 * paketi pravila (profili, ruleEntries, izvori, verifikacija). Mapa je u docs/ARCHITECTURE_NOTES.md.
 * Unos koji zavrsava s `/` je direktorij, ostalo tocna putanja.
 */
export const CORE_PATHS = [
  'src/docx/',
  'src/analysis/',
  'src/scoring/',
  'src/audits/',
  'src/citations/',
  'src/repair/',
  'src/profiles/',
  'supabase/functions/repair-docx/',
  'data/profiles/',
  'data/sources/',
  'data/verification/',
];

/** @param {string} v */
export function parseVersion(v) {
  const m = SEMVER.exec(v);
  if (!m) throw new Error(`verzija nije X.Y.Z: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** @param {number[]} a @param {number[]} b */
export function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Najveci `vX.Y.Z` tag ili null; ostali tagovi se ignoriraju. @param {string[]} tags */
export function latestTag(tags) {
  let best = null;
  for (const t of tags) {
    const m = TAG.exec(t);
    if (!m) continue;
    const v = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!best || compareVersions(v, best.v) > 0) best = { tag: t, v };
  }
  return best ? best.tag : null;
}

/**
 * Iduca verzija: package.json ako je iznad zadnjeg taga, inace zadnji tag + 1 patch.
 * @param {string} pkgVersion @param {string[]} tags
 */
export function nextVersion(pkgVersion, tags) {
  const pkg = parseVersion(pkgVersion);
  const last = latestTag(tags);
  if (!last) return pkg.join('.');
  const lv = parseVersion(last.slice(1));
  if (compareVersions(pkg, lv) > 0) return pkg.join('.');
  return [lv[0], lv[1], lv[2] + 1].join('.');
}

/**
 * Dira li ijedna putanja jezgru ili pakete pravila. Markdown (CLAUDE.md, README) unutar tih direktorija je
 * uputa, ne jezgra ni pravilo: `data/profiles/CLAUDE.md` je 19. 12. 2026. dao suvisan v2.2.3 bez promjene koda.
 * @param {string[]} files
 */
export function touchesCore(files, corePaths = CORE_PATHS) {
  return files.some((f) => !f.toLowerCase().endsWith('.md')
    && corePaths.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)));
}

/**
 * Odluka za commit: { tag, version, previous, reason } ili { tag: null, reason }.
 * @param {{ pkgVersion: string, tags: string[], changedFiles: string[] | null }} input
 *   changedFiles je null kad tag jos ne postoji (prvi tag).
 */
export function planTag({ pkgVersion, tags, changedFiles }) {
  const previous = latestTag(tags);
  if (!previous) {
    const version = nextVersion(pkgVersion, tags);
    return { tag: `v${version}`, version, previous: null, reason: 'prvi tag' };
  }
  if (!changedFiles) throw new Error('postoji tag, a popis promjena nije zadan');
  if (!touchesCore(changedFiles)) return { tag: null, previous, reason: 'promjene ne diraju jezgru ni pakete pravila' };
  const version = nextVersion(pkgVersion, tags);
  return { tag: `v${version}`, version, previous, reason: 'promjena jezgre ili paketa pravila' };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function main(argv) {
  const [cmd, flag, sha] = argv;
  if (cmd !== 'plan' || flag !== '--sha' || !/^[0-9a-f]{40}$/.test(sha ?? '')) {
    throw new Error('uporaba: release-tag.mjs plan --sha <40-znamenkasti sha>');
  }
  const pkgVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const tags = git(['tag', '--list', 'v*']).split('\n').filter(Boolean);
  const previous = latestTag(tags);
  const changedFiles = previous
    ? git(['diff', '--name-only', `${previous}..${sha}`]).split('\n').filter(Boolean)
    : null;
  process.stdout.write(`${JSON.stringify(planTag({ pkgVersion, tags, changedFiles }))}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
