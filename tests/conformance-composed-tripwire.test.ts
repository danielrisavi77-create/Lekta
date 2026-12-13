// @vitest-environment node
/**
 * Brzi tripwire za SLOZENI (zivi) profil u redovnom `npm run check`; puna uzorkovana matrica je
 * u tests/conformance/composed.test.ts (samo `npm run conformance`).
 *
 * Dva seminarska profila s nepotvrđenim dijelovima, jedan profil s demotijom (dokazuje da analiza nad slozenim profilom
 * zavrsava i da demotirana dimenzija ne javlja lazan 'pass' uz izgubljene bodove) i jedan s
 * overlayem katedre (jedini sloj koji u pravila UNOSI nove zahtjeve, umjesto da ih gasi).
 */
import { describe, it, expect } from 'vitest';
import { departmentCases, demotionSampleCases, expectComposedConformance, deriveComposedPlan } from './helpers/conformance';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { buildDocxFile } from './helpers/docx-builder';

const withDemotion = demotionSampleCases().find((c) => c.profileId === 'fpzg-politologija-zavrsni')
  || demotionSampleCases()[0];
const withDepartment = departmentCases()[0];

describe('slozeni profil tripwire (uzorak u check)', () => {
  it.each(['fer-seminarski', 'ufri-katedra-druzstvenih-seminarski'])(
    '%s: nepotvrđeni popis dijelova ne nosi bodove ni kad je mentor propisao format',
    async (profileId) => {
      for (const override of [undefined, { font: 'Arial', sizePt: 11, spacing: 2, marginCm: 3 }]) {
        const workType = 'seminar';
        const plan = deriveComposedPlan({ id: profileId, profileId, workType, override });
        const file = buildDocxFile(plan.violatingSpec, 'seminar.docx');
        const result = await analyzeDocx(file, plan.profile, {
          profileId, workType, citationStyle: 'fpzg', language: 'hr', strictness: 'standard',
          methodology: 'auto', selectionIds: {},
        }, () => {}, { skipFinalDelay: true });
        const scored = result.checks.filter((c: any) => c.max > 0).map((c: any) => c.id);
        expect(scored).not.toContain('structure.sections.profile');
        expect(scored).toContain('structure.sections.basic');
      }
    },
  );
  it(`demotija: ${withDemotion.id}`, () => expectComposedConformance(withDemotion), 30000);
  it(`katedra: ${withDepartment.id}`, () => expectComposedConformance(withDepartment), 30000);
});
