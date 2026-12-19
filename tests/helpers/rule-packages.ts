/**
 * Gard paketa pravila (L3 DAN-1630, scripts/rule-packages.mjs). Presuda nad PARSIRANIM izlazom
 * generatora za trenutno stablo, ne nad commitanim paketima (paketi se ne commitaju; objavljuju se
 * uz izdanje, odluka vlasnika 2026-12-19):
 *   1. svaki profil s listom stavki u nekom draftu ima paket ili je izricito preskocen (s razlogom);
 *      nijedan paket nije za profil bez drafta;
 *   2. paket ima obavezne kljuceve, a `pravila` su tocno `ruleEntries` tog profila, istim redom
 *      (nikad naslijedeni agregat `rules`);
 *   3. svaki `izvori[].sha256` odgovara stvarnoj datoteci u stablu (CR normaliziran za tekst);
 *   4. manifest broji iste datoteke i nosi njihov SHA-256.
 * Baseline i mutacije su u tests/l3-rule-packages.test.ts.
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { allProfileIds, listDrafts, sha256Of } from '../../scripts/rule-packages.mjs';

export const REPO_ROOT = join(import.meta.dirname, '..', '..');

const PROFILE_KEYS = ['packageVersion', 'lektaCommit', 'jezik', 'fakultet', 'profil', 'izvori', 'pravila'] as const;

interface Izvor { datoteka: string; sha256: string }
interface Pravilo { id: string; ruleId: string; checkId: string }
interface Paket { profil: string; izvori: Izvor[]; pravila: Pravilo[]; [key: string]: unknown }
interface Manifest { datoteka: number; profila: number; datoteke: { datoteka: string; sha256: string }[]; preskoceno: { profil: string; razlog: string }[] }

export function rulePackageProblems(input: {
  lektaDir: string;
  files: Map<string, string>;
  skipped: { profil: string; razlog: string }[];
  manifest: Manifest;
}): string[] {
  const out: string[] = [];
  const { lektaDir, files, skipped, manifest } = input;
  const expected = allProfileIds(lektaDir) as string[];
  const drafts = listDrafts(lektaDir) as { draftPath: string; profiles: Record<string, { ruleId: string }[]> }[];
  const skippedIds = new Set(skipped.map((s) => s.profil));
  const profileFiles = [...files.keys()].filter((name) => !name.includes('/'));

  for (const profil of expected) {
    if (!files.has(`${profil}.json`) && !skippedIds.has(profil)) out.push(`profil ${profil} nema paket ni razlog preskakanja`);
  }
  const known = new Set(expected);
  for (const name of profileFiles) {
    const profil = name.replace(/\.json$/, '');
    if (!known.has(profil)) out.push(`paket ${name} nema draft`);
  }

  const shaOk = new Map<string, boolean>();
  for (const name of profileFiles) {
    const pkg = JSON.parse(files.get(name) as string) as Paket;
    const missing = PROFILE_KEYS.filter((k) => !(k in pkg));
    if (missing.length) out.push(`${name}: nedostaju kljucevi ${missing.join(',')}`);
    const entries = drafts.find((d) => d.profiles[pkg.profil])?.profiles[pkg.profil] ?? [];
    const got = (pkg.pravila ?? []).map((r) => r.ruleId).join('|');
    if (got !== entries.map((e) => e.ruleId).join('|')) out.push(`${name}: pravila nisu ruleEntries profila`);
    for (const izvor of pkg.izvori ?? []) {
      const key = `${izvor.datoteka}\0${izvor.sha256}`;
      if (!shaOk.has(key)) {
        let ok = false;
        try { ok = sha256Of(join(lektaDir, izvor.datoteka)) === izvor.sha256; } catch { ok = false; }
        shaOk.set(key, ok);
      }
      if (!shaOk.get(key)) out.push(`${name}: sha256 izvora ${izvor.datoteka} ne odgovara datoteci`);
    }
  }

  if (manifest.datoteka !== files.size) out.push(`manifest broji ${manifest.datoteka} datoteka, izlaz ima ${files.size}`);
  if (manifest.profila !== profileFiles.length) out.push(`manifest broji ${manifest.profila} profila, izlaz ima ${profileFiles.length}`);
  const listed = new Map(manifest.datoteke.map((d) => [d.datoteka, d.sha256]));
  for (const [name, text] of files) {
    if (listed.get(name) !== createHash('sha256').update(text).digest('hex')) out.push(`manifest: sha256 za ${name} ne odgovara`);
  }
  return out;
}
