/**
 * Tekst skeniranog PDF-a: poppler ga pretvori u slike, a tesseract s rjecnikom jezika (zadano hrvatski) u tekst.
 * Oba alata su sustavski programi i rade lokalno; bez njih sken ide na rucni pregled kao i prije.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MAX_PAGES = 8;
const PARALLEL = 4;

/** Vraca funkciju bytes => { pages, cut }, ili null kad se sken ne moze procitati. Jedan dokument odjednom. */
export function createOcr({ exec = run, maxPages = MAX_PAGES, timeoutMs = 60_000, lang = 'hrv', dpi = 300, side = 3508 } = {}) {
  let chain = Promise.resolve();
  const read = async (bytes) => {
    const dir = await mkdtemp(join(tmpdir(), 'source-watch-ocr-'));
    // Tudji dokument: bez varijabli okoline posla, s rokom i s gornjom granicom velicine slike.
    const options = { cwd: dir, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024, env: { PATH: process.env.PATH, OMP_THREAD_LIMIT: '1' } };
    try {
      await writeFile(join(dir, 'a.pdf'), bytes);
      // Jedna stranica vise od granice: tako se vidi da je dokument duzi, umjesto da se ostatak presuti.
      await exec('pdftoppm', ['-r', String(dpi), '-scale-to', String(side), '-gray', '-l', String(maxPages + 1), 'a.pdf', 'p'], options);
      const images = (await readdir(dir)).filter((f) => f.endsWith('.pgm')).sort();
      const pages = [];
      for (let i = 0; i < Math.min(images.length, maxPages); i += PARALLEL) {
        const batch = images.slice(i, Math.min(i + PARALLEL, maxPages));
        const read = await Promise.all(batch.map((image) => exec('tesseract', [image, 'stdout', '-l', lang, '--psm', '6'], options)));
        pages.push(...read.map((r) => r.stdout));
      }
      return pages.length ? { pages, cut: images.length > maxPages } : null;
    } catch { return null; } finally { await rm(dir, { recursive: true, force: true }); }
  };
  return (bytes) => { const next = chain.then(() => read(bytes)); chain = next; return next; };
}
