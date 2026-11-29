// @vitest-environment node
/**
 * Popravak fusnota u stilu koji nije `FootnoteText` (tests/helpers/footnote-foreign-style.ts).
 * Mutacije su u tests/gate-mutations-repair-fusnote.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { footnoteTypographyRepairableItem } from '../src/ui/repair-items';
import { foreignFootnoteProblems } from './helpers/footnote-foreign-style';

describe('popravak fusnota u stranom stilu', () => {
  it('apuri fusnote u BodyText prolaze nakon popravka, tekst isti, drugi prolaz no-op; raspon se postuje', async () => {
    expect(await foreignFootnoteProblems({ applyFixers, buildAllRepairableItems, buildDefaultRepairRequests, footnoteTypographyRepairableItem })).toEqual([]);
  }, 180_000);
});
