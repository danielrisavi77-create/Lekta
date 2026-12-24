// @vitest-environment node
/**
 * Jezik ključnih riječi: engleske se traže samo ondje gdje ih traži izvor. Profil bez podatka
 * ponaša se kao prije (hrvatske i engleske). Svi radovi su izmišljeni.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import type { Check } from '../src/scoring/checks';
import { buildComposedProfile } from './helpers/conformance';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

const WORDS = ['alfa', 'beta', 'gama', 'delta', 'epsilon', 'zeta', 'eta', 'teta'];
const heading = (text: string): ParaSpec => ({ text, styleId: 'Heading1' });
type Lines = { hr?: number; en?: number; de?: number };

async function keywords(id: string, lines: Lines, language = 'hr', languages?: string, analyze = analyzeDocx): Promise<Check> {
  const workType = VERIFIED_PROFILE_REGISTRY.find((p) => p.id === id)!.workTypes[0];
  const profile: Record<string, unknown> = buildComposedProfile({ id, profileId: id, workType });
  if (languages) profile.keywordLanguages = languages;
  const row = (label: string, n?: number): ParaSpec[] => n ? [{ text: `${label}: ${WORDS.slice(0, n).join(', ')}` }] : [];
  const file = buildDocxFile({ paragraphs: [
    heading('Sažetak'), { text: 'Izmišljeni sažetak.' }, ...row('Ključne riječi', lines.hr),
    heading('Abstract'), { text: 'An invented abstract.' }, ...row('Keywords', lines.en), ...row('Schlüsselwörter', lines.de),
    heading('Uvod'), { text: 'Izmišljena rečenica glavnog teksta.' },
  ] }, 'jezik.docx');
  const result = await analyze(file, profile as never, {
    profileId: id, workType, citationStyle: String(profile.recommendedCitation || 'fpzg'), strictness: 'standard', language, methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  return result.checks.find((c: Check) => c.id === 'structure.keywords')!;
}

/** Neupisan podatak, oba jezika, samo hrvatski, jezik rada, hrvatski i jedan strani (zadan u testu). */
const UNREAD = 'efzg-diplomski', BOTH = 'vub-diplomski', HR = 'vkjs-zavrsni', WORK = 'evtos-zavrsni', FOREIGN = 'ftrr-zavrsni';
const CASES: [id: string, lines: Lines, language: string, pass: boolean, languages?: string][] = [
  [UNREAD, { hr: 4 }, 'hr', false], [UNREAD, { en: 4 }, 'hr', false], [UNREAD, { hr: 4, en: 4 }, 'hr', true],
  // Negativna kontrola: gdje izvor traži engleske, rad bez njih i dalje gubi bodove.
  [BOTH, { hr: 4 }, 'hr', false], [BOTH, { en: 4 }, 'en', false], [BOTH, { hr: 4, en: 4 }, 'hr', true],
  [HR, { hr: 4 }, 'hr', true], [HR, { hr: 4, en: 1 }, 'hr', true], [HR, { hr: 1, en: 4 }, 'hr', false], [HR, { en: 4 }, 'hr', false], [HR, {}, 'hr', false],
  [WORK, { hr: 4 }, 'hr', true], [WORK, { en: 4 }, 'hr', false], [WORK, { hr: 2 }, 'hr', false],
  [WORK, { en: 4 }, 'en', true], [WORK, { hr: 4 }, 'en', false], [WORK, { de: 4 }, 'other', true], [WORK, {}, 'other', false],
  [FOREIGN, { hr: 4, en: 4 }, 'hr', true, 'hr+foreign'], [FOREIGN, { hr: 4, de: 4 }, 'hr', true, 'hr+foreign'],
  [FOREIGN, { hr: 4 }, 'hr', false, 'hr+foreign'], [FOREIGN, { en: 4, de: 4 }, 'hr', false, 'hr+foreign'],
];
const name = ([id, lines, language]: (typeof CASES)[number]): string => `${id} ${language} ${JSON.stringify(lines)}`;

describe('jezik ključnih riječi', () => {
  it.each(CASES.map((c) => [name(c), c] as const))('%s', async (_, [id, lines, language, pass, languages]) => {
    expect(await keywords(id, lines, language, languages)).toMatchObject(pass ? { status: 'pass', earned: 3, max: 3, issue: null } : { status: 'warn', earned: 1, max: 3 });
  });

  it('nalaz kaže koje se riječi ne traže i vodi samo na redak koji treba popraviti', async () => {
    expect((await keywords(HR, { hr: 4 })).detail).toBe('HR: 4 · EN: nije prepoznato (profil ih ne traži) · očekivano 3 do 6');
    expect((await keywords(BOTH, { hr: 4 })).detail).toBe('HR: 4 · EN: nije prepoznato · očekivano 3 do 5');
    expect((await keywords(FOREIGN, { hr: 4, de: 4 }, 'hr', 'hr+foreign')).detail).toBe('HR: 4 · EN: nije prepoznato · drugi jezik: 4 · očekivano 3 do 5');
    expect((await keywords(HR, { hr: 1, en: 1 })).issue!.paragraphs).toHaveLength(1);
    expect((await keywords(BOTH, { hr: 1, en: 1 })).issue!.paragraphs).toHaveLength(2);
  });
});

