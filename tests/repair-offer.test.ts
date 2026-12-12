import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import type { ProfileRulesServerArtifact } from '../src/profiles/profile-rules-contract';
import type { RuleEntry } from '../src/profiles/profile-schema';
import { availableSections, currentRepairOffer } from '../src/ui/results/repair-offer';
import { buildRepairOutlook } from '../src/ui/results/repair-outlook';
import { buildRepairPlan } from '../src/ui/results/repair-plan';
import { buildAllRepairableItems, splitSeparateConsentItems } from '../src/ui/repair-item-assembly';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { buildViolatingDocx } from './helpers/violating-docx';

const served: ProfileRulesServerArtifact = JSON.parse(readFileSync('data/generated/profile-rules-server.json', 'utf8'));

async function example(id: string) {
  const { profile: row, repairEntries } = served.profiles[id];
  const rules = row.rules as Record<string, unknown>;
  const workType = String((row.workTypes as string[])[0]);
  const profile = {
    ...composeAnalysisProfile({ definition: { id, rules }, unitId: String(row.unitId), workType, citationStyle: String(rules.recommendedCitation || 'fpzg') }),
    definitionId: id, selection: { workType }, statusKey: row.status, verified: row.status === 'verified',
  };
  const { bytes } = await buildViolatingDocx(profile, { structural: true });
  const result = await analyzeFixture(new File([Uint8Array.from(bytes)], id + '.docx'), { profileId: id, profile });
  const entries = repairEntries as RuleEntry[];
  const items = buildAllRepairableItems({ result, profile, entries, includeNonViolated: true });
  const check = result.checks.find((c) => c.id === 'structure.sections.profile')!;
  expect(check.earned).toBeLessThan(check.max);
  const model = buildVisualResultModel({ ...result, capabilities: { repair: true } }, { repairItems: items });
  const finding = model.findings.document.find((f) => f.title === check.issue?.title)!;
  return { check, finding, items, result };
}

describe('Ponuda obveznih dijelova prema stvarnom dokumentu', () => {
  it('FSB nema pravilo za umetanje pa nalaz traži ručnu provjeru', async () => {
    const { items, finding, check } = await example('fsb-zavrsni');
    expect(items.some((item) => item.fixerId === 'required-section-fixer')).toBe(false);
    expect(finding.capabilities.repair).toBe(false);
    expect(finding.fixability).toBe('manual');
    expect(buildRepairPlan(items, [finding], true).rucni).toEqual([{ naslov: finding.title, razlog: finding.explanation }]);
    expect(check).toMatchObject({ earned: 1, max: 7 });
    expect(buildRepairOutlook([check], 14, 0, availableSections(items))).toMatchObject({
      ceilingScore: 14, counts: { manual: 1, assisted: 0 }, manualItems: [{ title: check.title, lostPoints: 6 }],
    });
  });

  it('FPZG uz sigurno mjesto umetanja zadržava mogućnost potvrde', async () => {
    const { items, finding, check, result } = await example('fpzg-politologija-diplomski');
    expect(items.find((item) => item.fixerId === 'required-section-fixer')?.requiredSectionsForm?.candidates.some((c) => !!c.insertionAnchor)).toBe(true);
    expect(finding.capabilities.repair).toBe(true);
    expect(finding.fixability).toBe('assisted');
    expect(check).toMatchObject({ earned: 2, max: 7 });
    expect(availableSections(items)).toBe(2);
    expect(buildRepairOutlook([check], 29, 0, availableSections(items))).toMatchObject({
      ceilingScore: 57, counts: { manual: 0, assisted: 1 }, manualItems: [{ title: check.title, lostPoints: 3 }],
    });
    const section = items.find((item) => item.fixerId === 'required-section-fixer')!;
    const form = section.requiredSectionsForm!;
    const noAnchor = { ...section, requiredSectionsForm: { ...form, candidates: form.candidates.map((c) => ({ ...c, insertionAnchor: undefined })) } };
    const advisory = { ...section, recommended: true, violated: false };
    const stale = { ...section, requiredSectionsForm: { ...form, candidates: form.candidates.map((c) => ({
      ...c, insertionAnchor: { paragraphIndex: 0, position: 'after' as const, anchorFingerprint: '' },
    })) } };
    for (const item of [noAnchor, stale, advisory]) {
      const offer = currentRepairOffer(result, result, [item], []);
      expect(availableSections(offer.items)).toBe(0);
      expect(offer.preselected).toBe(0);
      const model = buildVisualResultModel({ ...result, capabilities: { repair: true } }, { repairItems: offer.items });
      expect(model.findings.document.find((f) => f.id === finding.id)?.capabilities.repair).toBe(false);
    }
  });

  it('zasebna privola za promjenu velikih slova ostaje izvan predodabira i plan pripada svom radu', () => {
    const result = { id: 'isti-profil' };
    const split = splitSeparateConsentItems(buildAllRepairableItems({
      result: { checks: [
        { id: 'structure.heading.format', status: 'warn', max: 4 },
      ] },
      profile: { headingRules: { levels: { 1: { uppercase: true, bold: true } } } },
      entries: [],
    }));
    expect(split.items.map((item) => item.fixerId)).toEqual(['heading-format-fixer']);
    expect(split.textItems.map((item) => item.fixerId)).toEqual(['heading-case-fixer']);
    expect(currentRepairOffer(result, result, split.items, split.textItems)).toEqual({
      items: [...split.items, ...split.textItems], preselected: 1,
    });
    expect(currentRepairOffer({ ...result }, result, split.items, split.textItems)).toEqual({ items: [], preselected: 0 });
    expect(currentRepairOffer(result, null, split.items, split.textItems)).toEqual({ items: [], preselected: 0 });
  });
});
