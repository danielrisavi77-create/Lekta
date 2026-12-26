// @vitest-environment node
/** MUTACIJA (B7): obvezni dio se opet nudi na nedokazanom mjestu. Mutant mora dati TOCAN popis. */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { safePlaceProblems } from './helpers/required-section-safe-place';

const problems = (from?: string, to = '') => withMutants(
  [{ relative: 'src/analysis/required-sections-structure.ts', mutate: from === undefined ? undefined : (s) => once(s, from, to) }],
  (m) => safePlaceProblems(m.analyzeRequiredSectionsStructure),
);

describe('mutacija: sigurno mjesto obveznog dijela', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => expect(await problems()).toEqual([]));

  it.each<[string, string, string, string[]]>([
    ['rijec uvod bilo gdje u tekstu opet je uvod', '(?:uvod|introduction)$/;', '(?:uvod|introduction)\\b/;', [
      'recenica s rijeci uvod nije uvod: 1 before',
      'naslov rada "Uvod u ..." bez uvoda: 1 before',
      'isti tekst na naslovnici i iza sadrzaja je dvojba: 3 before',
      '"Uvod u ..." iza sadrzaja bez stila naslova: 2 before',
      '"Uvod u ..." iza sadrzaja kao podnaslov: 2 before',
      '"Uvod u ..." iza drugog poglavlja nije pocetak: 4 before',
    ]],
    ['proizvoljno mjesto bez uvoda', "const last = atEnd ? [...paragraphs].reverse().find((p) => hasText(p)) : undefined;\n  return last && (!endsAt || endsAt(byIndex.get(last.index)!)) ? anchorAt(last, 'after')", "const last = [...paragraphs].reverse().find((p) => hasText(p));\n  return last ? anchorAt(last, atEnd ? 'after' : 'before')", [
      'rad bez uvoda, uvod samo u zapisu literature: 6 before',
      'recenica s rijeci uvod nije uvod: 3 before',
      'naslov rada "Uvod u ..." bez uvoda: 4 before',
      'isti tekst na naslovnici i iza sadrzaja je dvojba: 4 before',
      '"Uvod u ..." iza sadrzaja bez stila naslova: 3 before',
      '"Uvod u ..." iza sadrzaja kao podnaslov: 3 before',
      '"Uvod u ..." iza drugog poglavlja nije pocetak: 5 before',
      'potpoglavlje 2.1. Uvod nije uvod rada: 3 before',
      'dva ravnopravna uvoda: 4 before',
    ]],
    ['razina ne razlikuje uvod rada od potpoglavlja', 'levelOf(p) ?? Infinity', '1', [
      'uvod prve razine ispred uvoda u potpoglavlju: u radu je više naslova „Uvod”, pa mjesto umetanja nije sigurno; dodaj ovaj dio ručno',
    ]],
    ['prvi od dva uvoda', 'if (najvisi.length === 1) return', 'if (najvisi.length) return', [
      'dva ravnopravna uvoda: 1 before',
    ]],
    ['"Uvod u ..." nije prvi naslov iza sadrzaja', 'levelOf(p) !== null && !found.has(p.index));', "levelOf(p) !== null && /uvod/i.test(p.text));", [
      '"Uvod u ..." iza drugog poglavlja nije pocetak: 4 before',
    ]],
    ['isti tekst na naslovnici', '(first.text)).length === 1;', '(first.text)).length > 0;', [
      'isti tekst na naslovnici i iza sadrzaja je dvojba: 3 before',
    ]],
    ['sadrzaj nije uvjet', 'if (contents.length !== 1) return { reason: NO_PLACE };', 'if (contents.length !== 1) contents.splice(0, contents.length, { index: 0, text: "" });', [
      'naslov rada "Uvod u ..." bez uvoda: 1 before',
    ]],
    ['stil naslova nije uvjet', 'levelOf(first) === 1 && ', '', [
      '"Uvod u ..." iza sadrzaja kao podnaslov: 2 before',
    ]],
  ])('%s', async (_name, from, to, expected) => expect(await problems(from, to)).toEqual(expected));
});
