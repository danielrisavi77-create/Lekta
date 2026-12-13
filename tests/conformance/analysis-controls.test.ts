import { describe, expect, it } from 'vitest';
import { VERIFIED_PROFILE_REGISTRY } from '../../src/profiles/profile-registry';
import { analysisControls, controlProblems } from '../helpers/analysis-controls';

describe('Sastavljeni profil i zasebno izazvano odstupanje', () => {
  for (const { id, workTypes } of VERIFIED_PROFILE_REGISTRY) {
    for (const workType of workTypes) {
      for (const control of analysisControls({ id, profileId: id, workType })) {
        const scope = control.id === 'reference.completeness' ? 'opća provjera' : 'postavka profila';
        it(`${scope} · ${id} · ${workType} · ${control.id}`, async () => {
          expect(await controlProblems(control)).toEqual([]);
        });
      }
    }
  }
});
