// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import type { Check } from '../src/scoring/checks';
import { allConformanceCases, buildComposedProfile, type ConformanceCase } from './helpers/conformance';
import { buildDocxFile, type DocSpec } from './helpers/docx-builder';
import { baselineSpec, line } from './corpus/builder/baseline';
import { LEGAL_FOOTNOTES, LEGAL_PROFILE_ID, legalBaselineSpec } from './corpus/builder/legal-baseline';
import { ATOMIC_CASES } from './corpus/catalog/atomic';

const cases = allConformanceCases().filter(c =>
  ['final', 'graduate', 'seminar', 'doctoral', 'specialist'].includes(c.workType)
  && buildComposedProfile(c).citationMode === 'legal-notes',
);
const law = cases.find(c => c.profileId === LEGAL_PROFILE_ID)!;
const unknown = ATOMIC_CASES.find(c => c.id === 'atomic.reference.completeness')!;
const checkId = 'reference.completeness';

async function run(c: ConformanceCase, spec: DocSpec) {
  const profile = buildComposedProfile(c);
  const settings = {
    profileId: c.profileId, workType: c.workType, citationStyle: profile.recommendedCitation,
    // Ovdje provjeravamo bodovanje već odabranog stila. Sama zadana
    // postavka na dijelu profila služi samo kao savjet (DAN-1615).
    citationStyleExplicit: true,
    language: profile.documentLanguage || 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {},
  };
  const doc = await analyzeDocx(buildDocxFile(spec), profile, settings, () => {}, { skipFinalDelay: true });
  const checks: Check[] = doc.checks;
  const found = checks.filter(check => check.id === checkId);
  expect(found).toHaveLength(1);
  return { check: found[0], checks, refs: doc.details.references as { raw: string; p: number }[] };
}

describe('DAN-1614: potpunost pravne literature na sastavljenim profilima', () => {
  it('pokriva svih deset zatečenih profila i svih pet vrsta rada', () => {
    expect(new Set(cases.map(c => c.profileId)).size).toBeGreaterThanOrEqual(10);
    expect(new Set(cases.map(c => c.workType)).size).toBe(5);
  });

  it.each(cases)('$id: nakon potvrde stila nerazvrstan zapis ne donosi pet bodova niti novu kaznu', async c => {
    const clean = await run(c, baselineSpec());
    expect(clean.check).toMatchObject({ status: 'pass', earned: 5, max: 5 });
    const result = await run(c, unknown.build());
    expect(result.refs).toHaveLength(clean.refs.length + 1);
    expect(result.refs[0].raw).toBe('Anonimni izvor bez godine i izdavača');
    expect(result.check).toMatchObject({ status: 'unmeasurable', scored: false, earned: 0, max: 0 });
    expect(result.check.detail).toContain(`odlomak ${result.refs[0].p}`);
  });

  it('knjiga, članak, propis i sudska odluka imaju zasebne obrasce od fusnota', async () => {
    const spec = legalBaselineSpec();
    spec.paragraphs.push(line(LEGAL_FOOTNOTES[1]), line(LEGAL_FOOTNOTES[4]));
    const { check, checks, refs } = await run(law, spec);
    expect(refs).toHaveLength(4);
    expect(check).toMatchObject({ status: 'pass', earned: 5, max: 5 });
    expect(checks.find(c => c.id === 'legal.first-citation-completeness')?.status).toBe('pass');
  });

  it('nepoznat zapis ne skriva neispunjeno polje u drugom zapisu', async () => {
    const spec = unknown.build();
    spec.paragraphs.push(line('Kovač, A. (2022). [Naslov djela]. Zagreb: Naklada.'));
    const { check } = await run(law, spec);
    expect(check).toMatchObject({ status: 'warn', earned: 4, max: 5 });
  });

  it('isti zapis ostaje nalaz na profilu autor-godina', async () => {
    const c = allConformanceCases().find(item => item.profileId === unknown.profileId)!;
    expect(buildComposedProfile(c).citationMode).toBe('author-year');
    expect((await run(c, unknown.build())).check).toMatchObject({ status: 'warn', earned: 4, max: 5 });
  });
});
