// @vitest-environment node
/**
 * ZLATNI ZAPIS: sto server vraca kad zahtjev nosi mentorovu vrijednost.
 *
 * Biljezi ponasanje serverskog razrjesavanja parametara (`resolveRequestParams`,
 * src/repair/param-authority.ts, isti poziv kao repair-docx) nad tablicom scenarija iz
 * tests/helpers/mentor-param-authority.ts. Svaka promjena izlaza mora proci kroz izricitu izmjenu
 * `tests/fixtures/param-authority-mentor.golden.json`. Mutacije: tests/gate-mutations-repair-mentor.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { resolveParams, resolveRequestParams } from '../src/repair/param-authority';
import { MENTOR_SCENARIOS, mentorAuthorityProblems, readMentorGolden, type ResolveRequest } from './helpers/mentor-param-authority';

describe('resolveRequestParams: zlatni zapis mentorovih scenarija', () => {
  it('svaki scenarij daje zapisani izvor i parametre', () => {
    expect(MENTOR_SCENARIOS.length).toBeGreaterThan(30);
    expect(mentorAuthorityProblems(resolveRequestParams)).toEqual([]);
  });

  it('negativna kontrola: put koji oznaku ne cita (stari resolveParams) odstupa tocno na prihvacenim iznimkama', () => {
    const stari: ResolveRequest = (profileRef, ruleId, fixerId, clientParams) => resolveParams(profileRef, ruleId, fixerId, clientParams);
    const prihvaceno = readMentorGolden().filter((row) => row.source === 'mentor-override').map((row) => row.naziv);
    expect(prihvaceno.length).toBeGreaterThan(10);
    expect(mentorAuthorityProblems(stari)).toEqual(prihvaceno);
  });
});
