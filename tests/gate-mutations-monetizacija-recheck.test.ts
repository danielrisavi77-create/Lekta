// @vitest-environment node
/**
 * Mutacije garda H1 (audit naplate 2026-12): besplatan ponovni popravak samo za isti rad. Svaka
 * mutacija mijenja IZVOR (fingerprint.ts, slot-logic.ts ili repair-docx), prevodi ga u memoriji i tvrdi
 * tocan problem koji gard javlja. Baseline je u tests/repair-recheck.test.ts.
 */
import { describe, expect, it } from 'vitest';
import {
  FINGERPRINT_SRC,
  REPAIR_DOCX_SRC,
  SLOT_LOGIC_SRC,
  loadModules,
  readLf,
  repairDocxWiringProblems,
  repairRecheckProblems,
} from './helpers/repair-recheck-guard';

function mutiraj(path: string, od: string, u: string): string {
  const src = readLf(path);
  const mutated = src.replace(od, u);
  expect(mutated, `mutacija nije primijenjena: ${od.slice(0, 60)}`).not.toBe(src);
  return mutated;
}

describe('mutacije: H1 ponovni popravak', () => {
  it('baseline kroz isti esbuild put je cist (mutacije mjere izvor, ne put ucitavanja)', async () => {
    expect(repairRecheckProblems(await loadModules())).toEqual([]);
  });

  it('popravak koristi labavo podudaranje izvjestaja (stanje prije H1) i obara gard', async () => {
    const m = await loadModules({
      [SLOT_LOGIC_SRC]: mutiraj(SLOT_LOGIC_SRC, 'repairFingerprintMatch(s.fingerprint, ctx.fingerprint', 'fingerprintMatch(s.fingerprint, ctx.fingerprint'),
    });
    expect(repairRecheckProblems(m)).toEqual([
      'isti rad, sazetak dodan na naslovnicu (procjena naslova se mijenja): new_slot, ocekivano recheck',
      'drugi rad istog naslova i istih poglavlja: recheck(bind=false), ocekivano new_slot',
      'kandidat bez dovoljno sadrzaja uz slot sa sadrzajem: recheck(bind=false), ocekivano new_slot',
      'naslijedjen slot, isti naslov i samo genericka poglavlja: recheck(bind=true), ocekivano new_slot',
    ]);
  });

  it('genericki naslov ("uvod") opet jaki match naslova i obara gard', async () => {
    const m = await loadModules({
      [FINGERPRINT_SRC]: mutiraj(FINGERPRINT_SRC, 'return isDistinctiveTitle(a.titleNorm) && a.titleNorm === b.titleNorm;', 'return a.titleNorm.length > 0 && a.titleNorm === b.titleNorm;'),
    });
    expect(repairRecheckProblems(m)).toEqual(['izvjestaj: dva rada s naslovom "Uvod": recheck(bind=undefined), ocekivano new_slot']);
  });

  it('podudaranje sadrzaja bez praga slicnosti obara gard', async () => {
    const m = await loadModules({
      [FINGERPRINT_SRC]: mutiraj(FINGERPRINT_SRC, 'return r !== null && r.jaccard >= CONTENT_MIN_JACCARD && r.containment >= CONTENT_MIN_CONTAINMENT;', 'return r !== null;'),
    });
    expect(repairRecheckProblems(m)).toEqual([
      'drugi rad istog naslova i istih poglavlja: recheck(bind=false), ocekivano new_slot',
      'dva rada bez naslovnice koja pocinju s "Uvod": recheck(bind=false), ocekivano new_slot',
    ]);
  });

  it('strop ponovnih popravaka po slotu uklonjen obara gard', async () => {
    const m = await loadModules({
      [SLOT_LOGIC_SRC]: mutiraj(SLOT_LOGIC_SRC, '(counts[s.id] ?? 0) < cap', 'true'),
    });
    expect(repairRecheckProblems(m)).toEqual(['10 ponovnih popravaka slota u 24h (strop): recheck(bind=false), ocekivano rate_limited:recheck_slot']);
  });

  it('nepoznat broj ponovnih popravaka tumacen kao nula (fail-open) obara gard', async () => {
    const m = await loadModules({
      [SLOT_LOGIC_SRC]: mutiraj(SLOT_LOGIC_SRC, ': undefined;\n      if (!free)', ': matching[0];\n      if (!free)'),
    });
    expect(repairRecheckProblems(m)).toEqual(['broj ponovnih popravaka nepoznat: recheck(bind=false), ocekivano rate_limited:recheck_slot']);
  });

  it('naslijedjeni slot bez vezanja sadrzaja obara gard', async () => {
    const m = await loadModules({
      [SLOT_LOGIC_SRC]: mutiraj(SLOT_LOGIC_SRC, 'const bindContent = !free.fingerprint.content && !!ctx.fingerprint.content;', 'const bindContent = false;'),
    });
    expect(repairRecheckProblems(m)).toEqual(['naslijedjen slot, isti rad: recheck(bind=false), ocekivano recheck']);
  });

  it('repair-docx bez strogog nacina obara gard ozicenja', () => {
    const src = mutiraj(REPAIR_DOCX_SRC, "{ dailyCap, match: 'repair', recheckDailyCap: RECHECK_SLOT_DAILY_CAP }", '{ dailyCap }');
    expect(repairDocxWiringProblems(src)).toEqual(['repair-docx: odluka nije u strogom nacinu popravka sa stropom po slotu']);
  });

  it('repair-docx bez otiska sadrzaja obara gard ozicenja', () => {
    const src = mutiraj(REPAIR_DOCX_SRC, '        bodyParagraphs: extractParagraphTextsFromDocx(documentXml),\n', '');
    expect(repairDocxWiringProblems(src)).toEqual(['repair-docx: otisak popravka nema otisak sadrzaja']);
  });

  it('repair-docx koji gutanje greske brojanja pretvara u nulu obara gard ozicenja', () => {
    const src = mutiraj(REPAIR_DOCX_SRC, "        return json({ error: 'internal' }, 500);\n      }\n      const recheckCountBySlot", "      }\n      const recheckCountBySlot");
    expect(repairDocxWiringProblems(src)).toEqual(['repair-docx: greska brojanja ponovnih popravaka nije fail-closed (500)']);
  });
});
