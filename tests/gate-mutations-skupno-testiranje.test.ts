// @vitest-environment node
/** Gard privatnosti: izvjestaj i mapa imena stvarnih radova ne smiju zavrsiti u git stablu ni u ulazu. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { razlogOdbijanjaIzlaza } from '../scripts/skupno-testiranje-core.mjs';
import { problemiIzlaza } from './helpers/skupno-izlaz';

const IZVOR = resolve(dirname(fileURLToPath(import.meta.url)), '../scripts/skupno-testiranje-core.mjs');
let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lekta-skupno-mutacija-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('mutacije: izlaz skupnog testiranja', () => {
  it('stvarni gard je cist', () => {
    expect(problemiIzlaza(razlogOdbijanjaIzlaza, join(dir, 's'))).toEqual([]);
  });

  it.each([
    ['bez provjere repozitorija', "if (jeUnutar(stvarnaPutanja(korijen), cilj)) return 'u-repozitoriju';", '',
      ['korijen repozitorija: null', 'novi direktorij u repozitoriju: null', 'simbolicka veza u repozitorij: null']],
    ['bez razrjesavanja veza', 'const cilj = stvarnaPutanja(izlaz);', 'const cilj = resolve(izlaz);',
      ['simbolicka veza u repozitorij: null']],
    ['bez provjere git stabla', "if (existsSync(join(dir, '.git'))) return 'u-git-stablu';", '',
      ['drugi git klon: null']],
    ['bez provjere ulaza', "if (jeUnutar(izvor, cilj) || jeUnutar(cilj, izvor)) return 'preklapa-ulaz';", '',
      ['unutar ulaza: null', 'iznad ulaza: null']],
  ])('%s', async (_ime, original, mutacija, ocekivano) => {
    const izvor = readFileSync(IZVOR, 'utf8');
    expect(izvor.split(original)).toHaveLength(2);
    mkdirSync(join(dir, 'm'));
    const kopija = join(dir, 'm', 'mutant.mjs');
    writeFileSync(kopija, izvor.replace(original, () => mutacija));
    const mutant = await import(`${pathToFileURL(kopija).href}?m=${randomUUID()}`);
    expect(problemiIzlaza(mutant.razlogOdbijanjaIzlaza, join(dir, 's'))).toEqual(ocekivano);
  });
});
