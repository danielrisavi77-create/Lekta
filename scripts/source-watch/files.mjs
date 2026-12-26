/** Putanje i zapis godisnjeg pregleda; na granu pregleda smiju samo ove datoteke. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FILES = {
  pages: 'data/source-watch/faculty-pages.json', state: 'data/source-watch/state.json',
  file: 'data/source-watch/deadline-proposals.json', report: 'data/source-watch/report.md',
  registry: 'data/submission/academic-deadlines.json',
};
export const readUnits = () => JSON.parse(readFileSync(join(ROOT, 'data/catalog/zagreb-catalog.json'), 'utf8')).flatMap((u) => u.units);

/** `text(putanja)` vraca sadrzaj ili null; isti oblik za mapu na disku i za commit u gitu. */
export function parseWatchFiles(text) {
  const json = (path, fallback) => { const raw = text(path); return raw === null ? fallback : JSON.parse(raw); };
  return { pages: json(FILES.pages, null), state: json(FILES.state, null), file: json(FILES.file, null), registry: json(FILES.registry, []), report: text(FILES.report) ?? '' };
}
export const readResult = (root) => parseWatchFiles((path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null));

const sortKeys = (o) => Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Zapisuje samo dijelove koji postoje u rezultatu. */
export function writeResult(root, { pages, state, file, registry, report }) {
  const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  if (pages) write(FILES.pages, `${JSON.stringify(pages, null, 2)}\n`);
  if (state) write(FILES.state, `${JSON.stringify({ checkedAt: state.checkedAt, sources: sortKeys(state.sources), pages: sortKeys(state.pages), documents: sortKeys(state.documents), guides: sortKeys(state.guides) }, null, 1)}\n`);
  if (file) write(FILES.file, `${JSON.stringify(file, null, 2)}\n`);
  if (registry) write(FILES.registry, `${JSON.stringify(registry, null, 2)}\n`);
  if (report) write(FILES.report, report);
}
