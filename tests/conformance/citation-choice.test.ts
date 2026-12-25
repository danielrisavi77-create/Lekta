// @vitest-environment node
import { expect, it } from 'vitest';
import report from '../../docs/generated/citation-claim-coverage.json';
import index from '../../data/profiles/verified-profiles-index.json';
import heavy from '../../data/profiles/verified-profiles-heavy.json';
import { composeAnalysisProfile } from '../../src/profiles/compose-profile';
import { analyzeDocx } from '../../src/analysis/analyze-docx';
import type { Check } from '../../src/scoring/checks';
import { buildDocxFile } from '../helpers/docx-builder';

const entries = heavy as Record<string, { rules: Record<string, unknown> }>;
const fixture = buildDocxFile({ paragraphs: [
  { text: 'Uvod', styleId: 'Heading1' },
  { text: 'Kontrolni primjer. '.repeat(28) + '(Primjer, 2025).' },
  { text: 'Zaključak', styleId: 'Heading1' },
  { text: 'Kontrolni primjer. '.repeat(28) },
  { text: 'Literatura', styleId: 'Heading1' },
  { text: 'Ogled, A. (2022). Mrežni izvor. https://example.invalid/izvor' },
] });

for (const row of report.rows.filter(r => r.claim !== 'verified')) {
  it('odabir stila: ' + row.profileId, async () => {
    const id = row.profileId;
    const workType = index.find(d => d.id === id)?.workTypes[0];
    if (!workType) throw new Error('Nedostaje vrsta rada za ' + id);
    const definition = { id, rules: entries[id].rules };
    // Otklon ovisan o stilu mora se moći pokazati i na profilima kojima je
    // ponuđen brojčani ili drugi stil bez automatiziranih provjera.
    const analyze = async (citationStyle: string, citationStyleExplicit: boolean) => {
      const profile = composeAnalysisProfile({ definition, workType, citationStyle });
      const result = await analyzeDocx(fixture, profile, {
        language: 'hr', workType, citationStyle, citationStyleExplicit,
      }, () => {});
      return result.checks as Check[];
    };
    const defaults = await analyze(row.token, false);
    const style = row.token === 'pravo-fusnote' ? row.token : 'harvard';
    const potential = row.token === style ? defaults : await analyze(style, false);
    const confirmed = await analyze(style, true);
    // Ne zaključujemo pravilo iz istog naslijeđenog polja koje provjeravamo.
    const independentDate = [
      'agr-zavrsni', 'agr-diplomski', 'efos-opci-akademski-rad',
      'pravri-opci-akademski-rad', 'vuka-poslovni-opci-akademski-rad',
      // 2026-12-20: profili s vlastitim potpisanim pravilom datuma pristupa (odluka o potpisu nacrta).
      'alu-konzerviranje-seminarski', 'foozos-diplomski', 'grafos-diplomski', 'grafos-zavrsni', 'grf-zavrsni',
      'pmf-fizika-graduate', 'pmf-geologija-graduate', 'ufri-diplomski', 'unizd-ekologija-diplomski',
      'unizd-geografija-diplomski', 'veleri-diplomski', 'veleri-zavrsni', 'vuka-poslovni-diplomski',
      'vuka-poslovni-zavrsni', 'vuv-diplomski', 'vuv-zavrsni',
      // 2026-12-25: Pravilnik FERIT-a iz 2024. u propisanom zapisu mreznog izvora trazi datum zadnje posjete.
      'ferit-diplomski', 'ferit-zavrsni',
    ].includes(id);
    for (const checks of [defaults, potential]) {
      const violations = checks.filter(c => c.scored && (
        c.id?.startsWith('legal.') || c.id?.startsWith('citation.')
        || c.id === 'reference.uncited' || (c.id === 'reference.access-date' && !independentDate)
      ));
      expect(violations.map(c => c.id)).toEqual([]);
      expect(checks.find(c => c.id === 'reference.access-date')?.max).toBe(independentDate ? 5 : 0);
    }
    const key = style === 'harvard' ? 'citation.author-year.missing-reference' : 'legal.footnotes-present';
    expect(potential.find(c => c.id === key)).toMatchObject({ status: 'informational', max: 0, earned: 0, scored: false });
    expect(confirmed.find(c => c.id === key)).toMatchObject({
      status: 'fail', max: style === 'harvard' ? 10 : 7, earned: style === 'harvard' ? 8 : 0, scored: true,
    });
    const independent = (checks: Check[]) => checks.filter(c => c.category !== 'citations' && !c.id?.startsWith('legal.'));
    expect(independent(potential)).toEqual(independent(confirmed));
  });
}
