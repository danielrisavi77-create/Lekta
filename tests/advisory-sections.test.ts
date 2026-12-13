// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { defaultSelectedItems } from '../src/repair/default-selection';
import type { Check } from '../src/scoring/checks';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { analyzeWith, buildComposedProfile } from './helpers/conformance';
import { buildDocxFile } from './helpers/docx-builder';

// Isti DOCX ima sve opće dijelove, ali nema dijelove s posebnih popisa odsjeka.
async function analyze(profileId: string, workType: string) {
  const paragraphs = ['Uvod', 'Razrada', 'Zaključak', 'Literatura'].flatMap(text => [
    { text, styleId: 'Heading1' },
    { text: 'Kontrolni dokument za provjeru strukture. '.repeat(4), font: 'Times New Roman', sizePt: 12 },
  ]);
  const profile = buildComposedProfile({ id: profileId, profileId, workType });
  const result = await analyzeWith(profile, buildDocxFile({ paragraphs }));
  const checks: Check[] = result.checks;
  const basic = checks.find(c => c.id === 'structure.sections.basic');
  return { profile, result, basic, sections: checks.filter(c => c.id === 'structure.sections.profile') };
}

describe('Savjetodavni popis dijelova rada', () => {
  beforeAll(async () => { await ensureRepairMapHeavy(); });

  it.each([
    ['ffzg-arheologija-graduate', true],
    ['ffzg-kroatistika-graduate', false],
    ['ffzg-pedagogija-graduate', false],
    ['ffzg-povijest-umjetnosti-diplomski', true],
    ['ffzg-sociologija-diplomski', true],
  ] as const)('%s ne oduzima bodove niti predodabire zahvat', async (id, hasSuggestion) => {
    const { profile, result, sections, basic } = await analyze(id, 'graduate');
    expect(basic).toMatchObject({ scored: true, earned: 6, max: 6 });
    expect(sections).toEqual([]);
    expect(profile.advisoryDimensions).toContain('required-sections');
    const items = buildAllRepairableItems({
      result, profile, entries: repairEntriesFor(id), includeNonViolated: true,
    }).filter(item => item.fixerId === 'required-section-fixer');
    expect(defaultSelectedItems(items)).toEqual([]);
    expect(items).toHaveLength(hasSuggestion ? 1 : 0);
    if (hasSuggestion) {
      expect(items[0]).toMatchObject({ recommended: true, violated: false, requiresConfirmation: true });
      expect(items[0].matchKeys).toBeUndefined();
    }
  });

  it.each([
    ['ffzg-arheologija-seminarski', 'seminar', 5, 6],
    ['ffzg-svedski-zavrsni', 'final', 5, 6],
    ['fpzg-doktorski-politologija', 'doctoral', 3, 0],
  ] as const)('%s zadržava zasebno propisane dijelove', async (id, workType, earned, basicMax) => {
    const { sections, basic } = await analyze(id, workType);
    expect(basic).toMatchObject({ earned: basicMax, max: basicMax });
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ status: 'warn', scored: true, earned, max: 7 });
  });
});
