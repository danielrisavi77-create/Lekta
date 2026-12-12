// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { citationChoiceProblems } from './helpers/citation-choice';
import { applyCitationChoice } from '../src/analysis/citation-choice';

function mutate(from: string, to: string) {
  return withMutants([{ relative: 'src/analysis/citation-choice.ts', mutate: source => once(source, from, to) }],
    mod => citationChoiceProblems(mod.applyCitationChoice));
}

describe('DAN-6: granica izričitog odabira stila', () => {
  it('čisti slučajevi', () => expect(citationChoiceProblems(applyCitationChoice)).toEqual([]));
  it('otkriva bodovanje bez konkretnog odabira', async () => {
    expect(await mutate('settings.citationStyleExplicit === true', 'true'))
      .toEqual(['nedostaje tvrdnja', 'preporuka', 'pretpostavljeni datum', 'pravni stil']);
  });
  it('otkriva gubitak učinka potvrde korisnika', async () => {
    expect(await mutate('settings.citationStyleExplicit === true', 'false')).toEqual(['potvrđeno']);
  });
  it('čuva samostalnu odredbu profila', async () => {
    expect(await mutate('!profile.accessDateFromProfile', 'true')).toEqual(['neovisan zahtjev']);
  });
  it('otkriva kažnjavanje prema neodabranom pravnom stilu', async () => {
    expect(await mutate("check.id.startsWith('legal.')", 'false')).toEqual(['pravni stil']);
  });
});
