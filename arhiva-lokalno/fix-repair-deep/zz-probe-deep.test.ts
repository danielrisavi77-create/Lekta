// @vitest-environment happy-dom
import { it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveParams } from '../src/repair/param-authority';
import { serverDeepProblems } from './helpers/server-repair-deep';
it('probe', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-probe-'));
  const a = join(dir, 'a.ts'); writeFileSync(a, 'export const x: number = 1;');
  const b = join(dir, 'b.mjs'); writeFileSync(b, "import j from " + JSON.stringify(pathToFileURL(join(process.cwd(), 'package.json')).href) + " with { type: 'json' }; export const n = j.name;");
  const fsA = '/@fs/' + a.replace(/\\/g, '/');
  for (const [k, f] of [['ts-url', () => import(pathToFileURL(a).href)], ['ts-fs', () => import(/* @vite-ignore */ fsA)], ['mjs-json', () => import(pathToFileURL(b).href)]] as const) {
    try { console.log('OK', k, JSON.stringify(await (f as () => Promise<unknown>)())); } catch (e) { console.log('ERR', k, String(e).slice(0, 200)); }
  }
  try { console.log('OK server', JSON.stringify(await serverDeepProblems(resolveParams, ['pravo-integrirani-diplomski']))); } catch (e) { console.log('ERR server', String(e).slice(0, 200)); }
}, 120000);
