/**
 * Komadi koje pocetni graf stranice CEKA na vrhu modula (`await import('...json')`), pa ih treba
 * dohvatiti uz njega, a ne tek kad se on izvrsi. Cista funkcija nad bundleom; poziva je `vite.config.ts`.
 */
import type { BundleChunkLike, BundleLike } from './bundle-entry-graph';
import { measureEntryGraphBytes } from './bundle-entry-graph';

/** Imena komada iz `await import(...)` na vrhu modula; popis cuva `tests/awaited-chunks.test.ts`. */
export const AWAITED_CHUNKS = ['verified-profiles-index', 'advisory-map', 'profile-claims', 'svijet-catalog', 'svijet-departments'] as const;

type Chunk = BundleChunkLike & { readonly dynamicImports?: readonly string[] };

export function awaitedChunkPreloads(bundle: BundleLike, entryFileName: string): string[] {
  const entry = bundle[entryFileName] as Chunk | undefined;
  const graf = entry?.name ? measureEntryGraphBytes(bundle, entry.name) : null;
  if (!graf) return [];
  const out = new Set<string>();
  for (const file of graf.reachableFileNames) {
    for (const lijeni of (bundle[file] as Chunk).dynamicImports ?? []) {
      const ime = bundle[lijeni]?.name;
      if (ime && (AWAITED_CHUNKS as readonly string[]).includes(ime)) out.add(lijeni);
    }
  }
  return [...out].sort();
}
