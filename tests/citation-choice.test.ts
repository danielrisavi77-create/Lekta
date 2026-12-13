// @vitest-environment node
import { describe, expect, it } from 'vitest';
import report from '../docs/generated/citation-claim-coverage.json';
import index from '../data/profiles/verified-profiles-index.json';
import heavy from '../data/profiles/verified-profiles-heavy.json';
import { requiresCitationChoice } from '../src/citations/choice-policy';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { buildDocxFile } from './helpers/docx-builder';
import type { Check } from '../src/scoring/checks';

const entries = heavy as Record<string, { rules: Record<string, unknown> }>;
const pending = report.rows.filter(r => r.claim !== 'verified');

async function analyze(profileId: string, style: string, explicit?: boolean, fallback = false, workType = 'final') {
  const definition = fallback ? null : { id: profileId, rules: entries[profileId].rules };
  const profile = composeAnalysisProfile({ definition, workType, citationStyle: style });
  const settings = { language: 'hr', workType, citationStyle: style,
    profileDefinitionId: definition?.id ?? null,
    ...(fallback ? { citationChoiceProfileId: profileId } : {}),
    ...(explicit === undefined ? {} : { citationStyleExplicit: explicit }) };
  const file = buildDocxFile({ paragraphs: [
    { text: 'Uvod', styleId: 'Heading1' },
    { text: 'Kontrolni primjer sintetičkog rada. '.repeat(24) + '(Primjer, 2025).' },
    { text: 'Zaključak', styleId: 'Heading1' }, { text: 'Kontrolni odlomak. '.repeat(32) },
    { text: 'Literatura', styleId: 'Heading1' },
    { text: 'Ogled, A. (2022). Mrežni izvor. https://example.invalid/izvor' },
  ] });
  return analyzeDocx(file, profile, settings, () => {}, { skipFinalDelay: true });
}

function pick(checks: Check[], id: string) {
  const rows = checks.filter(c => c.id === id);
  expect(rows, id).toHaveLength(1);
  return rows[0];
}

describe('DAN-6: od pretpostavke do izričitog odabira stila', () => {
  it('javna projekcija točno razlikuje sve profile, bez izlaganja tvrdnji', () => {
    const ids = new Set(pending.map(r => r.profileId));
    expect(ids.size).toBeGreaterThan(0);
    expect(index.filter(p => requiresCitationChoice(p.id)).map(p => p.id).sort()).toEqual([...ids].sort());
    expect([null, undefined, 'nepoznato'].some(requiresCitationChoice)).toBe(false);
  });
  it.each([
    ['fmtu-zavrsni', 'chicago-author', 'citation.author-year.missing-reference'],
    ['ffri-pedagogija-seminarski', 'apa7', 'citation.author-year.missing-reference'],
    ['ffri-pedagogija-seminarski', 'harvard', 'reference.uncited'],
    ['efzg-zavrsni', 'harvard', 'reference.uncited'],
    ['pravri-zavrsni', 'pravo-fusnote', 'legal.footnotes-present'],
  ])('%s ne kažnjava pretpostavku, a reagira nakon izričitog odabira', async (id, style, rule) => {
    const workType = id.endsWith('-seminarski') ? 'seminar' : 'final';
    const a = await analyze(id, style, false, false, workType);
    const b = await analyze(id, style, true, false, workType);
    const advisory = pick(a.checks, rule);
    expect(advisory).toMatchObject({ status: 'informational', scored: false, earned: 0, max: 0 });
    expect(advisory.detail).toContain('Stil citiranja nije izričito odabran');
    if (advisory.issue) expect(advisory.issue.severity).toBe('info');
    const chosen = pick(b.checks, rule);
    expect(chosen.scored).toBe(true);
    expect(chosen.earned).toBeLessThan(chosen.max);
    expect(pick(a.checks, 'structure.sections.basic')).toEqual(pick(b.checks, 'structure.sections.basic'));
    const expected = a.checks.filter((c: Check) => c.scored && c.category === 'citations')
      .reduce((n: number, c: Check) => n + c.max, 0);
    expect(a.categories.citations?.max ?? 0).toBe(expected);
    if (style === 'pravo-fusnote') {
      expect(a.details.legalCitationEngine.checks.every((c: Check) => !c.scored)).toBe(true);
    }
  });
  it('razdvaja zadani datum stila od zasebnog zahtjeva profila i opće potpunosti', async () => {
    const a = await analyze('efzg-zavrsni', 'harvard', false);
    const b = await analyze('agr-zavrsni', 'harvard', false);
    expect(pick(a.checks, 'reference.access-date')).toMatchObject({ status: 'informational', max: 0 });
    expect(pick(b.checks, 'reference.access-date')).toMatchObject({ status: 'warn', earned: 4, max: 5 });
    expect(pick(a.checks, 'reference.completeness').max).toBe(5);
  });
  it('izostanak podataka o profilu ne daje suglasnost u općoj provjeri', async () => {
    const a = await analyze('efzg-zavrsni', 'harvard', false, true);
    expect(pick(a.checks, 'citation.recognized')).toMatchObject({ status: 'informational', max: 0 });
  });
  it('potvrđeni stil s izvorom ostaje mjerljiv i bez dodatne potvrde', async () => {
    const id = 'fpzg-politologija-diplomski';
    expect(report.rows.find(r => r.profileId === id)?.claim).toBe('verified');
    const a = await analyze(id, 'fpzg', false);
    expect(pick(a.checks, 'citation.author-year.missing-reference')).toMatchObject({ scored: true, max: 10 });
  });
  it.each([
    ['fsb-opci-akademski-rad', 'seminar'],
    ['geof-opci-akademski-rad', 'seminar'],
    ['agr-doktorski', 'doctoral'],
  ])('%s ne izvodi obvezu iz zadane vrijednosti', async (id, workType) => {
    const run = async (style: string, explicit: boolean) =>
      pick((await analyze(id, style, explicit, false, workType)).checks, 'reference.access-date');
    expect(entries[id].rules.accessDate).toBe(true);
    expect(await run('harvard', false)).toMatchObject({
      status: 'informational', max: 0, earned: 0, scored: false, issue: { severity: 'info' },
    });
    expect(await run('harvard', true)).toMatchObject({ status: 'warn', max: 5, earned: 4, scored: true });
    expect(await run('apa7', true)).toMatchObject({ max: 0, earned: 0, scored: false });
  });

  it('samostalan zahtjev studija ostaje i kad stil sam ne traži datum', async () => {
    const result = await analyze('vuka-poslovni-opci-akademski-rad', 'chicago-notes', false, false, 'seminar');
    expect(pick(result.checks, 'reference.access-date')).toMatchObject({
      status: 'warn', max: 5, earned: 4, scored: true,
    });
  });
});
