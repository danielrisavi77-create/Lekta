/**
 * Kopija izvora s izmjenom u privremenom direktoriju, za mutacijske testove gardova.
 *
 * Svaka datoteka iz skupa se kopira, mutira i relativni importi joj se prepisuju u apsolutne
 * putanje stvarnog `src/`, OSIM importa koji pokazuju na drugu datoteku iz istog skupa: oni idu na
 * njezinu kopiju. Tako mutirani modul (npr. brana) stize do pozivatelja (npr. analize) bez
 * `vi.doMock`. Izvor u repozitoriju se nikad ne dira.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface MutantFile { relative: string; mutate?: (src: string) => string }

/** Zamjena koja mora pogoditi tocno jedno mjesto, inace mutant ne bi nista dokazivao. */
export function once(src: string, from: string, to: string): string {
  if (src.split(from).length !== 2) throw new Error(`mutacija ne pogadja tocno jedno mjesto: ${from}`);
  return src.replace(from, to);
}

const slash = (p: string) => p.replace(/\\/g, '/');
const withoutTs = (p: string) => p.replace(/\.ts$/, '');

/** Importa prvu datoteku skupa iz privremenog direktorija i predaje modul `run`. */
export async function withMutants<T>(files: MutantFile[], run: (mod: any) => T | Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-mutant-'));
  try {
    const copies = new Map(files.map((f) => [withoutTs(slash(join(ROOT, f.relative))), slash(join(dir, basename(f.relative)))]));
    for (const f of files) {
      const original = readFileSync(join(ROOT, f.relative), 'utf8').replace(/\r\n/g, '\n');
      const code = (f.mutate ?? ((s: string) => s))(original).replace(/(from |^import )'(\.{1,2}\/[^']+)'/gm, (_m, head: string, spec: string) => {
        const target = slash(join(ROOT, dirname(f.relative), spec));
        return `${head}'${copies.get(withoutTs(target)) ?? target}'`;
      });
      writeFileSync(copies.get(withoutTs(slash(join(ROOT, f.relative))))!, code);
    }
    return await run(await import(pathToFileURL(copies.get(withoutTs(slash(join(ROOT, files[0].relative)))) as string).href));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
