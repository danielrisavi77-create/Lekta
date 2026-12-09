/**
 * Drugi prolaz popravka naslova je no-op (audit placenog popravka, 2026-12-09).
 *
 * Prije brane drugi prolaz je nakon ponovne analize ponovno birao stavke rucnog sadrzaja (tab je
 * u prvom prolazu postao razmak), a prvi prolaz je zapise literature pretvarao u Heading1.
 * Negativna kontrola: `tests/gate-mutations-repair-fixeri.test.ts` (brana bez pravila za sadrzaj
 * i literaturu vraca te kandidate).
 */
import { describe, expect, it } from 'vitest';
import { applyFixers } from '../src/repair/apply-fixers';
import { headingSecondPassProblems } from './helpers/repair-heading-second-pass';

const CASES = [
  { fixture: 'tests/fixtures/docx-authored/effectus--seminar--diplomski--uskladjen.docx', profileId: 'effectus-seminarski' },
  { fixture: 'tests/fixtures/docx-authored/adu--seminar--diplomski--neuredan.docx', profileId: 'fpzg-politologija-zavrsni' },
  { fixture: 'tests/fixtures/docx-word/manual-toc.docx', profileId: 'fpzg-politologija-zavrsni' },
];

describe('heading-style-fixer: drugi prolaz na stvarnim fixturima', () => {
  for (const c of CASES) {
    it(c.fixture.split('/').pop()!, async () => {
      expect(await headingSecondPassProblems(applyFixers as never, c)).toEqual([]);
    }, 120_000);
  }
});
