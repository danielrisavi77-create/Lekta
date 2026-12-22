// scripts/release-functions.mjs
//
// KOJE EDGE FUNKCIJE OBJAVA MORA NOSITI, izvedeno iz stvarnih uvoza, ne iz pamcenja.
//
// ZASTO. Zadani popis objave bio je `repair-docx create-checkout`. Izmedju izdanja d330215 i mastera od
// 2026-12-22 promijenio se kod devet funkcija, a nijedna datoteka u `supabase/functions` nije dirnuta:
// sve su se promjene dogodile u `src/**` i `data/**` koje funkcije uvoze (npr. `profile-rules` uvozi
// peceni skup pravila). Objava bi tiho ostavila staru verziju na produkciji uz novi klijent.
//
// Ulaz funkcije je zato tranzitivno zatvorenje relativnih uvoza od `index.ts`, plus
// `supabase/functions/deno.json` i njezin blok u `supabase/config.toml`. Funkcija je promijenjena ako se
// ijedan ulaz razlikuje izmedju commita koji cilj sada vrti i commita koji se objavljuje. Uklonjen uvoz
// mijenja datoteku koja ga je uvozila, pa je dovoljno novo zatvorenje.
//
// BEZ OVISNOSTI: `release-inputs.mjs` se vrti prije `npm ci`. Da rucni citac uvoza ne izostavi nista sto
// pravi bundler vidi, dokazuje tests/release-functions.test.ts usporedbom s esbuildom nad svim funkcijama.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

const FUNCTIONS_DIR = 'supabase/functions';
const SHARED_CONFIG = `${FUNCTIONS_DIR}/deno.json`;

/** Relativni uvozi izvora; `import type` i `export type` se u izvrsavanju brisu, pa ne broje. */
export function relativeImports(source) {
  const out = new Set();
  const text = source.replace(/\r\n?/g, '\n');
  for (const m of text.matchAll(/\b(import|export)\s+(?!type\s+[\w{*])[^'"`;]*?\bfrom\s*(['"])(\.{1,2}\/[^'"\n]+)\2/g)) out.add(m[3]);
  for (const m of text.matchAll(/\bimport\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g)) out.add(m[2]);
  return [...out];
}

const isFile = (p) => existsSync(p) && statSync(p).isFile();

function resolveImport(root, from, spec) {
  const base = posix.join(posix.dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, base.replace(/\.js$/, '.ts'), `${base}/index.ts`]
    .find((p) => isFile(join(root, p))) ?? null;
}

/** Sve datoteke repozitorija koje ulaze u deployani paket funkcije. */
export function functionInputs(root, fn) {
  const queue = [`${FUNCTIONS_DIR}/${fn}/index.ts`];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const file = queue.pop();
    if (!/\.(ts|tsx|js|mjs)$/.test(file)) continue;
    for (const spec of relativeImports(readFileSync(join(root, file), 'utf8'))) {
      const hit = resolveImport(root, file, spec);
      if (hit && !seen.has(hit)) { seen.add(hit); queue.push(hit); }
    }
  }
  if (isFile(join(root, SHARED_CONFIG))) seen.add(SHARED_CONFIG);
  const own = `${FUNCTIONS_DIR}/${fn}/deno.json`;
  if (isFile(join(root, own))) seen.add(own);
  return [...seen].sort();
}

/** `verify_jwt` po funkciji iz teksta `supabase/config.toml`; funkcija bez izricite vrijednosti izostaje. */
export function declaredVerifyJwt(toml) {
  const out = new Map();
  let slug = null;
  for (const raw of toml.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    const head = /^\[(.+)\]$/.exec(line);
    if (head) { slug = /^functions\.([a-z0-9-]+)$/.exec(head[1])?.[1] ?? null; continue; }
    const v = /^verify_jwt\s*=\s*(true|false)$/.exec(line);
    if (slug && v) out.set(slug, v[1] === 'true');
  }
  return out;
}

/** Imena svih funkcija u repozitoriju. */
export function functionNames(root) {
  const dir = join(root, dirname(SHARED_CONFIG));
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && isFile(join(dir, d.name, 'index.ts')))
    .map((d) => d.name)
    .sort();
}

/**
 * Funkcije ciji se paket razlikuje od `baseline`.
 * @param changedFiles  staze iz `git diff --name-only <baseline> <izdanje>`
 * @param baselineToml  `supabase/config.toml` u baseline commitu
 * @returns `[{ fn, because }]`, `because` je prva promijenjena datoteka
 */
export function changedFunctions({ root, changedFiles, baselineToml, toml }) {
  const changed = new Set(changedFiles);
  const before = declaredVerifyJwt(baselineToml);
  const now = declaredVerifyJwt(toml);
  const out = [];
  for (const fn of functionNames(root)) {
    const hit = functionInputs(root, fn).find((f) => changed.has(f));
    if (hit) out.push({ fn, because: hit });
    else if (before.get(fn) !== now.get(fn)) out.push({ fn, because: 'supabase/config.toml (verify_jwt)' });
  }
  return out;
}
