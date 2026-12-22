// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

// Mutacije gardova privatnosti i sigurnosti godisnjeg pregleda: osobna imena u javnom izvjestaju, ispis
// tudjeg teksta u issue, privatna mreza i prijedlog roka koji glumi potvrdu.
const SOURCE = join(import.meta.dirname, '..', 'scripts', 'source-watch');
const MODULES = ['core.mjs', 'extract.mjs', 'fetcher.mjs', 'text.mjs'];
const dirs: string[] = [];
afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

async function problems(file?: string, from?: string, to?: string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'source-watch-'));
  dirs.push(dir);
  for (const name of MODULES) {
    let text = readFileSync(join(SOURCE, name), 'utf8').replace(/\r/g, '');
    if (name === file) {
      expect(text.split(from as string), 'sidro mutacije mora postojati tocno jednom').toHaveLength(2);
      text = text.replace(from as string, () => to as string);
    }
    writeFileSync(join(dir, name), text);
  }
  const load = (name: string) => import(/* @vite-ignore */ pathToFileURL(join(dir, name)).href);
  const core = await load('core.mjs');
  const fetcher = await load('fetcher.mjs');
  const proposal = { id: 'a', deadlineDate: '2027-01-28', quote: 'Predaja rada', locator: 'x', sourceSha256: 'a'.repeat(64), sourceUrl: 'https://f.example.hr/', confirmed: true };
  const checks: [string, boolean][] = [
    ['ime u adresi', !core.isShareable('', 'https://f.example.hr/radovi/izmisljena-osobic.pdf')],
    ['tekst izlazi iz koda', !/`/.test(core.safeText('a ` @netko').slice(1, -1))],
    ['privatna adresa', !fetcher.isPublicHttpUrl('http://169.254.169.254/')],
    ['potvrdjen prijedlog', core.proposalProblems({ schemaVersion: 1, proposals: [proposal], manual: [], rejectedIds: [] }).length > 0],
  ];
  return checks.filter(([, ok]) => !ok).map(([name]) => name);
}

describe('mutacije: godisnji pregled izvora', () => {
  it('BASELINE: nemutirani izvor je cist', async () => {
    expect(await problems()).toEqual([]);
  });

  it.each([
    ['ime u adresi', 'text.mjs', 'if (strangers >= 2) return true;', ''],
    ['tekst izlazi iz koda', 'core.mjs', ".replace(/`/g, \"'\")", ''],
    ['privatna adresa', 'fetcher.mjs', 'isIP(host) === 0 && ', ''],
    ['potvrdjen prijedlog', 'core.mjs', 'if (p?.confirmed !== false)', 'if (false)'],
  ])('mutant se hvata: %s', async (name, file, from, to) => {
    expect(await problems(file, from, to)).toEqual([name]);
  });
});
