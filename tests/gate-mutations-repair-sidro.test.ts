// @vitest-environment node
/**
 * MUTACIJA: sidro obveznog dijela opet pada na stavku sadrzaja (audit placenog popravka,
 * 2026-12-09). Sidro odreduje gdje `required-section-fixer` umece vidljivi naslov, pa je gard
 * nad popravkom.
 *
 * Kopija src/analysis/required-sections-structure.ts zivi u privremenom direktoriju, s relativnim
 * importima prepisanima na apsolutne putanje. Mutant mora dati TOCAN popis problema.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { analyzeRequiredSectionsStructure } from '../src/analysis/required-sections-structure';
import { requiredSectionAnchorProblems } from './helpers/required-section-anchor';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'src/analysis/required-sections-structure.ts');
const IZVOR = readFileSync(SRC, 'utf8').replace(/\r\n/g, '\n');

const PRAZAN_SKUP = '  return out;\n}\n\ninterface NamedPlace';
const UVOD_FILTER = 'paragraphs.find((p) => !tocEntries.has(p.index) && /\\b(?:uvod|introduction)\\b/i';
const UVOD_BEZ_FILTERA = 'paragraphs.find((p) => /\\b(?:uvod|introduction)\\b/i';
const FALLBACK_FILTER = '=> !tocEntries.has(candidate.index) && anchorAt(';
const FALLBACK_BEZ_FILTERA = '=> anchorAt(';

async function withMutant(mutate: (src: string) => string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-sidro-mut-'));
  try {
    const put = join(dir, 'required-sections-structure.ts');
    const abs = (rel: string) => JSON.stringify(join(root, 'src/analysis', rel).replace(/\\/g, '/'));
    const src = mutate(IZVOR)
      .replace("'./typography-structure.ts'", abs('./typography-structure.ts'))
      .replace("'../repair/anchor-text.ts'", abs('../repair/anchor-text.ts'))
      .replace("'../repair/paragraph-enumeration.ts'", abs('../repair/paragraph-enumeration.ts'))
      .replace("'../repair/page-tail.ts'", abs('../repair/page-tail.ts'))
      .replace("'./heading-structure.ts'", abs('./heading-structure.ts'))
      // L1 (DAN-1629): normalizacija i matcher aliasa zive u zajednickoj jezgri.
      .replace("'../core/text.ts'", abs('../core/text.ts'));
    writeFileSync(put, src);
    const modul = (await import(pathToFileURL(put).href)) as { analyzeRequiredSectionsStructure: typeof analyzeRequiredSectionsStructure };
    return requiredSectionAnchorProblems(modul.analyzeRequiredSectionsStructure);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('mutacija: sidro obveznog dijela na stavci sadrzaja', () => {
  it('izvor sadrzi tocno jedno mjesto za svaku mutaciju', () => {
    expect(IZVOR.split(PRAZAN_SKUP).length).toBe(2);
    expect(IZVOR.split(UVOD_FILTER).length).toBe(2);
    expect(IZVOR.split(FALLBACK_FILTER).length).toBe(2);
  });

  it('nemutirana kopija iz privremenog direktorija je cista (isti baseline)', async () => {
    expect(await withMutant((s) => s)).toEqual([]);
    expect(requiredSectionAnchorProblems(analyzeRequiredSectionsStructure)).toEqual([]);
  });

  it('bez prepoznavanja stavki sadrzaja sidro pada na sadrzaj, a postojeci dio postaje dvojben', async () => {
    expect(await withMutant((s) => s.replace(PRAZAN_SKUP, '  return new Set<number>();\n}\n\ninterface NamedPlace'))).toEqual([
      'rucni sadrzaj s tabulatorom: sidro 2 "1 uvod 1" before, ocekivano 4 "1 uvod" before',
      'rucni sadrzaj nakon zamjene tabulatora razmakom: sidro 2 "1 uvod 1" before, ocekivano 4 "1 uvod" before',
      'vodilica od tocaka: sidro 1 "uvod 1" before, ocekivano 2 "uvod" before',
      'Wordov stil stavke sadrzaja: sidro 1 "uvod" before, ocekivano 2 "uvod" before',
      'stavka sadrzaja ne udvostrucuje postojeci dio: summary-hr present=false confidence=low',
      'rad bez uvoda sa stavkom popisa na kraju: sidro 2 "slika prva 3" before, ocekivano 1 "tijelo rada dovoljne duljine da nije naslov sa zavrsnom tockom" after',
    ]);
  });

  /** Do 2026-12-24 su se dva filtra pokrivala; otkad uvod nema zamjenu, svaki cuva svoj scenarij. */
  it('bez filtra uvoda sidro opet pada na sadrzaj', async () => {
    expect(await withMutant((s) => s.replace(UVOD_FILTER, UVOD_BEZ_FILTERA))).toEqual([
      'rucni sadrzaj s tabulatorom: sidro 2 "1 uvod 1" before, ocekivano 4 "1 uvod" before',
      'rucni sadrzaj nakon zamjene tabulatora razmakom: sidro 2 "1 uvod 1" before, ocekivano 4 "1 uvod" before',
      'vodilica od tocaka: sidro 1 "uvod 1" before, ocekivano 2 "uvod" before',
      'Wordov stil stavke sadrzaja: sidro 1 "uvod" before, ocekivano 2 "uvod" before',
    ]);
  });

  it('bez filtra u zadnjoj mogucnosti sidro pada na stavku popisa', async () => {
    expect(await withMutant((s) => s.replace(FALLBACK_FILTER, FALLBACK_BEZ_FILTERA))).toEqual([
      'rad bez uvoda sa stavkom popisa na kraju: sidro 2 "slika prva 3" before, ocekivano 1 "tijelo rada dovoljne duljine da nije naslov sa zavrsnom tockom" after',
    ]);
  });
});
