/** Putanje godisnjeg pregleda; `objavi.mjs` smije zapisati samo ove. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FILES = {
  pages: 'data/source-watch/faculty-pages.json', state: 'data/source-watch/state.json',
  proposals: 'data/source-watch/deadline-proposals.json', report: 'data/source-watch/report.md',
  registry: 'data/submission/academic-deadlines.json',
};
export const readUnits = () => JSON.parse(readFileSync(join(ROOT, 'data/catalog/zagreb-catalog.json'), 'utf8')).flatMap((u) => u.units);
