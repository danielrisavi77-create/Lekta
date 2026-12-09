// @vitest-environment node
/**
 * MUTACIJA: serverski put opet brise `deep` (nalaz 1 empirijske revizije, 2026-11-29).
 *
 * Kopija src/repair/param-authority.ts bez jedinog retka koji prenosi `deep === true` zivi u
 * privremenom direktoriju; helper vrti cijeli serverski tok s njom. Mutant mora proizvesti TOCNO
 * popis zaostalih osi koji je empirijska revizija izmjerila na stvarnom kodu prije popravka.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveParams } from '../src/repair/param-authority';
import { SERVER_DEEP_PROFILES, serverDeepProblems, type Resolve } from './helpers/server-repair-deep';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const IZVOR = readFileSync(join(root, 'src/repair/param-authority.ts'), 'utf8').replace(/\r\n/g, '\n');
const DEEP_LINE = "  if (clientParams.deep === true && DEEP_SCOPE_FIXERS.has(fixerId) && !('deep' in params)) params.deep = true;\n";
const JSON_IMPORT = "'../../data/generated/repair-params-by-profile.json'";

async function withMutant(mutate: (src: string) => string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-repair-deep-mut-'));
  try {
    const put = join(dir, 'param-authority.ts');
    const jsonPath = join(root, 'data/generated/repair-params-by-profile.json').replace(/\\/g, '/');
    writeFileSync(put, mutate(IZVOR).replace(JSON_IMPORT, JSON.stringify(jsonPath)));
    const modul = (await import(pathToFileURL(put).href)) as { resolveParams: Resolve };
    return await serverDeepProblems(modul.resolveParams);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('mutacija: resolveParams opet gubi deep', () => {
  it('izvor sadrzi tocno jedan redak koji prenosi deep i tocno jedan JSON import', () => {
    expect(IZVOR.split(DEEP_LINE).length).toBe(2);
    expect(IZVOR.split(JSON_IMPORT).length).toBe(2);
  });

  // Izmjereno lokalno: oko 1,5 s po prolazu; dva prolaza plus import kopije.
  it('nemutirana kopija iz privremenog direktorija je cista (isti baseline)', async () => {
    expect(await withMutant((s) => s)).toEqual([]);
    expect(await serverDeepProblems(resolveParams)).toEqual([]);
  }, 120_000);

  it('bez retka koji prenosi deep zaostaju font, velicina, prored i poravnanje na svakom profilu', async () => {
    const problems = await withMutant((s) => s.replace(DEEP_LINE, ''));
    expect(problems).toEqual(
      SERVER_DEEP_PROFILES.flatMap((p) => ['font', 'velicina', 'prored', 'poravnanje'].map((a) => `${p}: ${a} ostaje nakon serverskog popravka`)),
    );
  }, 120_000);

  it('labavija provjera (truthy umjesto === true) pusta string kao deep', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lekta-repair-deep-mut-'));
    try {
      const put = join(dir, 'param-authority.ts');
      const jsonPath = join(root, 'data/generated/repair-params-by-profile.json').replace(/\\/g, '/');
      writeFileSync(put, IZVOR.replace('clientParams.deep === true &&', 'clientParams.deep &&').replace(JSON_IMPORT, JSON.stringify(jsonPath)));
      const modul = (await import(pathToFileURL(put).href)) as { resolveParams: Resolve };
      const out = modul.resolveParams('pravo-integrirani-diplomski', 'pravo-integrirani-diplomski--font', 'font-fixer', { deep: 'true' });
      expect(out.params).toEqual({ fontName: 'Times New Roman', deep: true });
      // Stvarni kod string odbija.
      expect(resolveParams('pravo-integrirani-diplomski', 'pravo-integrirani-diplomski--font', 'font-fixer', { deep: 'true' }).params).toEqual({ fontName: 'Times New Roman' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
