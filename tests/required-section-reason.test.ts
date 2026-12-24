/** Kad popravak ne moze umetnuti nijedan obvezni dio, kartica i popis rucnih stavki kazu zasto (B7). */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { addMissingPlaceReason } from '../src/analysis/required-section-reason';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { primeRepairEntries, sectionInsertRules } from '../src/profiles/profile-runtime-maps';
import type { ProfileRulesServerArtifact } from '../src/profiles/profile-rules-contract';
import type { RuleEntry } from '../src/profiles/profile-schema';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { requiredSectionsRepairableItem } from '../src/ui/repair-items';
import { availableSections, currentRepairOffer } from '../src/ui/results/repair-offer';
import { buildRepairPlan } from '../src/ui/results/repair-plan';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { buildDocx } from './helpers/docx-builder';
import { reasonProblems } from './helpers/required-section-reason';

const served: ProfileRulesServerArtifact = JSON.parse(readFileSync('data/generated/profile-rules-server.json', 'utf8'));
const FPZG = 'fpzg-politologija-diplomski';
const BEZ_UVODA = ['Rasprava', 'Tijelo izmisljenog rada dovoljne duljine, sa zavrsnom tockom.', 'Literatura'];
const S_UVODOM = ['Uvod', ...BEZ_UVODA];

/** Isti put kao u aplikaciji: repair unosi stizu uz pravila, slaganje profila, analiza, ponuda, prikaz. */
async function shown(id: string, texts: string[], without: readonly ('sectionInsertOffered' | 'sectionPlaces')[] = []) {
  const { profile: row, repairEntries } = served.profiles[id];
  const rules = row.rules as Record<string, unknown>;
  const workType = String((row.workTypes as string[])[0]);
  const profile: Record<string, unknown> = {
    ...composeAnalysisProfile({ definition: { id, rules }, unitId: String(row.unitId), workType, citationStyle: String(rules.recommendedCitation || 'fpzg') }),
    definitionId: id, selection: { workType }, statusKey: row.status, verified: row.status === 'verified',
  };
  for (const key of without) delete profile[key];
  const bytes = buildDocx({ paragraphs: texts.map((text) => ({ text })) });
  const result = await analyzeFixture(new File([Uint8Array.from(bytes)], 'rad.docx'), { profileId: id, profile });
  const all = buildAllRepairableItems({ result, profile, entries: repairEntries as RuleEntry[], includeNonViolated: true });
  const { items } = currentRepairOffer(result, result, all, []);
  const check = result.checks.find((c) => c.id === 'structure.sections.profile')!;
  const model = buildVisualResultModel({ ...result, capabilities: { repair: true } }, { repairItems: items });
  const finding = model.findings.document.find((f) => f.title === check.issue?.title)!;
  return { result, items, card: finding.explanation, manual: buildRepairPlan(items, [finding], true).rucni.map((r) => r.razlog) };
}

describe('Razlog zasto se obvezni dio ne nudi', () => {
  beforeAll(() => {
    for (const [id, { repairEntries }] of Object.entries(served.profiles)) primeRepairEntries(id, repairEntries);
  });

  it('rad bez uvoda pokazuje razlog u kartici i u popisu rucnih stavki, a bodovi ostaju isti', async () => {
    // Bez zapisa o mjestu vrijedi samo uvod. Danas ovakav dio nema nijedan zivi profil, pa se zapis ovdje mice.
    const now = await shown(FPZG, BEZ_UVODA, ['sectionPlaces']);
    const before = await shown(FPZG, BEZ_UVODA, ['sectionPlaces', 'sectionInsertOffered']);
    expect(availableSections(now.items)).toBe(0);
    expect(now.card).toBe(`${before.card} Naslove „sažetak / abstract” i „ključne riječi / keywords” popravak ne umeće: `
      + 'u radu nije prepoznat naslov „Uvod” ni susjedni obvezni dio, pa mjesto umetanja nije sigurno. Dodaj ih ručno.');
    expect(now.manual).toEqual([now.card]);
    const points = ({ result }: typeof now) => ({ score: result.score, checks: result.checks.map((c) => [c.id, c.status, c.earned, c.max, c.detail]) });
    expect(points(now)).toEqual(points(before));
  });

  it('kad upute traze kraj rada, rad bez uvoda dobiva ponudu, pa razloga nema', async () => {
    const live = await shown(FPZG, BEZ_UVODA);
    expect(availableSections(live.items)).toBe(2);
    expect(live.card).toBe((await shown(FPZG, BEZ_UVODA, ['sectionInsertOffered'])).card);
  });

  it('rad s uvodom i profil bez umetanja zadrzavaju danasnji tekst', async () => {
    const intro = await shown(FPZG, S_UVODOM);
    expect(availableSections(intro.items)).toBe(2);
    expect(intro.card).toBe((await shown(FPZG, S_UVODOM, ['sectionInsertOffered'])).card);
    expect(intro.card).not.toContain('popravak ne umeće');
    const fsb = await shown('fsb-zavrsni', BEZ_UVODA);
    expect(fsb.card).not.toContain('popravak ne umeće');
    expect(fsb.manual).toEqual([fsb.card]);
  });

  it('oznaka na profilu odgovara stavci popravka za svaki profil', () => {
    const result = { details: { requiredSectionsStructure: { candidates: [{ id: 'x', kind: 'abstract', label: 'Abstract', confidence: 'low', present: false }] } } };
    const withItem = Object.keys(served.profiles).filter((id) => requiredSectionsRepairableItem(result, { ruleEntries: served.profiles[id].repairEntries }).length > 0);
    expect(withItem.length).toBeGreaterThan(0);
    expect(Object.keys(served.profiles).filter((id) => sectionInsertRules(id).sectionInsertOffered)).toEqual(withItem);
  });

  it('razlog se pise jednom i samo za dijelove iz nalaza', () => expect(reasonProblems(addMissingPlaceReason)).toEqual([]));
});
