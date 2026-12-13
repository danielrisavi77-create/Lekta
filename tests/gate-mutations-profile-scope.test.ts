// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { computeDemotedAdvisory } from '../src/profiles/advisory-demotion';
import { VERIFIED_PROFILES_WITH_DRAFTS } from '../src/profiles/drafts-runtime';
import { SOURCE_REGISTRY } from '../src/verification/verification-registry';
import { mentorRepairSupported, MENTOR_REPAIR_FONTS } from '../src/ui/mentor-repair-support';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { buildRepairableItems } from '../src/ui/repair-items';
import { serverRepairRequest } from '../src/ui/server-repair-request';
import { once, withMutants } from './helpers/source-mutant';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { buildViolatingDocx } from './helpers/violating-docx';
import { PARAM_AUTHORITY, resolveRequestParams, staleFormattingRequest } from '../src/repair/param-authority';

const root = fileURLToPath(new URL('../src/', import.meta.url));

async function variant<T>(file: string, from: string, to: string, check: (mod: T) => string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-mentor-'));
  try {
    const original = join(root, file);
    const source = readFileSync(original, 'utf8').replace(/\r\n/g, '\n')
      .replace(/from '(\.[^']+)'/g, (_, ref: string) =>
        'from ' + JSON.stringify(resolve(dirname(original), ref.endsWith('.json') ? ref : ref + '.ts').replaceAll('\\', '/')));
    expect(source.split(from)).toHaveLength(2);
    const copy = join(dir, 'variant.ts');
    writeFileSync(copy, source.replace(from, to));
    return check(await import(pathToFileURL(copy).href) as T);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function sectionProblems({ computeDemotedAdvisory: compute }: { computeDemotedAdvisory: typeof computeDemotedAdvisory }) {
  const bad: string[] = [];
  for (const [id, expected] of [['ffzg-arheologija-graduate', true], ['ffzg-arheologija-seminarski', false],
    ['fsb-diplomski', false], ['fpzg-doktorski-politologija', false]] as const) {
    const profile = VERIFIED_PROFILES_WITH_DRAFTS.find(p => p.id === id);
    if (!profile || !Array.isArray(profile.rules.requiredSections) || !profile.rules.requiredSections.length) {
      throw new Error('Nedostaje popis dijelova za ' + id);
    }
    if (compute(profile, profile.ruleEntries, SOURCE_REGISTRY).includes('required-sections') !== expected) bad.push(id);
  }
  return bad;
}

it('otkriva bodovanje ručne preporuke i čuva potvrđeno pravilo uz preporuku', async () => {
  const path = 'profiles/advisory-demotion.ts';
  const advisory = "e.status === 'advisory'";
  expect(sectionProblems({ computeDemotedAdvisory })).toEqual([]);
  expect(await variant(path, advisory, advisory, sectionProblems)).toEqual([]);
  expect(await variant(path, advisory, 'false', sectionProblems)).toEqual(['ffzg-arheologija-graduate']);
  expect(await variant(path, '!scoredIds.has(checkId)', 'true', sectionProblems))
    .toEqual(['ffzg-arheologija-seminarski', 'fsb-diplomski']);
});

function problems({ composeAnalysisProfile: compose }: { composeAnalysisProfile: typeof composeAnalysisProfile }) {
  const bad: string[] = [];
  const override = { font: 'Arial', sizePt: 11, spacing: 2, marginCm: 3 };
  const doc = compose({ definition: { id: 'fpzg-doktorski-politologija', rules: { requireToc: true, justify: true } },
    workType: 'doctoral', citationStyle: 'fpzg', override });
  if (doc.requireToc !== false) bad.push('toc');
  if (doc.checkJustify !== false) bad.push('justify');
  const graduate = compose({ definition: { id: 'forenzika-diplomski', rules: { marginsMinimum: true } },
    workType: 'graduate', citationStyle: 'fpzg', override });
  if (graduate.marginsMinimum) bad.push('minimum');
  return bad;
}

function mismatches({ mentorRepairSupported: supports }: { mentorRepairSupported: typeof mentorRepairSupported }) {
  const bad: string[] = [];
  const profile = 'fpzg-politologija-diplomski';
  const entries = Object.entries(PARAM_AUTHORITY[profile]);
  const dimensions: [string, string, (number | string)[]][] = [
    ['font', 'fontName', [...MENTOR_REPAIR_FONTS, 'Nedostupan']],
    ['font-size', 'fontSizePt', [7.5, 8, 12, 16, 17, 18]],
    ['line-spacing', 'multiplier', [0.5, 1, 2, 3, 3.1]],
  ];
  for (const [axis, key, values] of dimensions) {
    const entry = entries.find(([, e]) => key in e.p);
    if (!entry) throw new Error('Nedostaje cilj za ' + key);
    const [ruleId, e] = entry;
    for (const value of values) {
      const params = { [key]: value };
      const accepted = resolveRequestParams(profile, ruleId, e.f, params, true).source === 'mentor-override';
      if (accepted !== supports(axis, params)) bad.push(axis + ' ' + value);
    }
  }
  return bad;
}

