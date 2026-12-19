/**
 * L1 (DAN-1629): granica zajednicke jezgre (src/core). Jezgru uvozi i Ductura (editor, preglednik) i Edge
 * repair-docx preko src/analysis, pa smije ovisiti samo o sebi: relativni uvozi unutar src/core s
 * eksplicitnim `.ts` (Deno), bez globala preglednika, workera, mreze i Supabasea.
 * Drugi signal je tsconfig.core.json (lib bez DOM-a), koji test pokrece izravno.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const CORE_DIR = 'src/core';

const FORBIDDEN_GLOBALS: readonly (readonly [string, RegExp])[] = [
  ['document', /\bdocument\s*\./u],
  ['window', /\bwindow\s*\./u],
  ['navigator', /\bnavigator\s*\./u],
  ['Worker', /\bnew\s+Worker\b/u],
  ['fetch', /\bfetch\s*\(/u],
  ['localStorage', /\blocalStorage\b/u],
  ['DOMParser', /\bDOMParser\b/u],
  ['supabase', /supabase/iu],
];

/** Izvorne datoteke jezgre, putanja relativna prema korijenu repozitorija. CR normaliziran. */
export function readCoreSources(root = resolve(import.meta.dirname, '..', '..')): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(root, CORE_DIR)).sort()) {
    if (name.endsWith('.ts')) out[`${CORE_DIR}/${name}`] = readFileSync(join(root, CORE_DIR, name), 'utf8').replace(/\r\n?/g, '\n');
  }
  return out;
}

/** Bez komentara, da objasnjenje u komentaru ("bez DOM-a") ne obori gard. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
}

export function coreBoundaryProblems(files: Record<string, string>): string[] {
  const problems: string[] = [];
  const own = new Set(Object.keys(files));
  for (const [path, src] of Object.entries(files)) {
    const body = code(src);
    for (const m of body.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"]/g)) {
      const spec = m[1] as string;
      if (!spec.startsWith('./')) problems.push(`${path}: uvoz izvan jezgre: ${spec}`);
      else if (!spec.endsWith('.ts')) problems.push(`${path}: uvoz bez .ts (Deno): ${spec}`);
      else if (!own.has(`${CORE_DIR}/${spec.slice(2)}`)) problems.push(`${path}: uvoz nepostojece datoteke jezgre: ${spec}`);
    }
    for (const m of body.matchAll(/\bimport\s*\(/g)) problems.push(`${path}: dinamicki uvoz na ${m.index}`);
    for (const [name, re] of FORBIDDEN_GLOBALS) if (re.test(body)) problems.push(`${path}: zabranjen global: ${name}`);
  }
  return problems;
}
