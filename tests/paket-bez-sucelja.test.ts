// @vitest-environment node
/**
 * Ductura preuzima Lektinu logiku kao paket bez sucelja (njezin scripts/lekta-sinkron.mjs). Modul koji
 * iz te logike uvozi `src/ui` ondje se ne ucita, pa dnevno uskladjivanje padne: tako je `broj.ts` od
 * 2026-12-22 zaustavio svako novo izdanje. Dopusteno je samo pet datoteka iz `src/ui` koje paket nosi.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const ULAZI = ['analysis', 'audits', 'tools', 'citations', 'core', 'title-pages', 'history', 'repair'].map((d) => `src/${d}/`);
const ULAZNE_DATOTEKE = ['src/docx/parser.ts', 'src/profiles/compose-profile.ts', 'src/mentor/comment-tasks.ts', 'src/session/revision-storage.ts'];
const DOPUSTENO = /^src\/ui\/(repair-items|repair-accepted-values|mentor-override|mentor-repair-support|toc-offer)\.ts$/;
/** Dijelovi koje paket ionako ne nosi; kroz njih se ne ide dalje. */
const IZVAN = /^src\/(integration|auth|session|analytics|referral)\/|(^|\/)(repair-pricing|pricing|referral[^/]*)\.ts$|-page\.ts$/;

type Izvori = Record<string, string>;

function procitaj(): Izvori {
  const sve = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).map((p) => `src/${p.replaceAll('\\', '/')}`);
  return Object.fromEntries(sve.filter((p) => p.endsWith('.ts') && !p.endsWith('.test.ts')).map((p) => [p, readFileSync(join(ROOT, p), 'utf8')]));
}

function uvoziSucelja(izvori: Izvori): string[] {
  const red = Object.keys(izvori).filter((p) => ULAZNE_DATOTEKE.includes(p) || (ULAZI.some((u) => p.startsWith(u)) && !IZVAN.test(p)));
  const videno = new Set(red);
  const problemi: string[] = [];
  for (const put of red) {
    // Uvoz samo tipova (i `const x: import('...').Tip`) nestaje pri izvodenju.
    const kod = (izvori[put] as string).replace(/(?:import|export)\s+type\s[^;]*?from\s*['"][^'"]+['"]/gs, '').replace(/:\s*import\(\s*['"][^'"]+['"]\s*\)\.\w+/g, '');
    for (const [, cilj] of kod.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"?]+)/g)) {
      const baza = posix.join(posix.dirname(put), cilj as string);
      const nadeno = [baza, `${baza}.ts`, `${baza}/index.ts`].find((k) => k in izvori);
      if (nadeno === undefined || IZVAN.test(nadeno)) continue;
      if (nadeno.startsWith('src/ui/') && !DOPUSTENO.test(nadeno)) problemi.push(`${put} -> ${nadeno}`);
      else if (!videno.has(nadeno)) {
        videno.add(nadeno);
        red.push(nadeno);
      }
    }
  }
  return problemi.sort();
}

describe('paket za Ducturu ne uvozi sucelje', () => {
  const stvarno = procitaj();

  it('baseline: nijedan modul iz zatvorenosti ne uvozi src/ui izvan dopustenog', () => {
    expect(stvarno['src/scoring/broj.ts']).toBeDefined();
    expect(uvoziSucelja(stvarno)).toEqual([]);
  });

  it('negativna kontrola: uvoz u broj.ts (dohvatljiv samo prijelazno) obara gard', () => {
    const src = stvarno['src/scoring/broj.ts'] as string;
    const kvar = src.replace('../shared/plural-hr.ts', '../ui/results/finding-summary.ts');
    expect(kvar).not.toBe(src);
    expect(uvoziSucelja({ ...stvarno, 'src/scoring/broj.ts': kvar })).toEqual(['src/scoring/broj.ts -> src/ui/results/finding-summary.ts']);
  });
});