describe('Granice utjecaja mentorovih postavki', () => {
  const mentorMargins = 'base.margins = { top: m, right: m, bottom: m, left: m };';
  const resetMinimum = mentorMargins + '\n    delete base.marginsMinimum;';
  it('izvor i nemutirana kopija odgovaraju ugovoru', async () => {
    expect(problems({ composeAnalysisProfile })).toEqual([]);
    expect(mismatches({ mentorRepairSupported })).toEqual([]);
    expect(await variant('profiles/compose-profile.ts', resetMinimum, resetMinimum, problems)).toEqual([]);
    const fonts = Object.values(PARAM_AUTHORITY).flatMap(r => Object.values(r))
      .filter(e => e.f === 'font-fixer')
      .flatMap(e => [e.p.fontName, ...((e.p.fontNameAllowed as string[] | undefined) ?? [])])
      .filter(Boolean);
    expect(new Set(fonts)).toEqual(new Set(MENTOR_REPAIR_FONTS));
    const form = readFileSync(join(root, '../rad/index.html'), 'utf8');
    const list = form.split('<datalist id="mentorFonts">')[1].split('</datalist>')[0];
    expect([...list.matchAll(/<option value="([^"]+)"/g)].map(m => m[1])).toEqual(MENTOR_REPAIR_FONTS);
  });
  it('EFZG zadržava važeći cilj veličine, a mentor ne oživljava staru preporuku bez cilja', async () => {
    await ensureRepairMapHeavy();
    const id = 'efzg-seminarski';
    const entries = repairEntriesFor(id).filter(e => e.checkId === 'font-size');
    expect(entries.map(e => e.ruleId)).toEqual(['efzg-seminarski--font-size-pravilnik-2011']);
    // Simulacija ranije spremljene projekcije iz 2003., bez cilja na poslužitelju.
    entries.push({ ruleId: id + '--font-size', status: 'advisory', recommended: true,
      checkId: 'font-size', fixerId: 'font-fixer', value: 12 });
    const profile = { size: [11], selection: { mentorOverride: true } };
    function rejected(build: typeof buildRepairableItems) {
      const offer = build([], profile, entries, { includeNonViolated: true });
      const invalid = [];
      const accepted = [];
      for (const item of offer) {
        const req = serverRepairRequest(item, false);
        const resolved = resolveRequestParams(id, req.ruleId, req.fixerId, req.params, req.mentorOverride);
        if (staleFormattingRequest(id, req.ruleId, req.fixerId, resolved.source)) invalid.push(req.ruleId);
        else accepted.push([req.ruleId, resolved.source, resolved.params.fontSizePt]);
      }
      expect(accepted).toEqual([['efzg-seminarski--font-size-pravilnik-2011', 'mentor-override', 11]]);
      return invalid;
    }
    const original = 'if (!recommendation) continue;';
    const copy = (replacement: string) => withMutants([{
      relative: 'src/ui/repair-items.ts', mutate: s => once(s, original, replacement),
    }], m => rejected(m.buildRepairableItems));
    expect(rejected(buildRepairableItems)).toEqual([]);
    expect(await copy(original)).toEqual([]);
    expect(await copy('if (!recommendation && !mentor) continue;')).toEqual(['efzg-seminarski--font-size']);
  });

  it('izostanak ograničenja prepoznaje po točno pogođenim provjerama', async () => {
    expect(await variant('profiles/compose-profile.ts', 'if (definition) applyBakedAdvisory',
      'if (!override && definition) applyBakedAdvisory', problems)).toEqual(['toc', 'justify']);
    expect(await variant('profiles/compose-profile.ts', resetMinimum, mentorMargins, problems)).toEqual(['minimum']);
    expect(await variant('ui/mentor-repair-support.ts', 'fontSizePt, 8, 16', 'fontSizePt, 8, 18', mismatches))
      .toEqual(['font-size 17', 'font-size 18']);
  });
});

describe('Proba rubova s različitim uputama za naslovnicu i tekst', () => {
  it('samo odvojena sekcija dopušta ispravak rubova tijela', async () => {
    await ensureRepairMapHeavy();
    const id = 'ffrz-diplomski';
    const profile = resolveProfile(id);
    const entries = repairEntriesFor(id);
    const measure = async (build: typeof buildViolatingDocx) => {
      const { bytes, violated } = await build(profile, { structural: true });
      expect(violated).toContain('margins');
      const input = new File([bytes], 'rubovi.docx');
      const result = await analyzeFixture(input, { profileId: id, profile });
      const check = result.checks.find((c: { id: string }) => c.id === 'page.margins');
      expect(check.earned).toBeLessThan(check.max);
      const items = buildAllRepairableItems({ profile, entries, result });
      return items.some(i => i.fixerId === 'margins-fixer');
    };
    const original = 'if (coverMargins && marginsTarget)';
    const copy = (replacement: string) => withMutants([{
      relative: 'tests/helpers/violating-docx.ts', mutate: s => once(s, original, replacement),
    }], m => measure(m.buildViolatingDocx));
    expect(await measure(buildViolatingDocx)).toBe(true);
    expect(await copy(original)).toBe(true);
    expect(await copy('if (false)')).toBe(false);
  });
});
