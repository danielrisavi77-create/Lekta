// @vitest-environment node
/**
 * MUTACIJE: serverski gard mentorove iznimke (src/repair/param-authority.ts, `resolveRequestParams`).
 *
 * Kopija izvora s jednom izmjenom zivi u privremenom direktoriju; helper
 * tests/helpers/mentor-param-authority.ts usporedjuje njezin izlaz sa zlatnim zapisom i vraca
 * imena scenarija koji odstupaju. Svaki mutant mora oboriti tocno scenarije koje njegov gard stiti.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveRequestParams } from '../src/repair/param-authority';
import { mentorAuthorityProblems, type ResolveRequest } from './helpers/mentor-param-authority';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const IZVOR = readFileSync(join(root, 'src/repair/param-authority.ts'), 'utf8').replace(/\r\n/g, '\n');
const JSON_IMPORT = "'../../data/generated/repair-params-by-profile.json'";

const STROGA_OZNAKA = "if (mentorOverride !== true || resolved.source !== 'profile') return resolved;";
const GRANICE = '  typeof value === \'number\' && Number.isFinite(value) && value >= range.min && value <= range.max;';
const SKUP_FONTOVA = "if (key === 'fontName') return typeof value === 'string' ? MENTOR_ALLOWED_FONTS.get(value.trim().toLowerCase()) : undefined;";
const CIJELI_ODBACAJ = '    if (value === undefined) return resolved;';

async function problemsOf(mutate: (src: string) => string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-repair-mentor-mut-'));
  try {
    const put = join(dir, 'param-authority.ts');
    const jsonPath = join(root, 'data/generated/repair-params-by-profile.json').replace(/\\/g, '/');
    writeFileSync(put, mutate(IZVOR).replace(JSON_IMPORT, JSON.stringify(jsonPath)));
    const modul = (await import(pathToFileURL(put).href)) as { resolveRequestParams: ResolveRequest };
    return mentorAuthorityProblems(modul.resolveRequestParams);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('mutacije: mentorova iznimka na serveru', () => {
  it('svaki mutirani redak postoji tocno jednom', () => {
    for (const line of [STROGA_OZNAKA, GRANICE, SKUP_FONTOVA, CIJELI_ODBACAJ, JSON_IMPORT]) {
      expect(IZVOR.split(line).length, line).toBe(2);
    }
  });

  it('baseline: stvarni kod i nemutirana kopija su cisti', async () => {
    expect(mentorAuthorityProblems(resolveRequestParams)).toEqual([]);
    expect(await problemsOf((s) => s)).toEqual([]);
  });

  it('labavija oznaka (truthy umjesto === true) prihvaca string i broj', async () => {
    const problems = await problemsOf((s) => s.replace(STROGA_OZNAKA, "if (!mentorOverride || resolved.source !== 'profile') return resolved;"));
    expect(problems).toEqual(['font oznaka kao string', 'font oznaka kao broj']);
  });

  it('bez oznake uopce: server prihvaca klijentovu vrijednost i bez mentorova propisa', async () => {
    const problems = await problemsOf((s) => s.replace(STROGA_OZNAKA, "if (resolved.source !== 'profile') return resolved;"));
    expect(problems).toEqual(['font bez oznake', 'font oznaka false', 'font oznaka kao string', 'font oznaka kao broj', 'velicina bez oznake', 'margine bez oznake']);
  });

  it('bez granica: brojke izvan raspona prolaze', async () => {
    const problems = await problemsOf((s) => s.replace(GRANICE, "  typeof value === 'number' && Number.isFinite(value);"));
    expect(problems).toEqual([
      'velicina mentor ispod granice', 'velicina mentor iznad granice',
      'prored mentor iznad granice', 'prored mentor ispod granice',
      'margine mentor jedna iznad granice', 'margine mentor jedna ispod granice',
    ]);
  });

  it('bez skupa fontova: proizvoljan font prolazi', async () => {
    const problems = await problemsOf((s) => s.replace(SKUP_FONTOVA, "if (key === 'fontName') return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;"));
    // Bez skupa nema ni kanonskog naziva: 'arial' ostaje malim slovima.
    expect(problems).toEqual(['font mentor malim slovima i razmacima', 'font mentor izvan dopustenog skupa']);
  });

  it('djelomicna zamjena: nevaljan kljuc se preskace umjesto da vrati fakultetsku vrijednost', async () => {
    const problems = await problemsOf((s) => s.replace(CIJELI_ODBACAJ, '    if (value === undefined) continue;'));
    expect(problems).toEqual([
      'font mentor izvan dopustenog skupa', 'font mentor prazan', 'font mentor bez vrijednosti',
      'velicina mentor ispod granice', 'velicina mentor iznad granice', 'velicina mentor kao string', 'velicina mentor NaN',
      'prored mentor iznad granice', 'prored mentor ispod granice', 'prored mentor beskonacan',
      'margine mentor jedna iznad granice', 'margine mentor jedna ispod granice', 'margine mentor bez donje',
    ]);
  });
});
