// @vitest-environment node
/**
 * Broj ključnih riječi: granica koju profil ne propisuje ne smije ograničavati.
 * Do ovog popravka je `x >= undefined` obarao svaki rad na profilu s jednom granicom, a nalaz je
 * studentu ispisivao "očekivano undefined-5". Svi radovi su izmišljeni.
 */
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { resolveProfile } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { findVerifiedProfile } from '../src/profiles/profile-registry';
import type { Check } from '../src/scoring/checks';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

const WORDS = ['alfa', 'beta', 'gama', 'delta', 'epsilon', 'zeta', 'eta', 'teta', 'jota', 'kapa', 'lambda'];
const line = (label: string, n: number | null): ParaSpec[] => n == null ? [] : [{ text: `${label}: ${WORDS.slice(0, n).join(', ')}` }];
const heading = (text: string): ParaSpec => ({ text, styleId: 'Heading1' });
type Bounds = { keywordMin?: number; keywordMax?: number };

async function keywords(id: string, hr: number | null, en: number | null, bounds: Bounds | null = null, analyze = analyzeDocx): Promise<Check | undefined> {
  const definition = findVerifiedProfile(id)!;
  const workType = definition.workTypes[0];
  const citationStyle = String(definition.rules.recommendedCitation ?? 'fpzg');
  const profile: Record<string, unknown> = { ...resolveProfile(id), ...composeAnalysisProfile({ definition, workType, citationStyle }) };
  if (bounds) { delete profile.keywordMin; delete profile.keywordMax; Object.assign(profile, bounds); }
  const file = buildDocxFile({ paragraphs: [
    heading('Sažetak'), { text: 'Izmišljeni sažetak.' }, ...line('Ključne riječi', hr),
    heading('Abstract'), { text: 'An invented abstract.' }, ...line('Keywords', en),
    heading('Uvod'), { text: 'Izmišljena rečenica glavnog teksta.' },
  ] }, 'kljucne.docx');
  const result = await analyze(file, profile as never, {
    profileId: id, workType, citationStyle, strictness: 'standard', language: 'hr', methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  return result.checks.find((c: Check) => c.id === 'structure.keywords');
}

/** [profil, HR, EN, broj redaka izvan granice]; vrijednosti granica nose sami profili. */
const MAX_ONLY = 'efzg-diplomski', MIN_ONLY = 'vguk-diplomski', BOTH = 'mef-diplomski', NONE = 'fpzg-politologija-zavrsni';
const REAL = [
  [MAX_ONLY, 4, 4, 0], [MAX_ONLY, 5, 5, 0], [MAX_ONLY, 6, 6, 2], [MAX_ONLY, 6, 5, 1], [MAX_ONLY, 5, 6, 1], [MAX_ONLY, 1, 1, 0],
  [MIN_ONLY, 2, 2, 2], [MIN_ONLY, 3, 3, 0], [MIN_ONLY, 11, 11, 0], [MIN_ONLY, 2, 3, 1], [MIN_ONLY, 3, 2, 1],
  [BOTH, 2, 2, 2], [BOTH, 3, 3, 0], [BOTH, 5, 5, 0], [BOTH, 6, 6, 2], [BOTH, 5, 6, 1], [BOTH, 2, 3, 1],
] as const;

describe('ključne riječi: jedna, obje ili nijedna granica', () => {
  it.each(REAL)('%s, HR %i i EN %i: redaka izvan granice %i', async (id, hr, en, wrong) => {
    const check = await keywords(id, hr, en);
    expect(check).toMatchObject(wrong ? { status: 'warn', earned: 1, max: 3 } : { status: 'pass', earned: 3, max: 3, issue: null });
    // Nalaz vodi samo na redak čiji je broj izvan granice.
    expect(check!.issue?.paragraphs ?? []).toHaveLength(wrong);
  });

  it.each([[MAX_ONLY, 'očekivano do 5'], [MIN_ONLY, 'očekivano najmanje 3'], [BOTH, 'očekivano 3 do 5']])('%s ispisuje "%s"', async (id, text) => {
    const check = await keywords(id, 3, 3);
    expect(check!.detail).toBe(`HR: 3 · EN: 3 · ${text}`);
  });

  it('ista donja i gornja granica ispisuje jedan broj', async () => {
    expect((await keywords(BOTH, 5, 5, { keywordMin: 5, keywordMax: 5 }))!.detail).toBe('HR: 5 · EN: 5 · očekivano 5');
  });

  it('bez propisanog broja nema provjere', async () => {
    expect(await keywords(NONE, 1, 11)).toBeUndefined();
    expect(await keywords(BOTH, 1, 11, {})).toBeUndefined();
  });

  it.each([MAX_ONLY, MIN_ONLY, BOTH])('%s: redak koji nedostaje i dalje je nalaz', async (id) => {
    expect(await keywords(id, null, 4)).toMatchObject({ status: 'warn', earned: 1, max: 3 });
    expect(await keywords(id, 4, null)).toMatchObject({ status: 'warn', earned: 1, max: 3 });
    expect(await keywords(id, null, null)).toMatchObject({ status: 'warn', earned: 1, max: 3 });
  });
});

/** Isti radovi za izvorni kod i za kopiju s namjerno vraćenim kvarom. */
async function problems(analyze: typeof analyzeDocx): Promise<string[]> {
  const out: string[] = [];
  for (const [id, hr, en, wrong] of REAL) {
    const check = await keywords(id, hr, en, null, analyze);
    if ((check?.status === 'pass') !== (wrong === 0)) out.push(`${id} ${hr}/${en}`);
  }
  return out;
}
const mutant = (relative: string, mutate: (s: string) => string) =>
  withMutants([{ relative: 'src/analysis/analyze-docx.ts' }, { relative, mutate }], (m) => problems(m.analyzeDocx));
const BOUNDS = 'src/scoring/evaluate/keywords.ts';

describe('ključne riječi: mutacije granica', () => {
  it('izvorni kod i nemutirana kopija prolaze', async () => {
    expect(await problems(analyzeDocx)).toEqual([]);
    expect(await mutant(BOUNDS, (s) => s)).toEqual([]);
  });

  it('nepropisana donja granica opet obara radove na profilu s najvećim brojem', async () => {
    expect(await mutant(BOUNDS, (s) => once(s, '(!min || count >= min)', 'count >= min!')))
      .toEqual(['efzg-diplomski 4/4', 'efzg-diplomski 5/5', 'efzg-diplomski 1/1']);
  });

  it('nepropisana gornja granica opet obara radove na profilu s najmanjim brojem', async () => {
    expect(await mutant(BOUNDS, (s) => once(s, '(!max || count <= max)', 'count <= max!')))
      .toEqual(['vguk-diplomski 3/3', 'vguk-diplomski 11/11']);
  });

  it('izostavljena gornja granica propušta previše riječi', async () => {
    expect(await mutant(BOUNDS, (s) => once(s, ' && (!max || count <= max)', '')))
      .toEqual(['efzg-diplomski 6/6', 'efzg-diplomski 6/5', 'efzg-diplomski 5/6', 'mef-diplomski 6/6', 'mef-diplomski 5/6']);
  });
});
