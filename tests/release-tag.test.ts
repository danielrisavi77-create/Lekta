// @vitest-environment node
/**
 * L4 (DAN-1627): oznaka izdanja i docs/STANJE.md.
 *   - logika plana (scripts/release-tag.mjs) izvrsena nad primjerima;
 *   - baseline garda workflowa (tests/helpers/release-tag-workflow.ts);
 *   - svjezina docs/STANJE.md: commitana datoteka je bit-identicna svjezem renderu
 *     (inace: `npm run stanje` i commit izlaza uz promjenu izvora).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE_PATHS, latestTag, nextVersion, planTag, touchesCore } from '../scripts/release-tag.mjs';
import { RELEASE_TAG_WORKFLOW_PATH, releaseTagWorkflowProblems } from './helpers/release-tag-workflow';
import { buildStanje, renderStanje, STANJE_PATH } from './helpers/stanje';

const lf = (p: string) => readFileSync(p, 'utf8').replace(/\r\n?/g, '\n');

describe('plan oznake izdanja', () => {
  it('prvi tag je verzija iz package.json, bez obzira na putanje', () => {
    expect(planTag({ pkgVersion: '2.2.2', tags: [], changedFiles: null })).toEqual({ tag: 'v2.2.2', version: '2.2.2', previous: null, reason: 'prvi tag' });
  });

  it('promjena jezgre nakon taga daje iduci patch; package.json ostaje pod', () => {
    const p = planTag({ pkgVersion: '2.2.2', tags: ['v2.2.2'], changedFiles: ['src/repair/apply-fixers.ts'] });
    expect(p).toMatchObject({ tag: 'v2.2.3', previous: 'v2.2.2' });
    expect(nextVersion('2.2.2', ['v2.2.2', 'v2.2.3'])).toBe('2.2.4');
  });

  it('rucno dignut package.json iznad zadnjeg taga vrijedi', () => {
    expect(nextVersion('2.3.0', ['v2.2.9'])).toBe('2.3.0');
    expect(nextVersion('3.0.0', ['v2.10.4'])).toBe('3.0.0');
  });

  it('nikad unatrag i nikad postojeci tag: niza verzija u package.json ne spusta tag', () => {
    expect(nextVersion('2.2.0', ['v2.2.5'])).toBe('2.2.6');
    expect(nextVersion('2.2.5', ['v2.2.5'])).toBe('2.2.6');
  });

  it('semver se usporeduje brojcano, ne kao tekst; tagovi izvan vX.Y.Z se ignoriraju', () => {
    expect(latestTag(['v2.9.0', 'v2.10.0', 'proof-1', 'v3.0.0-rc1'])).toBe('v2.10.0');
  });

  it('promjena izvan jezgre i paketa pravila ne daje tag', () => {
    const p = planTag({ pkgVersion: '2.2.2', tags: ['v2.2.2'], changedFiles: ['docs/STANJE.md', 'src/ui/app.ts', '.github/workflows/check.yml'] });
    expect(p).toEqual({ tag: null, previous: 'v2.2.2', reason: 'promjene ne diraju jezgru ni pakete pravila' });
  });

  it('paket pravila (ruleEntries draft) i serverski popravak su jezgra; srodne putanje nisu', () => {
    expect(touchesCore(['data/profiles/ffzg/drafts/zavrsni.json'])).toBe(true);
    expect(touchesCore(['supabase/functions/repair-docx/index.ts'])).toBe(true);
    expect(touchesCore(['src/repairs-ui/x.ts', 'data/profiles-old.json', 'supabase/functions/repair-docx-v2/index.ts'])).toBe(false);
    expect(CORE_PATHS.every((p) => p.endsWith('/'))).toBe(true);
  });

  it('upute u jezgri ili paketu pravila (CLAUDE.md, README) ne daju tag (v2.2.3 od 19. 12. 2026.)', () => {
    expect(touchesCore(['data/profiles/CLAUDE.md', 'src/repair/CLAUDE.md', 'data/profiles/README.MD'])).toBe(false);
    expect(planTag({ pkgVersion: '2.2.2', tags: ['v2.2.2'], changedFiles: ['CLAUDE.md', 'data/profiles/CLAUDE.md'] }).tag).toBeNull();
    expect(touchesCore(['data/profiles/CLAUDE.md', 'data/profiles/repair-map.json'])).toBe(true);
  });

  it('postoji tag, a popis promjena nije zadan: baca, ne taguje naslijepo', () => {
    expect(() => planTag({ pkgVersion: '2.2.2', tags: ['v2.2.2'], changedFiles: null })).toThrow();
  });

  it('verzija koja nije X.Y.Z baca', () => {
    expect(() => nextVersion('2.2', [])).toThrow();
  });
});

describe('gard workflowa oznake izdanja', () => {
  it('stvarni release-tag.yml nema nijedan problem (baseline)', () => {
    expect(releaseTagWorkflowProblems(lf(RELEASE_TAG_WORKFLOW_PATH))).toEqual([]);
  });
});

describe('docs/STANJE.md', () => {
  it('commitana datoteka je bit-identicna svjezem renderu (inace: npm run stanje)', () => {
    expect(lf(resolve(import.meta.dirname, '..', STANJE_PATH))).toBe(renderStanje(buildStanje()));
  });

  it('render nema datuma ni commita (determinizam)', () => {
    const md = renderStanje(buildStanje());
    expect(md).not.toMatch(/\b20\d\d-\d\d-\d\d\b|\b[0-9a-f]{40}\b/);
    expect(md.endsWith('\n')).toBe(true);
  });

  it('brojke dolaze iz izvora i nisu nule', () => {
    const s = buildStanje();
    expect(s.profili.ukupno).toBe(Object.values(s.profili.poStatusu).reduce((a, b) => a + b, 0));
    for (const n of [s.profili.ukupno, s.profili.jedinica, s.ustanove, s.provjere, s.fixeri]) expect(n).toBeGreaterThan(0);
  });
});
