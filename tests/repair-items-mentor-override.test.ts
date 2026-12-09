/** Mentorova iznimka ima prednost pred vrijednoscu fakulteta u graditelju stavki popravka. */
import { describe, expect, it } from 'vitest';
import { buildRepairableItems } from '../src/ui/repair-items';
import { FACULTY_ENTRIES, MENTOR_PROFILE, mentorOverrideProblems } from './helpers/typography-contract';

describe('buildRepairableItems: mentorova iznimka', () => {
  it('cilja mentorove vrijednosti za font, velicinu, prored i margine', () => {
    expect(mentorOverrideProblems(buildRepairableItems as never)).toEqual([]);
  });

  it('negativna kontrola: bez mentorove iznimke vrijedi vrijednost fakulteta', () => {
    const items = buildRepairableItems([], { ...MENTOR_PROFILE, selection: { mentorOverride: false } }, FACULTY_ENTRIES as never, { includeNonViolated: true });
    expect(items.find((item) => item.ruleId === 'f--font')?.params).toMatchObject({ fontName: 'Times New Roman' });
    expect(items.find((item) => item.ruleId === 'f--spacing')?.params).toEqual({ multiplier: 1.5 });
  });
});
