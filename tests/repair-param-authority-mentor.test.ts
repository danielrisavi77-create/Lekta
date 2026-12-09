// @vitest-environment node
/**
 * ZLATNI ZAPIS: sto server vraca kad zahtjev nosi mentorovu vrijednost.
 *
 * Biljezi zateceno ponasanje serverskog razrjesavanja parametara (src/repair/param-authority.ts)
 * nad tablicom scenarija iz tests/helpers/mentor-param-authority.ts. Svaka promjena izlaza mora
 * proci kroz izricitu izmjenu `tests/fixtures/param-authority-mentor.golden.json`.
 */
import { describe, expect, it } from 'vitest';
import { resolveParams } from '../src/repair/param-authority';
import { MENTOR_SCENARIOS, mentorAuthorityProblems, type ResolveRequest } from './helpers/mentor-param-authority';

// Zateceno: server oznaku zahtjeva ne cita.
const server: ResolveRequest = (profileRef, ruleId, fixerId, clientParams) => resolveParams(profileRef, ruleId, fixerId, clientParams);

describe('resolveParams: zlatni zapis mentorovih scenarija', () => {
  it('svaki scenarij daje zapisani izvor i parametre', () => {
    expect(MENTOR_SCENARIOS.length).toBeGreaterThan(30);
    expect(mentorAuthorityProblems(server)).toEqual([]);
  });
});
