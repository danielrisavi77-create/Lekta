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
    const m = mutateLast('    if: always()\n    needs: [ux-shard, changes]', '    needs: [ux-shard, changes]');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-gate nema if: always() (preskocen shard bi prosao)']);
  });

  it('ux-gate ne trazi success', () => {
    const m = mutateLast('test "$SHARD_RESULT" = "success"', 'true');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual([
      'ux-gate ne trazi rezultat success',
      "ux-gate: preskok nije ogranicen na pull_request + app == 'false'",
    ]);
  });

  it('ux shard izbacen iz matrice (nazivnik vise ne odgovara)', () => {
    const m = mutateLast('shard: [1, 2, 3, 4, 5, 6]', 'shard: [1, 2, 3, 4, 5]');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-shard: nazivnik --shard=i/N ne odgovara broju shardova u matrici']);
  });

  it('ux-gate ne ovisi o shardovima', () => {
    const m = mutateLast('    needs: [ux-shard, changes]', '    needs: [build-gate, changes]');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['ux-gate ne ovisi o ux-shard']);
  });
});

describe('check agregat i closed-loop: mutacije obaraju gard', () => {
  const at = (from: string) => {
    const i = checkYml.lastIndexOf(from);
    expect(i).toBeGreaterThan(checkYml.lastIndexOf('\n  check:'));
    return i;
  };
  const mutateAgg = (from: string, to: string) => {
    const i = at(from);
    return checkYml.slice(0, i) + to + checkYml.slice(i + from.length);
  };

  it('check bez always() prolazi preskocen', () => {
    const m = mutateAgg('    if: always()\n    needs: [changes, build-gate', '    needs: [changes, build-gate');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['check nema if: always() (preskocen posao bi prosao)']);
  });

  it('closed-loop izbacen iz needs', () => {
    const m = mutateAgg(', closed-loop, regen-check]', ', regen-check]');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['check ne ovisi o closed-loop']);
  });

  it('regen-check izbacen iz needs', () => {
    const m = mutateAgg(', regen-check]', ']');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['check ne ovisi o regen-check']);
  });

  it('regen-check se vise ne trazi success', () => {
    const m = mutateAgg('test "$REGEN_CHECK" = "success"', 'true');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['check ne trazi success za regen-check']);
  });

  it('regen-check dobio if uvjet', () => {
    const m = checkYml.replace('  regen-check:\n    runs-on:', "  regen-check:\n    if: github.event_name == 'pull_request'\n    runs-on:");
    expect(m).not.toBe(checkYml);
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['regen-check ima if uvjet (mora raditi na svakom PR-u)']);
  });

  it('regen-check vise ne pokrece provjeru svjezine', () => {
    const m = checkYml.replace('run: node scripts/regen-all.mjs --check --fast', 'run: node scripts/regen-all.mjs --list');
    expect(m).not.toBe(checkYml);
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['regen-check ne pokrece regen-all --check --fast']);
  });

  it('jedan rezultat se vise ne trazi success', () => {
    const m = mutateAgg('test "$DIST_GATE" = "success"', 'true');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['check ne trazi success za dist-gate']);
  });

  it('zakomentiran test retka ne vrijedi kao provjera', () => {
    const m = mutateAgg('test "$REGEN_CHECK" = "success"', '# test "$REGEN_CHECK" = "success"');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['check ne trazi success za regen-check']);
  });

  it('dist-gate dobio if uvjet (preskocen bi srusio check na pushu)', () => {
    const m = checkYml.replace('  dist-gate:\n    runs-on:', "  dist-gate:\n    if: github.event_name == 'pull_request'\n    runs-on:");
    expect(m).not.toBe(checkYml);
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['dist-gate ima if uvjet (check bi pao kad je preskocen)']);
  });

  it('closed-loop vise ne vrti test:slow', () => {
    const m = checkYml.replace('        run: npm run test:slow', '        run: echo preskoceno');
    expect(m).not.toBe(checkYml);
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['closed-loop ne pokrece npm run test:slow']);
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
    const m = mutateYml('shard: [1, 2, 3, 4, 5, 6]', 'shard: [1, 2, 3, 4, 5]');
    expect(findGateSplitProblems(pkg.scripts, m)).toContain('nazivnik --shard=i/N ne odgovara broju shardova u matrici');
  });

  it('Node 20 izbačen iz shardova', () => {
    const m = mutateYml("'[24]' || '[20, 24]'", "'[24]' || '[24]'");
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['vitest-shard ne pokriva Node 20 i 24']);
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

// Brzi PR gate (2026-12-11): PR vrti samo Node 24 u vitest shardovima i preskace UX te closed-loop kad
// `changes` javi app=false. Preskok smije proci kroz agregate ISKLJUCIVO uz pull_request + app == 'false'.
describe('brzi PR gate: ciste osnovice i mutacije', () => {
  const mut = (from: string, to: string, i = checkYml.lastIndexOf(from)) => {
    expect(i).toBeGreaterThan(-1);
    return checkYml.slice(0, i) + to + checkYml.slice(i + from.length);
  };

  it('vitest matrica: PR dobiva [24], push/merge_group/dispatch [20, 24]', () => {
    expect(checkYml).toContain("fromJSON(github.event_name == 'pull_request' && '[24]' || '[20, 24]')");
    expect(findGateSplitProblems(pkg.scripts, checkYml)).toEqual([]);
  });

  it('negativna kontrola: PR bez Node 24 pada', () => {
    const m = mut("'[24]' || '[20, 24]'", "'[20]' || '[20, 24]'");
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['vitest-shard na PR-u ne pokriva Node 24']);
  });

  it('mutacija: matrica koja na pushu ispusti Node 20 pada', () => {
    const m = mut("'[24]' || '[20, 24]'", "'[24]' || '[24]'");
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['vitest-shard ne pokriva Node 20 i 24']);
  });

  it('mutacija: matrica vezana uz krivi dogadjaj pada', () => {
    const m = mut("github.event_name == 'pull_request' && '[24]'", "github.event_name == 'push' && '[24]'");
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['vitest-shard: matrica node nije u dopustenom obliku (PR [24], ostalo [20, 24])']);
  });

  it('mutacija: check prihvaca skipped bez uvjeta app == false', () => {
    const m = mut(
      'if [ "$EVENT" = "pull_request" ] && [ "$APP" = "false" ]; then',
      'if [ "$EVENT" = "pull_request" ]; then',
    );
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(["check (closed-loop): preskok nije ogranicen na pull_request + app == 'false'"]);
  });

  it('mutacija: check prihvaca skipped i izvan pull_requesta', () => {
    const m = mut('if [ "$EVENT" = "pull_request" ] && [ "$APP" = "false" ]; then', 'if [ "$APP" = "false" ]; then');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(["check (closed-loop): preskok nije ogranicen na pull_request + app == 'false'"]);
  });

  it('mutacija: check prihvaca skipped uz dodatnu ILI granu', () => {
    const m = mut('test "$CLOSED_LOOP" = "success"', 'test "$CLOSED_LOOP" = "success" || test "$CLOSED_LOOP" = "skipped"');
    const p = findGateSplitProblems(pkg.scripts, m);
    expect(p).toContain('check (closed-loop): skipped se prihvaca izvan ogradjenog bloka');
  });

  it('mutacija: ux-gate prihvaca skipped bez provjere uspjeha `changes`', () => {
    const m = mut(' && [ "$CHANGES_RESULT" = "success" ]', '');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(["ux-gate: preskok nije ogranicen na pull_request + app == 'false'"]);
  });

  it('mutacija: ux-gate prihvaca skipped bez uvjeta app == false', () => {
    const m = mut(' && [ "$APP" = "false" ]; then\n            test "$SHARD_RESULT"', '; then\n            test "$SHARD_RESULT"');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(["ux-gate: preskok nije ogranicen na pull_request + app == 'false'"]);
  });

  it('mutacija: ux-shard preskocen bez izricitog app == false (npr. uvjet == true)', () => {
    const m = mut("    if: needs.changes.outputs.app != 'false'\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    strategy:\n      fail-fast: false\n      matrix:\n        shard", "    if: needs.changes.outputs.app == 'true'\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    strategy:\n      fail-fast: false\n      matrix:\n        shard");
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual([`ux-shard: if mora biti tocno "needs.changes.outputs.app != 'false'" (preskok samo na app == 'false')`]);
  });

  it('mutacija: closed-loop dobio drugi uvjet preskoka', () => {
    const m = mut("  closed-loop:\n    needs: changes\n    if: needs.changes.outputs.app != 'false'", "  closed-loop:\n    needs: changes\n    if: github.event_name != 'push'");
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual([`closed-loop: if mora biti tocno "needs.changes.outputs.app != 'false'" (preskok samo na app == 'false')`]);
  });

  it('mutacija: changes na gresci ne daje app=true (fail safe)', () => {
    const m = mut('|| [ -z "$files" ]; then', '|| [ -z "$files" ] && false; then');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['changes: greska ili prazan popis ne daje app=true (fail safe)']);
  });

  it('mutacija: changes izvan PR-a ne daje app=true', () => {
    const m = mut('if [ "$EVENT" != "pull_request" ]; then\n            echo "app=true"', 'if [ "$EVENT" != "pull_request" ]; then\n            echo "app=false"');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['changes: izvan pull_requesta ne daje app=true']);
  });

  it('mutacija: pull-requests read procurio na razinu workflowa/drugih poslova', () => {
    const m = mut('  dist-gate:\n    runs-on: ubuntu-latest', '  dist-gate:\n    permissions:\n      pull-requests: read\n    runs-on: ubuntu-latest');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['dist-gate ima vlastite dozvole (samo changes smije imati pull-requests read)']);
  });

  it('mutacija: changes izbacen iz needs agregata check', () => {
    const m = mut('needs: [changes, build-gate', 'needs: [build-gate');
    expect(findGateSplitProblems(pkg.scripts, m)).toContain('check ne ovisi o changes');
  });

  it('mutacija: bez sigurnog popisa (datoteka izvan njega, npr. rad/index.html) ne bi pokrenula UX', () => {
    const m = mut(" \\\n            || printf '%s\\n' \"$files\" | grep -Evq '^(docs/|supabase/|\\.claude/|tests/|[^/]*\\.md$)'", '');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['changes: datoteka izvan sigurnog popisa ne daje app=true']);
  });

  it('mutacija: popis aplikacijskih putanja izgubio tests/ux/', () => {
    const m = mut('|tests/ux/', '|');
    expect(findGateSplitProblems(pkg.scripts, m)).toEqual(['changes: putanja tests/ux/ nije medju aplikacijskima']);
  });
});
