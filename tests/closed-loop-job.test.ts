// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// Ugovor posla `closed-loop`. Do 2026-11-29 bio je zaseban workflow repair-slow.yml; sad je posao
// u check.yml koji obvezni agregat `check` trazi zelenim (vidi tests/helpers/ci-gate-split.ts).
const root = process.cwd();
const checkYml = readFileSync(resolve(root, '.github/workflows/check.yml'), 'utf8');

type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
type Workflow = { on?: Record<string, unknown>; permissions?: Record<string, string>; jobs?: Record<string, { steps?: Step[]; if?: string; needs?: string }> };

describe('closed-loop posao u check.yml', () => {
  const doc = parse(checkYml) as Workflow;
  const steps = doc.jobs?.['closed-loop']?.steps ?? [];

  it('vrti se na pushu, PR-u i merge queueu, samo s pravom citanja', () => {
    expect(Object.keys(doc.on ?? {})).toEqual(expect.arrayContaining(['push', 'pull_request', 'merge_group']));
    expect(doc.permissions).toEqual({ contents: 'read' });
  });

  it('instalira kroz setup-deps na Node 24 i pokrece npm run test:slow', () => {
    // Instalacija ide kroz composite akciju; tests/ci-workflow-cache.test.ts dokazuje da ona
    // na promasaj kesa stvarno pokrece `npm ci`.
    const deps = steps.find((s) => s.uses === './.github/actions/setup-deps');
    expect(deps?.with?.['node-version']).toBe(24);
    expect(steps.map((s) => s.run).filter(Boolean)).toEqual(['npm run test:slow']);
  });

  it('na PR-u se preskace samo uz izricit app == false iz posla changes', () => {
    // Brzi PR gate (2026-12-11): preskok je dopusten samo kad `changes` izricito javi app=false;
    // agregat `check` ga prihvaca samo uz isti uvjet (tests/helpers/ci-gate-split.ts, mutacije u
    // tests/gate-mutations-ci.test.ts). Na push i merge_group `changes` uvijek daje app=true.
    expect(doc.jobs?.['closed-loop']?.needs).toBe('changes');
    expect(doc.jobs?.['closed-loop']?.if).toBe("needs.changes.outputs.app != 'false'");
  });

  it('repair-slow.yml vise ne postoji (zatvoreni krug se ne vrti dvaput)', () => {
    expect(() => readFileSync(resolve(root, '.github/workflows/repair-slow.yml'))).toThrow();
  });
});
