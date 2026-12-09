// @vitest-environment node
/**
 * MENTOROVA IZNIMKA OD KLIJENTA DO SERVERA.
 *
 * Graditelj stavki (src/ui/repair-items.ts) uz mentorov propis stavlja mentorovu vrijednost u
 * `params`; zahtjev (src/ui/server-repair-request.ts) nosi oznaku `mentorOverride: true`; server
 * (src/repair/param-authority.ts, `resolveRequestParams`, isti poziv kao repair-docx) je tada
 * primjenjuje umjesto fakultetske. Ovdje se vrti cijeli taj lanac nad stvarnim pecenim profilom.
 */
import { describe, expect, it } from 'vitest';
import { buildRepairableItems } from '../src/ui/repair-items';
import { serverRepairRequest } from '../src/ui/server-repair-request';
import { PARAM_AUTHORITY, resolveRequestParams } from '../src/repair/param-authority';

const PROFIL = 'pravo-integrirani-diplomski';
const zapis = (check: string) => PARAM_AUTHORITY[PROFIL][`${PROFIL}--${check}`];
const ENTRIES = ['font', 'font-size', 'line-spacing', 'margins'].map((check) => ({
  ruleId: `${PROFIL}--${check}`, checkId: check, fixerId: zapis(check).f, status: 'verified', autoFixable: true,
  value: check === 'font' ? [zapis(check).p.fontName] : check === 'font-size' ? [zapis(check).p.fontSizePt] : check === 'line-spacing' ? zapis(check).p.multiplier : zapis(check).p,
}));
const MENTOR = { font: ['Arial'], size: [11], spacing: 2, margins: { top: 3, right: 3, bottom: 3, left: 3 }, marginsMinimum: true };

function serverOutcome(mentorOverride: boolean) {
  const items = buildRepairableItems([], { ...MENTOR, selection: { mentorOverride } }, ENTRIES as never, { includeNonViolated: true });
  return Object.fromEntries(items.map((item) => {
    const request = serverRepairRequest(item, false);
    return [item.ruleId.replace(`${PROFIL}--`, ''), resolveRequestParams(PROFIL, request.ruleId, request.fixerId, request.params, request.mentorOverride)];
  }));
}

describe('serverski popravak postuje mentorovu iznimku', () => {
  it('uz mentorov propis server primjenjuje mentorove vrijednosti i oznacuje ih', () => {
    expect(serverOutcome(true)).toEqual({
      font: { source: 'mentor-override', params: { fontName: 'Arial' } },
      'font-size': { source: 'mentor-override', params: { fontSizePt: 11 } },
      'line-spacing': { source: 'mentor-override', params: { multiplier: 2 } },
      margins: { source: 'mentor-override', params: { top: 3, right: 3, bottom: 3, left: 3 } },
    });
  });

  it('negativna kontrola: bez mentorova propisa zahtjev nema oznaku i vrijedi fakultet', () => {
    const items = buildRepairableItems([], { ...MENTOR, selection: { mentorOverride: false } }, ENTRIES as never, { includeNonViolated: true });
    expect(items.map((item) => serverRepairRequest(item, false)).filter((request) => 'mentorOverride' in request)).toEqual([]);
    const out = serverOutcome(false);
    for (const check of ['font', 'font-size', 'line-spacing', 'margins']) {
      expect(out[check]).toEqual({ source: 'profile', params: zapis(check).p });
    }
  });

  it('deep se i uz mentorovu iznimku cuva samo za fixere koji ga citaju', () => {
    const items = buildRepairableItems([], { ...MENTOR, selection: { mentorOverride: true } }, ENTRIES as never, { includeNonViolated: true });
    const byRule = Object.fromEntries(items.map((item) => [item.ruleId.replace(`${PROFIL}--`, ''), serverRepairRequest(item, true)]));
    expect(resolveRequestParams(PROFIL, byRule.font.ruleId, byRule.font.fixerId, byRule.font.params, byRule.font.mentorOverride).params).toEqual({ fontName: 'Arial', deep: true });
    expect(resolveRequestParams(PROFIL, byRule.margins.ruleId, byRule.margins.fixerId, byRule.margins.params, byRule.margins.mentorOverride).params).toEqual({ top: 3, right: 3, bottom: 3, left: 3 });
  });
});
