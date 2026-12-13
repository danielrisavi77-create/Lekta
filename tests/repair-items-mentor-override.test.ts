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

describe('Podržane mentorove iznimke', () => {
  it.each([
    [{ font: ['Nepoznat font'] }, 'f--font'],
    [{ size: [17] }, 'f--size'],
    [{ size: [18] }, 'f--size'],
    [{ spacing: 3.1 }, 'f--spacing'],
    [{ margins: { top: 3, right: 3, left: 3, bottom: 6 } }, 'f--margins'],
  ])('ne nudi zamjenu drugim ciljem i zadržava ostale zahvate %#', (fields, unsupported) => {
    const items = buildRepairableItems([], { ...MENTOR_PROFILE, ...fields }, FACULTY_ENTRIES as never, { includeNonViolated: true });
    expect(items.map(i => i.ruleId)).toEqual(FACULTY_ENTRIES.map(i => i.ruleId).filter(id => id !== unsupported));
  });
});
