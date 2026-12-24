// @vitest-environment node
/**
 * EFZG integrirani studij (Pravilnik 28. 4. 2020.): vlastiti profil, odvojen od diplomskih studija po
 * Bolonji (Pravilnik 2012). Razlika koja studenta kosta: 2020 dopusta Calibri i ne dopusta Arial,
 * a 2012 obrnuto.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { applyDemotion } from '../src/profiles/advisory-levers';
import { eligibleDefinitionsFor, resolveDefinition } from '../src/ui/work-selection';
import demotions from '../data/profiles/advisory-map.json';
import profiles from '../data/profiles/verified-profiles.json';
import { buildDocxFile } from './helpers/docx-builder';

const STUDIJI = ['Integrirani prijediplomski i diplomski studij Ekonomija', 'Integrirani prijediplomski i diplomski studij Poslovna ekonomija'];

async function fontEarned(profileId: string, font: string): Promise<{ earned: number; max: number }> {
  const p = { text: 'Ovo je izmišljena rečenica o izmišljenoj temi. '.repeat(8), font, sizePt: 12, spacingLine: 360, jc: 'both' as const };
  const file = buildDocxFile({ paragraphs: Array(12).fill(p), marginsCm: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 } }, 'efzg.docx');
  const profile: any = resolveProfile(profileId);
  applyDemotion(profile, (demotions as Record<string, string[]>)[profileId] ?? []);
  const result: any = await analyzeFixture(file, { profileId, profile });
  const check = result.checks.find((c: any) => c.title === 'Dominantni font');
  expect(check, `${profileId}: provjera fonta mora postojati`).toBeTruthy();
  return { earned: check.earned, max: check.max };
}

describe('EFZG integrirani studij', () => {
  it.each(STUDIJI)('%s vodi na svoj profil', (program) => {
    const pick = (work: string) => resolveDefinition(eligibleDefinitionsFor(profiles as any[], 'efzg', program, work), 'standard')?.id;
    expect(pick('graduate')).toBe('efzg-integrirani-diplomski');
    expect(pick('seminar')).toBe('efzg-integrirani-seminarski');
  });

  it.each(['Ekonomija', 'Poslovna ekonomija', 'Diplomski studiji Ekonomskog fakulteta'])('%s ostaje na pravilniku iz 2012', (program) => {
    expect(resolveDefinition(eligibleDefinitionsFor(profiles as any[], 'efzg', program, 'graduate'), 'standard')?.id).toBe('efzg-diplomski');
  });

  it.each(['efzg-integrirani-diplomski', 'efzg-integrirani-seminarski'])('%s: Calibri nosi bodove, Arial ne', async (id) => {
    const calibri = await fontEarned(id, 'Calibri');
    expect(calibri.max).toBeGreaterThan(0);
    expect(calibri.earned).toBe(calibri.max);
    expect((await fontEarned(id, 'Arial')).earned).toBeLessThan(calibri.max);
  });

  it('negativna kontrola: po pravilniku iz 2012. Calibri gubi bodove, Arial ne', async () => {
    const arial = await fontEarned('efzg-diplomski', 'Arial');
    expect(arial.earned).toBe(arial.max);
    expect((await fontEarned('efzg-diplomski', 'Calibri')).earned).toBeLessThan(arial.max);
  });
});
