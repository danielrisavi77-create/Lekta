// @vitest-environment node
/**
 * POCETNI PAKET RUTE `/rad/`: kod rezultata i popravka ne smije se vratiti u staticki graf ulaza.
 *
 * Izmjereno 2026-12-22 (produkcijski build, 390 px, 1,6 Mbit/s, 150 ms, CPU 4x): prije je do
 * upotrebljivog gumba trebalo 75 zahtjeva i 452 kB. Velicinu u bajtovima cuva `ENTRY_BUDGETS.rad`
 * u `vite.config.ts`, ali on pada tek u buildu; ovaj gard kaze KOJI je modul vratio teret.
 */
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkEntryBudgets } from '../src/build/bundle-entry-graph';
import { DISK, collectStaticGraph, type IzvorDatoteka } from './helpers/module-graph';

const ROOT = resolve(__dirname, '..');
const ULAZ = resolve(ROOT, 'src/routes/workspace/main.ts');
const LIJENO = [
  'src/ui/result-parts.ts', 'src/ui/repair-panel.ts', 'src/ui/repair-items.ts', 'src/ui/repair-item-assembly.ts',
  'src/ui/results/results-cockpit.ts', 'src/ui/results/visual-result-model.ts', 'src/ui/demo-results.ts',
  'src/ui/standalone-report.ts', 'src/ui/results/mentor-tasks.ts', 'src/title-pages/template-loader.ts',
  'src/ui/repair-panel.css', 'src/ui/results/result-visuals.css', 'src/preflight/preflight-panel.css',
];

function graf(izvor?: IzvorDatoteka): string[] {
  return [...collectStaticGraph(ULAZ, izvor)].map((p) => relative(ROOT, p).split('\\').join('/'));
}

describe('pocetni paket /rad/', () => {
  it('ne sadrzi nijedan modul ekrana rezultata ni popravka', () => {
    const g = graf();
    // SENTINEL: slijep obilazak bi vratio samo ulaz i prosao vakuumski.
    expect(g).toContain('src/ui/app.ts');
    expect(g.length).toBeGreaterThan(80);
    expect(g.filter((p) => LIJENO.includes(p))).toEqual([]);
  });

  it('NEGATIVNA KONTROLA: staticki uvoz u app.ts odmah vrati lijeni dio u graf', () => {
    const app = resolve(ROOT, 'src/ui/app.ts');
    const izvor: IzvorDatoteka = { ...DISK, procitaj: (p) => (p === app ? "import { resultParts } from './result-parts';\n" : '') + DISK.procitaj(p) };
    expect(graf(izvor)).toEqual(expect.arrayContaining(LIJENO));
  });

  it('svaki popisani modul postoji i stvarno dolazi kroz lijeni dio', () => {
    const lijeni = [...collectStaticGraph(resolve(ROOT, 'src/ui/result-parts.ts'))].map((p) => relative(ROOT, p).split('\\').join('/'));
    expect(LIJENO.filter((p) => !lijeni.includes(p))).toEqual([]);
  });

  it('budzet ulaza je tik iznad izmjerenog, pa ga povratak lijenog dijela rusi', () => {
    const cfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8').replace(/\r\n?/g, '\n');
    const budzet = Number(cfg.match(/^\s*rad: (\d+) \* 1024,$/m)?.[1]) * 1024;
    const IZMJERENO = 531_000;
    const REPAIR_PANEL = 77_366;
    const bundle = (kod: number) => ({ 'rad.js': { type: 'chunk', name: 'rad', isEntry: true, code: 'x'.repeat(kod), imports: [] } });
    expect(checkEntryBudgets(bundle(IZMJERENO), { rad: budzet })).toEqual([]);
    expect(checkEntryBudgets(bundle(IZMJERENO + REPAIR_PANEL), { rad: budzet }).map((p) => p.kind)).toEqual(['over-budget']);
  });

  it('korisnik koji posegne za datotekom pokrece dohvat unaprijed', () => {
    const app = readFileSync(resolve(ROOT, 'src/ui/app.ts'), 'utf8').replace(/\r\n?/g, '\n');
    expect(app).toMatch(/for\(const ev of \['pointerdown','dragenter','focusin'\]\)\$\('#dropzone'\)\?\.addEventListener\(ev,prefetchResultParts\)/);
    expect(app).toMatch(/if\(file\)\{prefetchResultParts\(\);/);
  });
});
