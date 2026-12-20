// @vitest-environment node
/**
 * L2 (DAN-1628): naplatne vrste rada zive u src/report/work-types.ts bez cjenika; analiza
 * (work-type-estimate.ts, i preko nje Edge repair-docx) ne uvozi pricing.ts, pa ugradbeni potrosac (Ductura)
 * uzima analizu bez cjenika i naplate umjesto da pricing.ts zamjenjuje zakrpom. pricing.ts ponovno izvozi oba
 * simbola i ostaje uskladjen s istim popisom vrsta.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isReportWorkType } from '../src/report/work-types';
import { WORK_TYPE_ORDER, WORK_TYPE_TIERS, isReportWorkType as fromPricing } from '../src/report/pricing';

const ESTIMATE = 'src/report/work-type-estimate.ts';

/** Problemi izvora analize: smije uvoziti samo work-types.ts, nikad cjenik. */
function estimateImportProblems(src: string): string[] {
  const out: string[] = [];
  if (/from\s+['"]\.\/pricing(?:\.ts)?['"]/.test(src)) out.push('work-type-estimate uvozi cjenik (pricing.ts)');
  if (!/from\s+['"]\.\/work-types\.ts['"]/.test(src)) out.push('work-type-estimate ne uvozi work-types.ts');
  return out;
}

describe('naplatne vrste rada', () => {
  it('pricing.ts ponovno izvozi istu provjeru i cjenik pokriva tocno iste vrste', () => {
    expect(fromPricing).toBe(isReportWorkType);
    expect(Object.keys(WORK_TYPE_TIERS).sort()).toEqual([...WORK_TYPE_ORDER].sort());
    for (const w of WORK_TYPE_ORDER) expect(isReportWorkType(w)).toBe(true);
  });

  it('naslijedjena svojstva objekta nisu vrsta rada (prije: value in WORK_TYPE_TIERS)', () => {
    for (const v of ['toString', 'constructor', 'hasOwnProperty', '__proto__', '', 'Zavrsni', 'zavrsni ']) {
      expect(isReportWorkType(v)).toBe(false);
    }
    expect(isReportWorkType(null)).toBe(false);
    expect(isReportWorkType(3)).toBe(false);
  });
});

describe('gard: analiza bez cjenika', () => {
  const real = readFileSync(resolve(process.cwd(), ESTIMATE), 'utf8').replace(/\r\n?/g, '\n');
  it('baseline: work-type-estimate uvozi samo work-types.ts', () => {
    expect(estimateImportProblems(real)).toEqual([]);
  });
  it('MUTACIJA: povratak uvoza iz pricing.ts obara gard', () => {
    const m = real.replace(/from '\.\/work-types\.ts'/g, "from './pricing.ts'");
    expect(m).not.toBe(real);
    expect(estimateImportProblems(m)).toEqual(['work-type-estimate uvozi cjenik (pricing.ts)', 'work-type-estimate ne uvozi work-types.ts']);
  });
});

describe('gard: work-types.ts ostaje list bez uvoza (iznimka shell budzeta)', () => {
  // tests/helpers/route-shell-budget.ts dopusta src/report/work-types.ts u grafu trake samo zato sto
  // datoteka nema nijedan import; svaki uvoz bi tiho prosirio graf mimo budzeta.
  const real = readFileSync(resolve(process.cwd(), 'src/report/work-types.ts'), 'utf8').replace(/\r\n?/g, '\n');
  const imports = (src: string): string[] => src.match(/^\s*(?:import|export)\b[^\n]*\bfrom\s+['"][^'"]+['"]/gmu) ?? [];
  it('baseline: nema uvoza ni re-exporta', () => {
    expect(imports(real)).toEqual([]);
  });
  it('MUTACIJA: dodani uvoz obara gard', () => {
    const m = `import { WORK_TYPE_TIERS } from './pricing.ts';\n${real}`;
    expect(imports(m)).toHaveLength(1);
  });
});
