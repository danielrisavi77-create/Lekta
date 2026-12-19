/**
 * L4 (DAN-1627): u korijenu docs/ ostaju samo indeks (README.md), STANJE.md i aktivni dokumenti, a
 * svaki od njih je naveden u docs/README.md kao relativna poveznica. Novi dokument u korijenu bez
 * unosa u indeksu (ili poveznica u indeksu na dokument koji vise nije u korijenu, npr. premjesten u
 * arhivu) je problem. Baseline i mutacije su u tests/docs-index.test.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DOCS_DIR = join(import.meta.dirname, '..', '..', 'docs');

/** Relativne poveznice na .md u korijenu docs/ iz teksta indeksa (bez http, bez podmapa). */
function indexedRootDocs(readme: string): Set<string> {
  const out = new Set<string>();
  for (const m of readme.matchAll(/\]\(([^)#\s]+)\)/g)) {
    const target = m[1];
    if (/^[a-z]+:/i.test(target) || target.includes('/') || !target.endsWith('.md')) continue;
    out.add(target);
  }
  return out;
}

export function docsIndexProblems(readme: string, rootFiles: string[]): string[] {
  const out: string[] = [];
  const indexed = indexedRootDocs(readme);
  const root = rootFiles.filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
  for (const f of root) if (!indexed.has(f)) out.push(`docs/${f} nije u docs/README.md`);
  for (const f of [...indexed].sort()) if (!root.includes(f)) out.push(`docs/README.md upucuje na docs/${f}, a nije u korijenu docs/`);
  if (!root.includes('STANJE.md')) out.push('docs/STANJE.md ne postoji');
  return out;
}

export function realDocsIndex(): { readme: string; rootFiles: string[] } {
  return {
    readme: readFileSync(join(DOCS_DIR, 'README.md'), 'utf8').replace(/\r\n?/g, '\n'),
    rootFiles: readdirSync(DOCS_DIR, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name),
  };
}
