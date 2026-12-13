// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { DRAFT_PROFILE_IDS, draftRuleEntriesFor } from '../src/profiles/drafts-runtime';
import type { Check } from '../src/scoring/checks';
import { evaluateScopePages } from '../src/scoring/evaluate/structure';
import type { StructureEvalMeasurements } from '../src/scoring/evaluate/measurements';
import { buildDocxFile } from './helpers/docx-builder';
import { allConformanceCases, buildComposedProfile, deriveComposedPlan } from './helpers/conformance';

const measures = (storedPages: number | null) => ({ counts: { storedPages } } as StructureEvalMeasurements);

async function scopeFor(profileId: string, workType: string, pages: number | null) {
  const plan = deriveComposedPlan({ id: profileId, profileId, workType });
  const app = pages == null ? [] : [{
    name: 'docProps/app.xml',
    data: new TextEncoder().encode(
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
      `<Pages>${pages}</Pages></Properties>`,
    ),
  }];
  const result = await analyzeDocx(buildDocxFile(plan.compliantSpec, 'opseg.docx', app), plan.profile, {
    profileId, workType, citationStyle: plan.profile.recommendedCitation || 'fpzg',
    language: 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  expect(result.stats.storedPages).toBe(pages);
  const checks = (result.checks as Check[]).filter(c => c.id === 'scope.pages' || c.id === 'scope.cards');
  expect(checks).toHaveLength(1);
  expect(checks[0]).toMatchObject({ status: 'informational', max: 0, earned: 0, scored: false });
  return { check: checks[0], score: result.score };
}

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

  // Granicu para određuje potvrđena tvrdnja, ne vrijednost koju mjeri analizator.
  const oneSided = allConformanceCases().flatMap(({ profileId: id, workType: work }) => {
    const rule = draftRuleEntriesFor(id).find(e => e.checkId === 'page-count');
    if (!rule?.scored || rule.status !== 'verified' || /\bkartic/i.test(rule.quote ?? '')) return [];
    const { min, max } = rule.value as { min?: number; max?: number };
    if (min && !max) return [{ id, work, range: `najmanje ${min}`, limit: min, outside: min - 1 }];
    if (max && !min) return [{ id, work, range: `najviše ${max}`, limit: max, outside: max + 1 }];
    return [];
  });

  it('obuhvaća jednostrane granice i prepoznaje sve nacrte iz aktivnih profila', () => {
    expect(oneSided.filter(c => c.outside < c.limit).length).toBeGreaterThanOrEqual(47);
    // Uz jedini aktivni maksimum čuvamo i negativnu kontrolu povučenog ograničenja.
    expect(oneSided.filter(c => c.outside > c.limit).map(c => [c.id, c.limit]))
      .toContainEqual(['foozos-vuoou-specijalisticki', 150]);
    const simet = allConformanceCases().find(c => c.profileId === 'simet-zavrsni')!;
    expect(draftRuleEntriesFor(simet.profileId).find(e => e.checkId === 'page-count'))
      .toMatchObject({ status: 'needs-recheck', scored: false });
    expect(oneSided.some(c => c.id === simet.profileId)).toBe(false);
    const profile = buildComposedProfile(simet);
    expect(profile.pageMax).toBeUndefined();
    expect(evaluateScopePages(measures(31), profile)).toEqual(evaluateScopePages(measures(30), profile));
    for (const c of allConformanceCases()) {
      const rule = draftRuleEntriesFor(c.profileId).find(e => e.checkId === 'page-count');
      if (!rule) continue;
      const [check] = evaluateScopePages(measures(999), buildComposedProfile(c));
      if (check) expect(check.detail.includes('nije potvrđen'), c.id).toBe(rule.status === 'draft');
    }
  });

  it.each([
    ['adu-kazalisna-rezija-diplomski', 'graduate', 'najmanje 25 kartica'],
    ['adu-produkcija-diplomski', 'graduate', '40–50 kartica'],
    ['alu-doktorski', 'doctoral', 'model'],
    ['alu-grafika-diplomski', 'graduate', '15\u201325 kartica'],
    ['alu-novi-mediji-diplomski', 'graduate', '10\u201317 kartica'],
  ])('stvarni DOCX za %s ne uspoređuje kartice s brojem stranica', async (profileId, workType, text) => {
    const first = await scopeFor(profileId, workType, 1);
    expect(first.check).toMatchObject({ id: 'scope.cards', issue: null });
    expect(first.check.detail.toLowerCase()).toContain(text);
    expect(await scopeFor(profileId, workType, 999)).toEqual(first);
  });

  it.each([
    ...oneSided,
    { id: 'uaos-odnosi-s-javnoscu-specijalisticki', work: 'specialist', range: '30 do 60', limit: 30, outside: 29 },
    { id: 'uaos-odnosi-s-javnoscu-specijalisticki', work: 'specialist', range: '30 do 60', limit: 60, outside: 61 },
  ])('$id na granici $limit i neposredno izvan nje reagira samo napomenom', async ({ id, work, range, limit, outside }) => {
    const at = await scopeFor(id, work, limit);
    const beyond = await scopeFor(id, work, outside);
    expect(at.check).toMatchObject({ id: 'scope.pages', issue: null });
    expect(beyond.check).toMatchObject({ id: 'scope.pages', issue: { severity: 'info' } });
    expect(beyond.score).toBe(at.score);
    for (const { check } of [at, beyond]) {
      expect(check.detail).toContain(range);
      expect(check.detail).not.toContain('?');
    }
  });

  it('bez spremljenog broja i za okvirni cilj nema tvrdnje o odstupanju', async () => {
    const { check } = await scopeFor('unidu-elektro-diplomski', 'graduate', null);
    expect(check.detail).toContain('najmanje 50');
    expect(check.issue).toBeNull();
    const target = await scopeFor('libertas-seminarski', 'seminar', 100);
    expect(target.check.detail).toContain('oko 15');
    expect(target.check.issue).toBeNull();
  });

  it('neispravna svojstva dokumenta ne dokazuju odstupanje', () => {
    const profile = { pageMin: 30, pageMax: 60 };
    const missing = evaluateScopePages(measures(null), profile);
    expect(missing[0]).toMatchObject({ id: 'scope.pages', issue: null, scored: false });
    for (const n of [0, -2, 1.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(evaluateScopePages(measures(n), profile)).toEqual(missing);
    }
  });

  it('nacrt ne pretvara u nalaz o odstupanju od propisanog opsega', async () => {
    for (const id of ['fer-seminarski', 'pfri-seminarski', 'pravos-radno-pravo-seminarski']) {
      const { check } = await scopeFor(id, 'seminar', 999);
      expect(check.issue).toBeNull();
      expect(check.detail).toContain('nije potvrđen');
    }
  });

  it('zadržava provjeru stvarnog raspona stranica i bez profila nema zahtjeva', () => {
    const [page] = evaluateScopePages(measures(99), { pageMin: 20, pageMax: 30 });
    expect(page.id).toBe('scope.pages');
    expect(page.issue?.severity).toBe('info');
    expect(evaluateScopePages(measures(99), { definitionId: 'adu-produkcija-diplomski' })).toEqual([]);
  });
});
