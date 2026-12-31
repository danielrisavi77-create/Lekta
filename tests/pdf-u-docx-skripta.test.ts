// @vitest-environment node
/** Skupna pretvorba PDF-ova: greska jedne datoteke ne zaustavlja ostale, a izlaz ne smije u git stablo. */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pretvoriMapu, uRepozitoriju } from '../scripts/pdf-u-docx-core.mts';

const PDF = join(__dirname, 'fixtures', 'pdf');
let mapa = '';
beforeEach(() => { mapa = mkdtempSync(join(tmpdir(), 'lekta-pdf-u-docx-')); mkdirSync(join(mapa, 'ulaz')); });
afterEach(() => { vi.unstubAllGlobals(); rmSync(mapa, { recursive: true, force: true }); });

describe('skupna pretvorba PDF-ova', () => {
  it('pretvara sve sto moze, biljezi gresku i ne zove mrezu', async () => {
    const mreza = vi.fn();
    vi.stubGlobal('fetch', mreza);
    const ulaz = join(mapa, 'ulaz');
    copyFileSync(join(PDF, 'sken.pdf'), join(ulaz, 'a-sken.pdf'));
    copyFileSync(join(PDF, 'libreoffice.pdf'), join(ulaz, 'b-rad.PDF'));
    writeFileSync(join(ulaz, 'biljeska.txt'), 'nije PDF');
    const izlaz = join(mapa, 'izlaz', 'nova');
    expect(await pretvoriMapu(ulaz, izlaz)).toMatchObject({ pretvoreno: 1, neuspjelo: 1 });
    expect(readdirSync(izlaz).sort()).toEqual(['b-rad.docx', 'pretvorba.csv']);
    const [zaglavlje, sken, rad] = readFileSync(join(izlaz, 'pretvorba.csv'), 'utf8').replace(/\r\n?/g, '\n').trim().split('\n');
    expect(zaglavlje).toBe('id,stranica,upozorenja,nemjerljivo,greska');
    expect(sken).toMatch(/^"a-sken","","","","PDF nema teksta/);
    expect(rad).toMatch(/^"b-rad","\d+","[^"]+","[^"]*structure\.heading\.word-styles[^"]*",""$/);
    expect(mreza).not.toHaveBeenCalled();
  });

  it('ista imena ne prepisuju jedno drugo, a ime ne moze postati formula', async () => {
    const ulaz = join(mapa, 'ulaz');
    for (const ime of ['=1+1.pdf', 'rad.PDF', 'rad.pdf']) writeFileSync(join(ulaz, ime), 'x');
    const izlaz = join(mapa, 'izlaz');
    await pretvoriMapu(ulaz, izlaz, async () => ({ docxBytes: new Uint8Array([1]), producer: 'word', pages: 1, warnings: ['a "b"'], unmeasurable: [] }));
    expect(readFileSync(join(izlaz, 'pretvorba.csv'), 'utf8').replace(/\r\n?/g, '\n').trim().split('\n').slice(1)).toEqual(
      ["'=1+1", 'rad', 'rad-2'].map((id) => `"${id}","1","a ""b""","",""`));
  });

  it('odbija izlaz u git stablu prije pisanja, i kroz poveznicu; mapa izvan stabla prolazi', async () => {
    const repo = join(mapa, 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    symlinkSync(repo, join(mapa, 'precac'), 'junction');
    for (const cilj of [join(repo, 'novo'), join(mapa, 'precac', 'novo'), join(__dirname, 'novo-ne-smije-nastati')]) {
      await expect(pretvoriMapu(join(mapa, 'ulaz'), cilj)).rejects.toThrow('ODBIJENO');
      expect(existsSync(cilj)).toBe(false);
    }
    expect(uRepozitoriju(join(mapa, 'izlaz'))).toBe(false);
  });
});
