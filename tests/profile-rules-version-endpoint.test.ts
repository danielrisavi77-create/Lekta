// @vitest-environment node
/**
 * `profile-rules?v=1&meta=version` IZVRSEN iz stvarnog index.ts: vraca verziju skupa, ne dira bazu i ne
 * trosi dnevni slot, a obican upit i dalje trosi slot. Smoke objave ga zove nad produkcijom.
 */
import { join } from 'node:path';
import esbuild from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';

import { bakedRulesVersion } from '../scripts/write-build-info.mjs';

const root = join(import.meta.dirname, '..');
let handler: (req: Request) => Promise<Response>;
const rpc: string[] = [];

beforeAll(async () => {
  const r = await esbuild.build({
    absWorkingDir: root, entryPoints: ['supabase/functions/profile-rules/index.ts'], bundle: true, write: false, format: 'cjs', platform: 'neutral', logLevel: 'silent',
    plugins: [{
      name: 'supabase-lazni',
      setup(b) {
        b.onResolve({ filter: /^npm:/ }, (a) => ({ path: a.path, namespace: 'lazni' }));
        b.onLoad({ filter: /.*/, namespace: 'lazni' }, () => ({ contents: 'export const createClient = () => globalThis.__lazniKlijent;' }));
      },
    }],
  });
  const g = globalThis as unknown as { __lazniKlijent: unknown };
  g.__lazniKlijent = { auth: { getUser: async () => ({ data: {} }) }, rpc: async (name: string) => { rpc.push(name); return { data: true }; } };
  const Deno = { env: { get: (k: string) => ({ SUPABASE_URL: 'https://x.test', SUPABASE_SERVICE_ROLE_KEY: 'lazni' })[k] }, serve: (h: typeof handler) => { handler = h; } };
  new Function('Deno', 'module', 'exports', r.outputFiles[0].text)(Deno, { exports: {} }, {});
}, 30_000);

const pozovi = (query: string, headers: Record<string, string> = { 'cf-connecting-ip': '203.0.113.7' }) =>
  handler(new Request(`https://x.test/functions/v1/profile-rules${query}`, { headers }));

describe('profile-rules: upit verzije', () => {
  it('vraca verziju pecenog skupa bez pravila, bez baze i bez cachea', async () => {
    rpc.length = 0;
    const res = await pozovi('?v=1&meta=version');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ v: 1, datasetVersion: bakedRulesVersion() });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(rpc).toEqual([]);
  });

  it('kontrola: obican upit i nepoznat meta idu istim putem kao prije (slot, 400)', async () => {
    rpc.length = 0;
    expect((await pozovi('?v=1&profileId=ne-postoji&rv=abc')).status).toBe(404);
    expect(rpc).toEqual(['claim_ip_rate_slot']);
    expect((await pozovi('?v=1&meta=sve')).status).toBe(400);
    expect((await pozovi('?v=1&meta=version', {})).status).toBe(403);
  });
});
