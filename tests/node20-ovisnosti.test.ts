// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Repozitorij podrzava Node 20 (`engines`), ali PR vrti Vitest samo na Nodeu 24. Zato su unpdf 3 i
 * vitest 5 (2026-12-23) prosli PR i srusili master, a crveni master zaustavlja oznake izdanja.
 * Ovaj gard cita lockfile, pa istu nadogradnju obara vec na PR-u, na bilo kojem Nodeu.
 */
interface LockEntry { version: string; engines?: { node?: string } }
type Lock = Record<string, LockEntry>;

/** Zatecene ovisnosti koje deklariraju noviji Node, a izmjereno rade na 20 (master zelen do 2026-12-23). */
const IZMJERENO_RADI = new Set(['@babel/parser@8']);

/** Dopusta li raspon `engines.node` neku verziju 20.x; oblik koji ne znamo procitati nije dopusten. */
function dopustaNode20(range: string): boolean {
  return range.split('||').some((dio) => {
    const m = /^\s*(\^|>=|~)?\s*v?(\d+)(?:\.[\dx*]+)*\s*$/u.exec(dio);
    if (!m) return dio.trim() === '*';
    return m[1] === '>=' ? Number(m[2]) <= 20 : Number(m[2]) === 20;
  });
}

function problemi(izravne: string[], lock: Lock): string[] {
  return izravne.flatMap((ime) => {
    const paket = lock[`node_modules/${ime}`];
    if (!paket) return [`${ime}: nema ga u lockfileu`];
    const [major, minor] = paket.version.split('.').map(Number);
    // unpdf 3 ne deklarira engines, a njegov PDF.js trazi globalni `Iterator` (Node 22).
    if (ime === 'unpdf' && (major !== 1 || minor > 7)) return [`unpdf ${paket.version}: ne radi na Nodeu 20`];
    const range = paket.engines?.node;
    if (!range || dopustaNode20(range) || IZMJERENO_RADI.has(`${ime}@${major}`)) return [];
    return [`${ime} ${paket.version}: trazi Node ${range}`];
  });
}

describe('izravne ovisnosti rade na Nodeu 20', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const lock: Lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
  const izravne = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });

  it('repozitorij i dalje obecava Node 20, a nijedna izravna ovisnost ga ne iskljucuje', () => {
    expect(pkg.engines.node).toBe('>=20');
    expect(izravne.length).toBeGreaterThan(10);
    expect(problemi(izravne, lock)).toEqual([]);
  });

  it('negativna kontrola: obje nadogradnje koje su srusile master padaju', () => {
    const srusen: Lock = {
      ...lock,
      'node_modules/unpdf': { version: '3.0.0' },
      'node_modules/vitest': { version: '5.1.2', engines: { node: '^22.12.0 || ^24.0.0 || >=26.0.0' } },
    };
    expect(problemi(izravne, srusen).sort()).toEqual([
      'unpdf 3.0.0: ne radi na Nodeu 20',
      'vitest 5.1.2: trazi Node ^22.12.0 || ^24.0.0 || >=26.0.0',
    ]);
  });

  it.each([['>=18', true], ['^20.19.0 || >=22.12.0', true], ['>= 14', true], ['>=22', false], ['^22.18.0 || >=24.11.0', false], ['nesto', false]])(
    'raspon %s -> %s', (range, ocekivano) => { expect(dopustaNode20(range)).toBe(ocekivano); });
});