type Entry = { ruleId: string; checkId: string; value: string; sourceId?: string; sourcePage?: string | null; quote?: string; scored?: boolean; status?: string };
function languageEntries(): Map<string, Entry> {
  const out = new Map<string, Entry>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    const entry = node as Entry;
    if (entry.checkId === 'keyword-languages') out.set(entry.ruleId.replace(/--keyword-languages$/, ''), entry);
    Object.values(node).forEach(walk);
  };
  for (const faculty of readdirSync('data/profiles', { withFileTypes: true })) {
    if (!faculty.isDirectory()) continue;
    const dir = `data/profiles/${faculty.name}/drafts`;
    for (const file of readdirSync(dir)) if (file.endsWith('.json')) walk(JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')));
  }
  return out;
}

describe('podatak o jeziku ključnih riječi', () => {
  const entries = languageEntries();
  const live = new Map(VERIFIED_PROFILE_REGISTRY.flatMap((p) => p.rules.keywordLanguages ? [[p.id, p.rules.keywordLanguages] as const] : []));

  it('svaki upisani jezik ima citat, izvor i mjesto, i isti je u profilu', () => {
    // Nacrt (obvezujući izvor bez drugog potpisa) čuva citat, ali ne mijenja profil.
    expect(new Map([...entries].flatMap(([id, e]) => e.status === 'verified' && e.scored ? [[id, e.value] as const] : []))).toEqual(live);
    expect([...entries.values()].filter((e) => !e.quote || !e.sourceId || !e.sourcePage)).toEqual([]);
  });

  it('engleske se ne traže samo na pročitanim profilima', () => {
    expect([...live].filter(([, value]) => value !== 'hr+en').map(([id, value]) => `${id}: ${value}`).sort()).toEqual([
      'efos-seminarski: work', 'evtos-zavrsni: work', 'fmtu-diplomski: work', 'fmtu-zavrsni: work',
      'veleri-diplomski: work', 'veleri-zavrsni: work', 'vguk-zavrsni: work', 'vkjs-diplomski: hr', 'vkjs-seminarski: hr', 'vkjs-zavrsni: hr',
    ]);
  });
});

async function problems(analyze: typeof analyzeDocx): Promise<string[]> {
  const out: string[] = [];
  for (const c of CASES) if (((await keywords(c[0], c[1], c[2], c[4], analyze)).status === 'pass') !== c[3]) out.push(name(c));
  return out;
}
const mutant = (mutate: (s: string) => string) =>
  withMutants([{ relative: 'src/analysis/analyze-docx.ts' }, { relative: 'src/scoring/evaluate/keywords.ts', mutate }], (m) => problems(m.analyzeDocx));

describe('jezik ključnih riječi: mutacije', () => {
  it('izvorni kod i nemutirana kopija prolaze', async () => {
    expect(await problems(analyzeDocx)).toEqual([]);
    expect(await mutant((s) => s)).toEqual([]);
  });

  it('engleske se prestanu tražiti svugdje', async () => {
    expect(await mutant((s) => once(s, "return [['HR'], ['EN']];", "return [['HR']];"))).toEqual(['efzg-diplomski hr {"hr":4}', 'vub-diplomski hr {"hr":4}']);
  });

  it('samo hrvatski opet traži i engleske', async () => {
    expect(await mutant((s) => once(s, "return [['HR']];", "return [['HR'], ['EN']];"))).toEqual(['vkjs-zavrsni hr {"hr":4}', 'vkjs-zavrsni hr {"hr":4,"en":1}']);
  });

  it('jezik rada se zanemari', async () => {
    expect(await mutant((s) => once(s, "workLanguage === 'en' ? ['EN'] : ", ''))).toEqual(['evtos-zavrsni en {"en":4}', 'evtos-zavrsni en {"hr":4}']);
  });

  it('drugi strani jezik se ne prizna', async () => {
    expect(await mutant((s) => once(s, "[['HR'], ['EN', 'drugi jezik']]", "[['HR'], ['EN']]"))).toEqual(['ftrr-zavrsni hr {"hr":4,"de":4}']);
  });
});
