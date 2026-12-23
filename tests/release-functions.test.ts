// @vitest-environment node
/**
 * Popis funkcija objave izvodi se iz uvoza (scripts/release-functions.mjs). Rucni citac uvoza postoji jer
 * se provjera ulaza vrti prije `npm ci`; ovdje se dokazuje da ne vidi manje od pravog bundlera.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';

import { changedFunctions, declaredVerifyJwt, functionInputs, functionNames, relativeImports } from '../scripts/release-functions.mjs';
import { buildInfo, bakedRulesVersion } from '../scripts/write-build-info.mjs';

const root = join(import.meta.dirname, '..');
const TOML = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
const changed = (changedFiles: string[], over: { baselineToml?: string; toml?: string } = {}) =>
  changedFunctions({ root, changedFiles, baselineToml: TOML, toml: TOML, ...over }).map((c) => c.fn);

/** Ulazi koje vidi esbuild; vanjski paketi ostaju izvana. */
async function bundledInputs(fn: string): Promise<string[]> {
  const r = await esbuild.build({
    absWorkingDir: root, entryPoints: [`supabase/functions/${fn}/index.ts`], bundle: true, write: false, metafile: true,
    format: 'esm', platform: 'neutral', logLevel: 'silent', packages: 'external',
    plugins: [{ name: 'vanjski', setup: (b) => { b.onResolve({ filter: /^(npm:|jsr:|https?:|node:)/ }, (a) => ({ path: a.path, external: true })); } }],
  });
  return Object.keys(r.metafile.inputs).map((p) => p.replaceAll('\\', '/'));
}

describe('popis funkcija objave iz stvarnih uvoza', () => {
  it('rucni citac vidi svaku datoteku koju bundler stavlja u paket, za svaku funkciju', async () => {
    const names = functionNames(root);
    expect(names.length).toBeGreaterThanOrEqual(27);
    for (const fn of names) {
      const mine = new Set(functionInputs(root, fn));
      expect((await bundledInputs(fn)).filter((p) => !mine.has(p)), fn).toEqual([]);
    }
  }, 60_000);

  it('promjena uvezenog modula ili podataka imenuje funkciju iako njezina mapa nije dirnuta', () => {
    expect(changed(['data/generated/profile-rules-server.json'])).toEqual(['profile-rules']);
    expect(changed(['src/analytics/event-sanitizer.ts'])).toEqual(['analytics-event']);
    expect(changed(['src/report/pricing.ts'])).toEqual(['create-checkout', 'generate-report', 'process-bonus-outbox', 'repair-docx', 'webhook-mor']);
    // Negativna kontrola: nepovezana promjena ne trazi nijednu funkciju.
    expect(changed(['README.md', 'src/ui/app.ts'])).toEqual([]);
  });

  it('preokrenut verify_jwt i zajednicki deno.json su promjena funkcije', () => {
    const baselineToml = TOML.replace(/(\[functions\.health\]\s*\n)verify_jwt = false/, '$1verify_jwt = true');
    expect(baselineToml).not.toBe(TOML);
    expect(changed([], { baselineToml })).toEqual(['health']);
    expect(changed(['supabase/functions/deno.json'])).toEqual(functionNames(root));
  });

  it('citac: oblici uvoza koji ulaze i oni koji ne ulaze u paket', () => {
    expect(relativeImports([
      "import a from './a.ts';", "import {\n  b,\n  type C,\n} from '../b.ts';", "export * from './c.ts';", "import './d.ts';",
      "const e = await import('./e.ts');", "import data from '../f.json' with { type: 'json' };",
      "import type { T } from './samo-tip.ts';", "import { createClient } from 'npm:x@1';",
    ].join('\n')).sort()).toEqual(['../b.ts', '../f.json', './a.ts', './c.ts', './d.ts', './e.ts']);
  });

  it('verify_jwt se cita iz pravog bloka; blok bez vrijednosti izostaje', () => {
    const m = declaredVerifyJwt('[functions.a]\n# verify_jwt = true\n[functions.b]\nverify_jwt = false # javno\n[analytics]\nverify_jwt = true\n');
    expect([...m]).toEqual([['b', false]]);
  });

  it('build-info nosi istu verziju skupa pravila koju profile-rules pece u svoj paket', () => {
    const artifact = JSON.parse(readFileSync(join(root, 'data', 'generated', 'profile-rules-server.json'), 'utf8')) as { datasetVersion: string };
    expect(bakedRulesVersion()).toBe(artifact.datasetVersion);
    expect(buildInfo('a'.repeat(40)).rulesVersion).toBe(artifact.datasetVersion);
    expect(() => bakedRulesVersion(join(root, 'package.json'))).toThrow(/datasetVersion/);
  });
});
