/**
 * Provjera vidljivog teksta iz real-corpus harnessa (zamjena izuzeca za cijeli dokument).
 * Cisti baseline nad tablicom i izravna negativna kontrola na stvarnom kvaru iz audita.
 */
import { describe, expect, it } from 'vitest';
import { visibleParagraphs, visibleTextContractProblems } from './helpers/visible-text-contract';
import { visibleTextScenarioProblems } from './helpers/visible-text-scenarios';
import { docXml, para } from './helpers/typography-contract';

describe('visible-text-contract', () => {
  it('tablica: svako krsenje prijavljeno, nijedna dopustena promjena nije', () => {
    expect(visibleTextScenarioProblems(visibleTextContractProblems)).toEqual([]);
  });

  it('negativna kontrola: "1,5" -> "1, 5" daje tocno imenovano krsenje', () => {
    expect(visibleTextContractProblems({
      beforeXml: docXml([para('Porasla je za 1,5 posto.')]),
      afterXml: docXml([para('Porasla je za 1, 5 posto.')]),
      changedFixerIds: ['croatian-typography-fixer'],
      typographyCategories: ['missing-space-after-punctuation'],
    })).toEqual(['zasticen oblik promijenjen: broj "1,5" (prije 1, poslije 0)']);
  });

  it('rezultat polja ne ulazi u vidljivi tekst, tabulator i prijelom su razmak', () => {
    const xml = docXml(['<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>a</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>b</w:t></w:r></w:p>']);
    expect(visibleParagraphs(xml)).toEqual(['a b']);
  });
});
