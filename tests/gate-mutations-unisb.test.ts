// @vitest-environment node
/** Odluka 12. 12. 2026. o preporukama u čl. 3. Uputa za završni i diplomski rad. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { composeAnalysisProfile, type MentorOverrideInput } from '../src/profiles/compose-profile';
import { findVerifiedProfile } from '../src/profiles/profile-registry';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { readZip } from '../src/repair/zip-codec';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { resolveRequestParams } from '../src/repair/param-authority';
import { serverRepairRequest } from '../src/ui/server-repair-request';
import { buildRepairItemList } from '../src/ui/repair-panel';
import { buildDocxFile } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';
import { visibleParagraphs } from './helpers/visible-text-contract';

const win = new Window();
beforeAll(async () => {
  await ensureRepairMapHeavy();
  vi.stubGlobal('document', win.document);
});
afterAll(() => {
  vi.unstubAllGlobals();
  win.close();
});

const profiles = ['sfsb', 'teho', 'btho', 'odhz'].flatMap((unit) =>
  ['zavrsni', 'diplomski'].map((level) => `unisb-${unit}-${level}`));
const mentor = { font: 'Calibri', sizePt: 11, spacing: 2, marginCm: 3 };

function compose(id: string, override?: MentorOverrideInput, build = composeAnalysisProfile) {
  const definition = findVerifiedProfile(id);
  if (!definition) throw new Error(`Nema profila ${id}`);
  const workType = definition.workTypes[0];
  return {
    ...build({ definition, unitId: definition.unitId, workType, citationStyle: 'custom', override }),
    definitionId: id,
    selection: { workType, mentorOverride: !!override },
  };
}

function fixture() {
  return buildDocxFile({
    paragraphs: Array.from({ length: 16 }, (_, i) => ({
      text: `Ovo je sintetički odlomak broj ${i + 1} za provjeru pisma, veličine i proreda u dokumentu.`,
      font: 'Arial', sizePt: 10, spacing15: true, jc: 'both',
    })),
    marginsCm: { top: 1, left: 1, bottom: 1, right: 1 },
    stylesXml: '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>' +
      '<w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/>' +
      '<w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:style></w:styles>',
  }, 'unisb.docx');
}

async function paragraphs(bytes: Uint8Array) {
  const document = (await readZip(bytes)).find((p) => p.name === 'word/document.xml');
  if (!document) throw new Error('Nedostaje dokument');
  return visibleParagraphs(new TextDecoder().decode(document.data));
}

const dimensions = ['format.font.dominant', 'format.spacing.body'];
const required = ['format.size.body', 'page.margins'];
const ruleIds = (id: string, keys: string[]) => keys.map((k) => `${id}--${k}`);
const recommendations = (id: string) => ruleIds(id, ['font', 'line-spacing']);

describe('UNISB, završni i diplomski rad', () => {
  it.each(profiles)('%s čuva autorov font i prored kad popravlja veličinu i margine', async (id) => {
    const profile = compose(id);
    expect(findVerifiedProfile(id)?.advisoryScope?.join(' ')).toMatch(/Times New Roman.*jednostruki prored.*preporuke/);
    const input = fixture();
    const before = await analyzeFixture(input, { profileId: id, profile });
    const check = (key: string) => before.checks.find((c) => c.id === key);
    for (const key of dimensions) expect(check(key)).toMatchObject({ status: 'informational', max: 0, earned: 0 });
    for (const key of required) expect(check(key)).toMatchObject({ status: 'fail', max: 6 });
    expect(before.stats).toMatchObject({ dominantFont: 'Arial', dominantSpacing: '1.5', dominantSize: '10' });
    const items = buildAllRepairableItems({ result: before, profile, entries: repairEntriesFor(id), includeNonViolated: true });
    const recommended = items.filter((item) => item.recommended && item.ruleId.startsWith(`${id}--`));
    expect(recommended.map((item) => item.ruleId)).toEqual(recommendations(id));
    expect(recommended.map((item) => item.params)).toEqual([{ fontName: 'Times New Roman' }, { multiplier: 1 }]);
    const list = buildRepairItemList(items, { order: 'recommended-first', extra: () => '', recommended: () => 'Preporuke' });
    for (const item of recommended) {
      expect(item).toMatchObject({ violated: false, authority: 'faculty-recommendation' });
      expect(list.querySelector<HTMLInputElement>(`[data-rule-id="${item.ruleId}"] input`)?.checked).toBe(false);
    }
    const requests = buildDefaultRepairRequests(items);
    expect(requests.map((r) => r.ruleId)).toEqual(ruleIds(id, ['font-size', 'margins']));
    const bytes = new Uint8Array(await input.arrayBuffer());
    const fixed = await applyFixers(bytes, requests);
    expect(fixed.integrityFailure ?? null).toBeNull();
    expect(fixed.skipped).toEqual([]);
    expect(await paragraphs(fixed.docxBytes)).toEqual(await paragraphs(bytes));
    const after = await analyzeFixture(new File([fixed.docxBytes], input.name, { type: input.type }), { profileId: id, profile });
    expect(after.stats).toMatchObject({ dominantFont: 'Arial', dominantSpacing: '1.5', dominantSize: '12' });
    for (const key of required) expect(after.checks.find((c) => c.id === key)).toMatchObject({ status: 'pass', earned: 6, max: 6 });
    expect(buildDefaultRepairRequests(buildAllRepairableItems({ result: after, profile, entries: repairEntriesFor(id) }))).toEqual([]);
    const second = await applyFixers(fixed.docxBytes, requests);
    expect(second.integrityFailure ?? null).toBeNull();
    expect(second.changelog).toEqual([]);
    expect(second.docxBytes).toBe(fixed.docxBytes);
  });

  it('primjena samo ručno odabrane preporuke ne mijenja drugu', async () => {
    const id = profiles[0];
    const profile = compose(id);
    const input = fixture();
    const result = await analyzeFixture(input, { profileId: id, profile });
    const options = buildAllRepairableItems({ result, profile, entries: repairEntriesFor(id) });
    const selected = options.find((item) => item.ruleId === id + '--line-spacing');
    if (!selected?.recommended) throw new Error('Nedostaje izbor proreda');
    const req = serverRepairRequest(selected, true);
    const solution = resolveRequestParams(id, req.ruleId, req.fixerId, req.params, req.mentorOverride);
    expect(solution.source).toBe('profile');
    const bytes = new Uint8Array(await input.arrayBuffer());
    const fixed = await applyFixers(bytes, [{ ruleId: req.ruleId, fixerId: selected.fixerId, params: solution.params }]);
    expect(fixed.integrityFailure ?? null).toBeNull();
    expect(fixed.changelog.map((item) => item.ruleId)).toEqual([selected.ruleId]);
    expect(await paragraphs(fixed.docxBytes)).toEqual(await paragraphs(bytes));
    const after = await analyzeFixture(new File([fixed.docxBytes], input.name, { type: input.type }), { profileId: id, profile });
    expect(after.stats).toMatchObject({ dominantFont: 'Arial', dominantSpacing: '1', dominantSize: '10' });
  });

  it.each(profiles)('%s poštuje izričite upute mentora', async (id) => {
    const profile = compose(id, mentor);
    const result = await analyzeFixture(fixture(), { profileId: id, profile });
    for (const key of dimensions) expect(result.checks.find((c) => c.id === key)?.status).toBe('fail');
    const items = buildAllRepairableItems({ result, profile, entries: repairEntriesFor(id), includeNonViolated: true });
    const options = items.filter((item) => recommendations(id).includes(item.ruleId));
    expect(options.map((item) => item.params)).toEqual([{ fontName: 'Calibri' }, { multiplier: 2 }]);
    for (const item of options) {
      const req = serverRepairRequest(item, false);
      expect(resolveRequestParams(id, req.ruleId, req.fixerId, req.params, req.mentorOverride))
        .toEqual({ source: 'mentor-override', params: item.params });
    }
  });
});

// Mutanti mijenjaju izvor u privremenoj kopiji. Ulazni DOCX i autorske tvrdnje ostaju isti.
async function problems(build = composeAnalysisProfile, select = buildDefaultRepairRequests) {
  const id = profiles[0];
  const profile = compose(id, undefined, build);
  const result = await analyzeFixture(fixture(), { profileId: id, profile });
  const selected = select(buildAllRepairableItems({ result, profile, entries: repairEntriesFor(id) }));
  return [
    ...dimensions.filter((key) => result.checks.find((c) => c.id === key)?.max !== 0),
    ...recommendations(id).filter((key) => selected.some((item) => item.ruleId === key)),
  ];
}

describe('UNISB, negativne kontrole', () => {
  it('preporuke nemaju bodove ni predodabir', async () => {
    expect(await problems()).toEqual([]);
  });
  it('otkriva izostavljeno isključivanje bodovanja', async () => {
    const result = await withMutants([{
      relative: 'src/profiles/compose-profile.ts',
      mutate: (s) => once(s, 'applyBakedAdvisory(base, definition.id,', "applyBakedAdvisory(base, '',"),
    }], (m) => problems(m.composeAnalysisProfile));
    expect(result).toEqual(dimensions);
  });
  it('otkriva automatsku primjenu preporuka', async () => {
    const result = await withMutants([{
      relative: 'src/repair/default-selection.ts',
      mutate: (s) => once(s, 'item.violated !== false);', 'item.violated !== false || item.recommended);'),
    }], (m) => problems(composeAnalysisProfile, m.buildDefaultRepairRequests));
    expect(result).toEqual(recommendations(profiles[0]));
  });
});
