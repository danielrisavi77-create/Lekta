import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { findGateSplitProblems } from './helpers/ci-gate-split';

// DAN-80: gard podjele gatea (build-gate bez vitesta + vitest shardovi + agregat) i njegove mutacije.
const root = join(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
const checkYml = readFileSync(join(root, '.github', 'workflows', 'check.yml'), 'utf8');

describe('podjela gatea: ciste osnovice', () => {
  it('stvarni package.json i check.yml nemaju problema', () => {
    expect(findGateSplitProblems(pkg.scripts, checkYml)).toEqual([]);
  });
});

describe('UX shard + agregat: mutacije obaraju gard', () => {
  // UX poslovi su na kraju check.yml, pa mutacija gadja ZADNJE pojavljivanje teksta.
  const mutateLast = (from: string, to: string) => {
    const i = checkYml.lastIndexOf(from);
    expect(i).toBeGreaterThan(checkYml.indexOf('  ux-shard:'));
    return checkYml.slice(0, i) + to + checkYml.slice(i + from.length);
  };

  it('ux-gate bez always() prolazi preskocen', () => {
    const m = mutateLast('    if: always()\n    needs: ux-shard', '    needs: ux-shard');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-gate nema if: always() (preskocen shard bi prosao)']);
  });

  it('ux-gate ne trazi success', () => {
    const m = mutateLast('test "$SHARD_RESULT" = "success"', 'true');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-gate ne trazi rezultat success']);
  });

  it('ux shard izbacen iz matrice (nazivnik vise ne odgovara)', () => {
    const m = mutateLast('shard: [1, 2, 3, 4]', 'shard: [1, 2, 3]');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-shard: nazivnik --shard=i/N ne odgovara broju shardova u matrici']);
  });

  it('ux-gate ne ovisi o shardovima', () => {
    const m = mutateLast('    needs: ux-shard', '    needs: build-gate');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-gate ne ovisi o ux-shard']);
  });
});

describe('podjela gatea: mutacije obaraju gard', () => {
  const mutateYml = (from: string, to: string) => {
    expect(checkYml).toContain(from);
    return checkYml.replace(from, to);
  };

  it('build-gate vraćen na puni npm run check', () => {
    const m = mutateYml('run: npm run check:static', 'run: npm run check');
    expect(findGateSplitProblems(pkg.scripts, m).length).toBeGreaterThan(0);
  });

  it('agregat bez always() prolazi preskočen', () => {
    const m = mutateYml('    if: always()\n    needs: vitest-shard', '    needs: vitest-shard');
    expect(findGateSplitProblems(pkg.scripts, m)).toContain('vitest-gate nema if: always() (preskocen shard bi prosao)');
  });

  it('agregat ne traži success', () => {
    const m = mutateYml('test "$SHARD_RESULT" = "success"', 'true');
    expect(findGateSplitProblems(pkg.scripts, m)).toContain('vitest-gate ne trazi rezultat success');
  });

  it('shard izbačen iz matrice (nazivnik više ne odgovara)', () => {
    const m = mutateYml('shard: [1, 2, 3, 4]', 'shard: [1, 2, 3]');
    expect(findGateSplitProblems(pkg.scripts, m)).toContain('nazivnik --shard=i/N ne odgovara broju shardova u matrici');
  });

  it('Node 20 izbačen iz shardova', () => {
    const m = mutateYml('        node: [20, 24]\n        shard:', '        node: [24]\n        shard:');
    expect(findGateSplitProblems(pkg.scripts, m)).toContain('vitest-shard ne pokriva Node 20 i 24');
  });

  it('check:static:inner razišao od check:inner', () => {
    const scripts = { ...pkg.scripts, 'check:static:inner': pkg.scripts['check:static:inner'].replace('oxlint && ', '') };
    expect(findGateSplitProblems(scripts, checkYml)).toContain('check:static:inner nije check:inner bez vitest run (lanci su se razisli)');
  });

  it('check:static:inner dobio vitest natrag', () => {
    const scripts = { ...pkg.scripts, 'check:static:inner': pkg.scripts['check:inner'] };
    expect(findGateSplitProblems(scripts, checkYml).length).toBeGreaterThan(0);
  });
});
