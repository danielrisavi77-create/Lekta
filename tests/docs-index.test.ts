// @vitest-environment node
/**
 * L4 (DAN-1627): indeks docs/README.md pokriva tocno .md datoteke u korijenu docs/ (gard u
 * tests/helpers/docs-index.ts). Baseline je stvarno stablo; mutacije mijenjaju stvarni indeks ili
 * stvarni popis datoteka i traze tocan problem.
 */
import { describe, expect, it } from 'vitest';
import { docsIndexProblems, realDocsIndex } from './helpers/docs-index';

const { readme, rootFiles } = realDocsIndex();

describe('indeks docs/README.md', () => {
  it('baseline: svaki dokument u korijenu je indeksiran i svaka poveznica vodi na postojeci', () => {
    expect(docsIndexProblems(readme, rootFiles)).toEqual([]);
  });

  it('MUTACIJA: novi dokument u korijenu bez unosa u indeksu obara gard', () => {
    expect(docsIndexProblems(readme, [...rootFiles, 'NOVA_PRIMOPREDAJA.md'])).toEqual(['docs/NOVA_PRIMOPREDAJA.md nije u docs/README.md']);
  });

  it('MUTACIJA: dokument premjesten u arhivu, a poveznica u indeksu ostala, obara gard', () => {
    expect(docsIndexProblems(readme, rootFiles.filter((f) => f !== 'GOLDEN.md'))).toEqual(['docs/README.md upucuje na docs/GOLDEN.md, a nije u korijenu docs/']);
  });

  it('MUTACIJA: uklonjen unos iz indeksa obara gard', () => {
    const m = readme.replace(/^- \[VISION\.md\]\(VISION\.md\).*\n/m, '');
    expect(m).not.toBe(readme);
    expect(docsIndexProblems(m, rootFiles)).toEqual(['docs/VISION.md nije u docs/README.md']);
  });

  it('MUTACIJA: obrisan STANJE.md obara gard', () => {
    const m = readme.replace(/\]\(STANJE\.md\)/, '](arhiva/)');
    expect(docsIndexProblems(m, rootFiles.filter((f) => f !== 'STANJE.md'))).toEqual(['docs/STANJE.md ne postoji']);
  });

  it('arhivirane primopredaje i stari planovi nisu u korijenu', () => {
    for (const f of ['NASTAVAK_SLJEDECA_SESIJA.md', 'HANDOFF_REPAIR_IDEMPOTENCE.md', 'LEKTA_90_DAY_PLAN.md']) expect(rootFiles).not.toContain(f);
  });
});
