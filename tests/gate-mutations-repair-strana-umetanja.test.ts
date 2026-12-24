// @vitest-environment node
/** MUTACIJA (B7): dio se opet umece na stranu koju izvor ne trazi. Mutant mora dati TOCAN popis. */
import { describe, expect, it } from 'vitest';
import { sectionPlaceProblems } from './helpers/section-places';
import { once, withMutants } from './helpers/source-mutant';

const problems = (from?: string, to = '') => withMutants(
  [{ relative: 'src/analysis/required-sections-structure.ts', mutate: from === undefined ? undefined : (s) => once(s, from, to) }],
  (m) => sectionPlaceProblems(m.analyzeRequiredSectionsStructure),
);

describe('mutacija: strana umetanja obveznog dijela', () => {
  it('nemutirana kopija je cista', async () => expect(await problems()).toEqual([]));

  it.each<[string, string, string, string[]]>([
    ['susjed s bilo kojim mjestom', ' && places[other] === places[kind]', '', [
      'prednji bez uvoda: originality-statement 3 before',
      'prednji uz priloge kad stranu nista ne dokazuje: originality-statement 5 before',
      'kraj ne ide ispred literature uz popis: summary-hr 9 after',
      'izmedju zakljucka i literature bez susjeda: figure-list 9 before',
      'izmedju zakljucka i literature bez susjeda: abbreviation-list 9 before',
      'istovrsni susjed ispred uvoda ne vrijedi: figure-list 11 before',
    ]],
    ['susjed s bilo koje strane', '&& (places[kind] ? border !== undefined && index > border : border === undefined || index < border)', '', [
      'kraj uz istovrsni dio sprijeda: keywords-hr 1 after',
      'istovrsni susjed ispred uvoda ne vrijedi: figure-list 1 before',
    ]],
    ['bez uvoda nema strane', 'intro.index : closing[0]?.index', 'intro.index : undefined', [
      'bez uvoda stranu dokazuje literatura: summary-hr 6 after',
    ]],
    ['prilozi opet susjed', "other !== 'appendices' && ", '', [
      'prednji uz priloge kad stranu nista ne dokazuje: originality-statement 3 before',
    ]],
    ['uvod je mjesto i za straznji dio', '!atEnd && !place && ', '!atEnd && ', [
      'kraj uz izjavu sprijeda: summary-hr 3 before',
      'kraj uz istovrsni dio sprijeda: keywords-hr 3 before',
      'kraj ne ide ispred literature uz popis: summary-hr 1 before',
      'kraj uz priloge ispred literature: summary-hr 1 before',
      'izmedju zakljucka i literature bez susjeda: figure-list 1 before',
      'izmedju zakljucka i literature bez susjeda: abbreviation-list 1 before',
      'istovrsni susjed ispred uvoda ne vrijedi: figure-list 3 before',
      'iza zadnjeg teksta stoji tablica: summary-hr 1 before',
      'iza naslova na kraju stoji slika: summary-hr 1 before',
    ]],
    ['kraj rada se ne nudi', "atEnd || place === 'end', ", 'atEnd, ', [
      'kraj uz izjavu sprijeda: summary-hr nije pronađeno sigurno body-level sidro za umetanje',
      'kraj uz istovrsni dio sprijeda: keywords-hr nije pronađeno sigurno body-level sidro za umetanje',
      'kraj bez uvoda: summary-hr nije pronađeno sigurno body-level sidro za umetanje',
      'kraj ne ide ispred literature uz popis: summary-hr nije pronađeno sigurno body-level sidro za umetanje',
      'kraj uz priloge ispred literature: summary-hr nije pronađeno sigurno body-level sidro za umetanje',
      'iza naslova na kraju stoji slika: summary-hr nije pronađeno sigurno body-level sidro za umetanje',
    ]],
    ['razlog za polozaj ispred literature', 'place ? BEFORE_REFERENCES : ', '', [
      'izmedju zakljucka i literature bez susjeda: figure-list nije pronađeno sigurno body-level sidro za umetanje',
      'izmedju zakljucka i literature bez susjeda: abbreviation-list nije pronađeno sigurno body-level sidro za umetanje',
      'istovrsni susjed ispred uvoda ne vrijedi: figure-list nije pronađeno sigurno body-level sidro za umetanje',
    ]],
    ['sadrzaj iza zadnjeg teksta se ne gleda', '!endsAt || ', 'true || ', [
      'iza zadnjeg teksta stoji tablica: summary-hr 8 after',
    ]],
    ['naslov na kraju ne vrijedi', 'return isHeadingParagraph({ text: anchorTextOfXml(range.ownXml), styleId })\n    || ', 'return ', [
      'iza naslova na kraju stoji slika: summary-hr nije pronađeno sigurno body-level sidro za umetanje',
    ]],
  ])('%s', async (_name, from, to, expected) => expect(await problems(from, to)).toEqual(expected));
});
