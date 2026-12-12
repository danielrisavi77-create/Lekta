// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { DRAFT_PROFILE_IDS, draftRuleEntriesFor } from '../src/profiles/drafts-runtime';
import { evaluateScopePages } from '../src/scoring/evaluate/structure';
import type { StructureEvalMeasurements } from '../src/scoring/evaluate/measurements';
import { buildDocxFile } from './helpers/docx-builder';
import { deriveComposedPlan } from './helpers/conformance';

const measures = (storedPages: number | null) => ({ counts: { storedPages } } as StructureEvalMeasurements);

describe('Jedinica opsega iz potvrđene upute', () => {
  it('sve objavljene tvrdnje page-count s karticama razlikuje od fizičkih stranica', () => {
    let cards = 0;
    let pages = 0;
    for (const id of DRAFT_PROFILE_IDS) {
      for (const e of draftRuleEntriesFor(id)) {
        if (e.checkId !== 'page-count' || e.status !== 'verified' || !e.scored) continue;
        const v = e.value as { min?: number; max?: number; target?: number };
        const p = { definitionId: id, pageMin: v.min, pageMax: v.max, pageTarget: v.target };
        const card = /\bkartic(?:a|e|i|u|om|ama)\b/i.test(e.quote ?? '');
        if (card) cards++;
        else pages++;
        for (const n of [null, 999]) {
          const [check] = evaluateScopePages(measures(n), p);
          expect(check?.id, e.ruleId).toBe(card ? 'scope.cards' : 'scope.pages');
          expect(check, e.ruleId).toMatchObject({ status: 'informational', max: 0, earned: 0, scored: false });
          if (card) {
            expect(check.detail).not.toMatch(/999|\?/);
            expect(check.issue).toBeNull();
          }
        }
      }
    }
    expect(cards).toBeGreaterThanOrEqual(8);
    expect(pages).toBeGreaterThan(90);
  });

  it.each([
    ['adu-kazalisna-rezija-diplomski', 'graduate', 'najmanje 25 kartica'],
    ['adu-produkcija-diplomski', 'graduate', '40–50 kartica'],
    ['alu-doktorski', 'doctoral', 'model'],
  ])('stvarni DOCX za %s ne uspoređuje kartice s brojem stranica', async (profileId, workType, text) => {
    const plan = deriveComposedPlan({ id: profileId, profileId, workType });
    const result = await analyzeDocx(buildDocxFile(plan.compliantSpec, 'opseg.docx'), plan.profile, {
      profileId, workType, citationStyle: plan.profile.recommendedCitation || 'fpzg',
      language: 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {},
    }, () => {}, { skipFinalDelay: true });
    const checks = result.checks.filter((c: any) => ['scope.pages', 'scope.cards'].includes(c.id));
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ id: 'scope.cards', max: 0, earned: 0, issue: null });
    expect(checks[0].detail.toLowerCase()).toContain(text);
  });

  it('zadržava provjeru stvarnog raspona stranica i bez profila nema zahtjeva', () => {
    const [page] = evaluateScopePages(measures(99), { pageMin: 20, pageMax: 30 });
    expect(page.id).toBe('scope.pages');
    expect(page.issue?.severity).toBe('info');
    expect(evaluateScopePages(measures(99), { definitionId: 'adu-produkcija-diplomski' })).toEqual([]);
  });
});
