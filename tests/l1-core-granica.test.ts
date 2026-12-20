// @vitest-environment node
/**
 * L1 (DAN-1629): zajednicka jezgra se gradi bez DOM-a, workera i Supabasea. Dva signala:
 * (1) gard uvoza i globala nad stvarnim izvorom (tests/helpers/core-boundary.ts), s mutacijama;
 * (2) tsc nad tsconfig.core.json, ciji lib nema DOM.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coreBoundaryProblems, readCoreSources } from './helpers/core-boundary';

const ROOT = resolve(import.meta.dirname, '..');
const REAL = readCoreSources(ROOT);

function mutate(path: string, from: string | RegExp, to: string): Record<string, string> {
  const src = REAL[path] as string;
  const out = src.replace(from, to);
  if (out === src) throw new Error(`mutacija nije nasla izvor u ${path}: ${String(from)}`);
  return { ...REAL, [path]: out };
}

describe('gard granice jezgre', () => {
  it('baseline: jezgra ima datoteke i nijedan problem', () => {
    expect(Object.keys(REAL)).toEqual(expect.arrayContaining(['src/core/types.ts', 'src/core/text.ts', 'src/core/report.ts', 'src/core/index.ts']));
    expect(coreBoundaryProblems(REAL)).toEqual([]);
  });

  it('MUTACIJA: uvoz iz src/analysis obara gard', () => {
    const m = mutate('src/core/headings.ts', "import type { CoreDoc, CoreFinding } from './types.ts';", "import type { CoreDoc, CoreFinding } from './types.ts';\nimport { detectHeadingStructure } from '../analysis/heading-structure.ts';");
    expect(coreBoundaryProblems(m)).toEqual(['src/core/headings.ts: uvoz izvan jezgre: ../analysis/heading-structure.ts']);
  });

  it('MUTACIJA: uvoz bez .ts obara gard (Deno ga ne ucita)', () => {
    const m = mutate('src/core/scope.ts', "from './text.ts';", "from './text';");
    expect(coreBoundaryProblems(m)).toEqual(['src/core/scope.ts: uvoz bez .ts (Deno): ./text']);
  });

  it('MUTACIJA: DOM, mreza i Supabase obaraju gard', () => {
    const m = mutate('src/core/scope.ts', 'let words = 0;', "let words = document.body ? 0 : 0; void fetch('x'); const supabaseUrl = 1; void supabaseUrl;");
    expect(coreBoundaryProblems(m)).toEqual(['src/core/scope.ts: zabranjen global: document', 'src/core/scope.ts: zabranjen global: fetch', 'src/core/scope.ts: zabranjen global: supabase']);
  });

  it('komentar koji spominje DOM ne obara gard', () => {
    const m = mutate('src/core/scope.ts', 'let words = 0;', '// document.body se ovdje ne cita\n  let words = 0;');
    expect(coreBoundaryProblems(m)).toEqual([]);
  });
});

describe('tsc bez DOM-a', () => {
  const tsc = resolve(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  const run = (project: string) => execFileSync(process.execPath, [tsc, '-p', project, '--noEmit'], { cwd: ROOT, stdio: 'pipe' });

  it('tsconfig.core.json prolazi (lib ES2022, bez DOM-a i types)', () => {
    expect(() => run(resolve(ROOT, 'tsconfig.core.json'))).not.toThrow();
  }, 120000);

  it('MUTACIJA: ista postavka odbija datoteku koja cita document', () => {
    const dir = mkdtempSync(join(tmpdir(), 'l1-core-'));
    try {
      writeFileSync(join(dir, 'dom.ts'), 'export const n: number = document.body.childElementCount;\n');
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: resolve(ROOT, 'tsconfig.core.json'), include: [join(dir, 'dom.ts')] }));
      let out = '';
      try {
        run(join(dir, 'tsconfig.json'));
      } catch (error) {
        out = String((error as { stdout?: Buffer }).stdout ?? '');
      }
      // Pad mora biti bas zbog DOM-a (TS2584 "Cannot find name 'document'"), ne zbog krive putanje.
      expect(out).toMatch(/TS2584[^\n]*'document'/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120000);
});
