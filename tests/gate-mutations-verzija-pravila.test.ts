// @vitest-environment node
/**
 * Mutacije provjere verzije skupa pravila (src/report/profile-rules-client.ts). Gard nad bodovanjem:
 * mutira se IZVOR klijenta, izvrsi se, i mjeri se bi li pravila krive verzije dosla do bodovanja.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';

type Client = typeof import('../src/report/profile-rules-client');
const root = join(import.meta.dirname, '..');
const SOURCE = readFileSync(join(root, 'src', 'report', 'profile-rules-client.ts'), 'utf8').replace(/\r\n?/g, '\n');

function load(source: string, buildVersion?: string): Client {
  const js = esbuild.transformSync(source, {
    loader: 'ts', format: 'cjs', ...(buildVersion ? { define: { __LEKTA_RULES_VERSION__: JSON.stringify(buildVersion) } } : {}),
  }).code;
  const mod = { exports: {} as Client };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, () => ({}));
  return mod.exports;
}

/** Sto klijent napravi kad posluzitelj nosi `server`, stranica `site`, a build `build`. */
async function ishod(client: Client, server: string, site: string | null): Promise<string> {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const out = await client.fetchProfileRules({ endpoint: 'https://x.test/profile-rules' }, 'p', null, (async (url: string) =>
    String(url) === '/build-info.json'
      ? (site ? json(200, { rulesVersion: site }) : json(404, {}))
      : json(200, { v: 1, profileId: 'p', datasetVersion: server, profile: {}, repairEntries: [] })) as unknown as typeof fetch);
  return out.kind;
}

/** Problemi provjere: krivo prihvacena ili krivo odbijena pravila. */
async function problemi(source: string): Promise<string[]> {
  const c = load(source, 'NOVA');
  const out: string[] = [];
  if (await ishod(c, 'NOVA', null) !== 'ok') out.push('ista verzija odbijena');
  if (await ishod(c, 'STARA', 'NOVA') !== 'unavailable') out.push('boduje se po skupu starijem od stranice');
  if (await ishod(c, 'DRUGA', null) !== 'unavailable') out.push('boduje se kad se stanje stranice ne zna');
  if (await ishod(c, 'NOVIJA', 'NOVIJA') !== 'ok') out.push('objava obara vec otvorenu karticu');
  return out;
}

function mutiraj(from: string, to: string): string {
  const out = SOURCE.replace(from, to);
  if (out === SOURCE) throw new Error(`mutacija nije nasla izvor: ${from}`);
  return out;
}

describe('mutacije: verzija skupa pravila u klijentu', () => {
  it('baseline cisto, a verzija dolazi iz builda (vite define)', async () => {
    expect(await problemi(SOURCE)).toEqual([]);
    expect(await ishod(load(SOURCE), 'BILO-KOJA', null)).toBe('ok'); // dev i testovi: bez builda nema usporedbe
  });

  it('uklonjena usporedba (stanje do 2026-12-22) tiho boduje po starom skupu', async () => {
    expect(await problemi(mutiraj('if (!expected || data.datasetVersion === expected)', 'if (expected || !expected)')))
      .toEqual(['boduje se po skupu starijem od stranice', 'boduje se kad se stanje stranice ne zna']);
  });

  it('klijent koji ne cita verziju iz builda nikad ne usporedjuje', async () => {
    expect(await problemi(mutiraj("typeof __LEKTA_RULES_VERSION__ === 'string' && __LEKTA_RULES_VERSION__ ? __LEKTA_RULES_VERSION__ : null", 'null')))
      .toEqual(['boduje se po skupu starijem od stranice', 'boduje se kad se stanje stranice ne zna']);
  });

  it('odbijanje svake razlike rusi analizu u karticama otvorenima prije objave', async () => {
    expect(await problemi(mutiraj('(await publishedRulesVersion(fetchImpl)) === data.datasetVersion', 'false')))
      .toEqual(['objava obara vec otvorenu karticu']);
  });
});
