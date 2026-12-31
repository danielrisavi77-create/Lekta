// @vitest-environment node
/**
 * MUTACIJE garda nad rucnim prijelomom stranice u `src/repair/paragraph-cleanup.ts`: svaki trag po
 * kojem se niz praznih odlomaka prepoznaje kao prijelom ima mutanta koji obara bas njegov scenarij.
 */
import { describe, expect, it } from 'vitest';
import { manualPageBreakProblems } from './helpers/repair-rucni-prijelom';
import { once, withMutants } from './helpers/source-mutant';

const problems = (mutate: (src: string) => string) =>
  withMutants([{ relative: 'src/repair/paragraph-cleanup.ts', mutate }], (m) => manualPageBreakProblems(m.stripOrphanedEmptyParagraphs));

const MUTANTS: ReadonlyArray<readonly [string, string, string, string[]]> = [
  ['stil naslova', '  if (hasNonBodyStyle(paragraph, bodyStyleId)) return true;\n', '', [
    'naslov dijela sa stilom: obrisano 3, ocekivano 0',
  ]],
  ['poravnanje', '  if (/<w:jc\\b[^>]*w:val="(?:center|right|end)"/.test(paragraph)) return true;\n', '', [
    'sredisnje poravnat redak: obrisano 3, ocekivano 0',
  ]],
  ['podebljanost', '  if (isAllBold(paragraph)) return true;\n', '', ['podebljan redak: obrisano 3, ocekivano 0']],
  ['naslov dijela po tekstu', ' && PART_HEADING_RE.test(text)', ' && false', [
    'naslov dijela bez stila: obrisano 3, ocekivano 0',
    'numerirani naslov bez stila: obrisano 3, ocekivano 0',
    'natpis tablice: obrisano 3, ocekivano 0',
    'neprekinuti odjeljak nije prijelom: obrisano 5, ocekivano 0',
    'niz prije odjeljka na novoj stranici: obrisano 5, ocekivano 2',
  ]],
  ['Wordov trag nove stranice', '(wordBreak || ', '(', ['Word je zabiljezio novu stranicu: obrisano 3, ocekivano 0']],
  ['duljina niza', 'length >= MANUAL_PUSH_MIN_LENGTH || ', '', ['dug niz pred obicnim odlomkom: obrisano 7, ocekivano 0']],
  ['raniji nizovi na istoj stranici', '    last = first;\n', '    last = first;\n    pushBelow = false;\n', [
    'raniji niz na istoj stranici: obrisano 2, ocekivano 0',
    'neprekinuti odjeljak nije prijelom: obrisano 2, ocekivano 0',
    'naslovnica bez stila naslova i bez prijeloma: obrisano 2, ocekivano 0',
  ]],
  ['tip sljedeceg odjeljka', '(?:continuous|nextColumn)', '(?:nextColumn)', [
    'neprekinuti odjeljak nije prijelom: obrisano 2, ocekivano 0',
  ]],
  ['tvrdi prijelom ponistava guranje', '    if (items[last].hardBreak) pushBelow = false;\n', '', [
    'niz prije tvrdog prijeloma, guranje iza njega: obrisano 0, ocekivano 2',
    'niz prije odjeljka na novoj stranici: obrisano 0, ocekivano 2',
  ]],
];

describe('mutacija: rucni prijelom stranice praznim odlomcima', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await problems((s) => s)).toEqual([]);
  }, 60_000);

  it.each(MUTANTS)('%s', async (_name, from, to, expected) => {
    expect(await problems((s) => once(s, from, to))).toEqual(expected);
  }, 60_000);

  it('bez cijelog garda dijelovi se opet penju na prethodnu stranicu', async () => {
    const found = await problems((s) => once(s, 'match.qualifies = false;', 'match.qualifies = true;'));
    expect(found).toContain('naslovnica bez stila naslova i bez prijeloma: obrisano 13, ocekivano 0');
    expect(found).toContain('naslov dijela bez stila: obrisano 3, ocekivano 0');
  }, 60_000);
});
