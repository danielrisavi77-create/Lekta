// @vitest-environment node
/**
 * Duljina sažetka u znakovima. Granice su stvarne (iz profila), a svi radovi izmišljeni. Do 2026-12-25 je
 * `abstractMaxCharsHr` stizao u profil, ali ga nije čitala nijedna provjera, pa predug sažetak nije dobio ništa.
 */
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { resolveProfile } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { compileEffectiveRules } from '../src/profiles/rule-compiler';
import { findVerifiedProfile } from '../src/profiles/profile-registry';
import { DRAFT_PROFILE_IDS, draftRuleEntriesFor } from '../src/profiles/drafts-runtime';
import type { Check } from '../src/scoring/checks';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

const h = (text: string): ParaSpec => ({ text, styleId: 'Heading1' });
const p = (text: string): ParaSpec => ({ text });
/** Izmišljen tekst od točno `n` znakova s razmacima; svaki deseti znak je razmak, zadnji točka. */
const chars = (n: number): string => `${'riječdva2 '.repeat(Math.ceil(n / 10)).slice(0, n - 2)}a.`;
const compact = (text: string): number => text.replace(/\s/g, '').length;
/** Tekst čiji je broj znakova bez razmaka točno `n`. */
const letters = (n: number): string => { let size = n; while (compact(chars(size)) < n) size += 1; return chars(size); };
const KEYS = p('Ključne riječi: more, otok, brod');
const hr = (...text: string[]): ParaSpec[] => [h('Sažetak'), ...text.map(p), KEYS];
const en = (text: string): ParaSpec[] => [h('Abstract'), p(text), p('Keywords: sea, island, boat')];
const BODY = [h('1. Uvod'), p('Izmišljena rečenica glavnog teksta.'), h('2. Zaključak'), p('Još jedna izmišljena rečenica.')];

async function check(id: string, front: ParaSpec[], over: Record<string, unknown> = {}, analyze = analyzeDocx): Promise<Check | undefined> {
  const definition = findVerifiedProfile(id)!;
  const workType = definition.workTypes[0];
  const citationStyle = String(definition.rules.recommendedCitation ?? 'fpzg');
  const profile = { ...resolveProfile(id), ...composeAnalysisProfile({ definition, workType, citationStyle }), ...over };
  const result = await analyze(buildDocxFile({ paragraphs: [...front, ...BODY] }, 'sazetak.docx'), profile as never, {
    profileId: id, workType, citationStyle, strictness: 'standard', language: 'hr', methodology: 'auto', selectionIds: {},
  }, () => {});
  return result.checks.find((c: Check) => c.id === 'structure.abstract.length');
}

const CLEAN = { status: 'pass', earned: 4, max: 4, issue: null };
const LONG = { status: 'warn', earned: 2, max: 4 };
const VNT = 'vnt-zavrsni', PRAVOS = 'pravos-diplomski', EFRI = 'efri-diplomski', HKS = 'hks-diplomski', KBF = 'kbf-zavrsni', ERF = 'erf-diplomski';

/** [naziv, profil, prednji listovi, ishod]; ishod je pass, warn ili null (bez zapisa). */
const SCENARIOS: [string, string, ParaSpec[], 'pass' | 'warn' | null][] = [
  ['s razmacima točno na granici', VNT, hr(chars(1200)), 'pass'],
  ['s razmacima znak iznad granice', VNT, hr(chars(1201)), 'warn'],
  ['ERF broji razmake, točno na granici', ERF, hr(chars(2500)), 'pass'],
  ['ERF broji razmake, znak iznad granice', ERF, hr(chars(2501)), 'warn'],
  ['kratak sažetak bez donje granice', VNT, hr(chars(60)), 'pass'],
  ['više odlomaka, prijelom nije znak', VNT, hr(chars(600), chars(600)), 'pass'],
  ['više odlomaka zajedno predugo', VNT, hr(chars(600), chars(601)), 'warn'],
  ['naslov rada ispod oznake ne ulazi u duljinu', VNT, hr('Izmišljeni naslov rada o otocima', chars(1200)), 'pass'],
  ['izvor bez riječi o razmacima broji bez njih', PRAVOS, hr(letters(1800)), 'pass'],
  ['izvor bez riječi o razmacima, znak previše', PRAVOS, hr(letters(1801)), 'warn'],
  ['donja granica točno', EFRI, hr(chars(1000)), 'pass'],
  ['znak ispod donje granice', EFRI, hr(chars(999)), 'warn'],
  ['engleski predug, hrvatski uredan', HKS, [...hr(chars(500)), ...en(letters(1801))], 'warn'],
  ['engleski predug na profilu koji ga ne ograničava', PRAVOS, [...hr(chars(500)), ...en(letters(2600))], 'pass'],
  ['sažetak na kartici uredan, duži na stranici', VNT, [...hr(chars(900)), ...hr(chars(1300))], 'pass'],
  ['sažetka nema', VNT, [], null],
  ['naslov sažetka bez teksta', VNT, [h('Sažetak')], null],
  ['sažetak poglavlja nije sažetak rada', VNT, [h('1. Otoci'), p('Tekst.'), h('1.4. Sažetak'), p(chars(1500))], null],
  ['stavka sadržaja nije sažetak', VNT, [h('Sadržaj'), p('Sažetak\t2'), p('Uvod\t3')], null],
  ['prošireni sažetak ima vlastitu mjeru', VNT, [h('Prošireni sažetak'), p(chars(1500)), KEYS], null],
  ['profil bez pravila', 'fpzg-politologija-zavrsni', hr(chars(5000)), null],
];

describe('duljina sažetka u znakovima', () => {
  it.each(SCENARIOS)('%s', async (_name, id, front, outcome) => {
    const found = await check(id, front);
    if (outcome === null) expect(found).toBeUndefined();
    else expect(found).toMatchObject(outcome === 'pass' ? CLEAN : LONG);
  });

  it('nalaz nosi broj znakova i granicu i vodi na odlomak sažetka', async () => {
    const found = await check(VNT, hr(chars(1201)));
    expect(found!.detail).toBe('HR: 1.201 znak s razmacima / najviše 1.200');
    expect(found!.issue).toMatchObject({ severity: 'warning', paragraphs: [2] });
    expect(found!.issue!.detail).toBe('Sažetak na hrvatskom jeziku ima 1.201 znak s razmacima, a prema odabranom profilu duljina je najviše 1.200.');
  });

  it('kad izvor ne spominje razmake, to piše u nalazu', async () => {
    const found = await check(PRAVOS, hr(letters(1801)));
    expect(found!.issue!.detail).toContain('1.801 znak bez razmaka');
    expect(found!.issue!.detail).toContain('Pravilo profila ne navodi broje li se razmaci');
  });

  it('dvojezični sažeci mjere se zasebno, a nalaz vodi samo na predugi', async () => {
    const found = await check(HKS, [...hr(chars(500)), ...en(letters(1900))]);
    expect(found!.detail).toBe('HR: 451 znak bez razmaka / najviše 1.800 · EN: 1.900 znakova bez razmaka / najviše 1.800');
    expect(found!.issue!.paragraphs).toEqual([5]);
  });

  it('donja granica piše u nalazu kad je sažetak prekratak', async () => {
    expect((await check(EFRI, hr(chars(999))))!.issue!.detail).toContain('ima 999 znakova s razmacima, a prema odabranom profilu duljina je 1.000-1.800.');
    expect(await check(EFRI, hr(chars(1050)))).toMatchObject({ status: 'pass', detail: 'HR: 1.050 znakova s razmacima / 1.000-1.800' });
  });

  it('nebodovano pravilo daje savjet bez bodova', async () => {
    expect(await check(KBF, hr(letters(1001)))).toMatchObject({ status: 'informational', earned: 0, max: 0, issue: { severity: 'info' } });
    expect((await check(KBF, hr(letters(1001))))!.issue!.detail).toContain('ne utječe na ocjenu');
  });
});

describe('pravila o duljini sažetka stižu do analize', () => {
  const KEYS_OF = ['abstractMaxCharsHr', 'abstractMaxCharsEn', 'abstractMinCharsHr', 'abstractCharsWithSpaces', 'abstractCharsAdvisory'];
  const pick = (rules: Record<string, unknown>) => Object.fromEntries(KEYS_OF.flatMap((k) => (rules[k] === undefined ? [] : [[k, rules[k]]])));
  /** Izvor ne kaže koliko znakova ima kartica (kif, pmf, fgag) ili granica vrijedi za dokumentacijsku karticu (ktfst). */
  const WITHOUT = ['fgag-doktorski', 'kif-doktorski', 'ktfst-diplomski', 'ktfst-zavrsni', 'pmf-doktorski'];

  it('vrijednosti profila odgovaraju tvrdnjama, a izuzeti profili su nabrojani', () => {
    const missing: string[] = [];
    let compared = 0;
    for (const id of DRAFT_PROFILE_IDS) {
      const claim = pick(compileEffectiveRules({ id, rules: {}, ruleEntries: draftRuleEntriesFor(id) } as never) as Record<string, unknown>);
      if (!claim.abstractMaxCharsHr) continue;
      const live = pick(resolveProfile(id));
      if (!Object.keys(live).length) missing.push(id);
      else { expect(live, id).toEqual(claim); compared += 1; }
    }
    expect(missing.sort()).toEqual(WITHOUT);
    expect(compared).toBe(23);
  });
});

async function problems(analyze: typeof analyzeDocx): Promise<string[]> {
  const out: string[] = [];
  for (const [name, id, front, outcome] of SCENARIOS) if (((await check(id, front, {}, analyze))?.status ?? null) !== outcome) out.push(name);
  return out;
}
const SOURCE = 'src/scoring/evaluate/abstract-length.ts';
const mutant = (mutate: (s: string) => string) =>
  withMutants([{ relative: 'src/analysis/analyze-docx.ts' }, { relative: SOURCE, mutate }], (m) => problems(m.analyzeDocx));

describe('duljina sažetka: mutacije', () => {
  it('izvorni kod i nemutirana kopija prolaze', async () => {
    expect(await problems(analyzeDocx)).toEqual([]);
    expect(await mutant((s) => s)).toEqual([]);
  });
  it('pomaknuta gornja granica pada na sažetku točno na granici', async () => {
    expect(await mutant((s) => once(s, 'upper > max', 'upper >= max'))).toEqual([
      's razmacima točno na granici', 'ERF broji razmake, točno na granici', 'više odlomaka, prijelom nije znak', 'naslov rada ispod oznake ne ulazi u duljinu', 'izvor bez riječi o razmacima broji bez njih',
    ]);
  });
  it('brojenje razmaka kad ih izvor ne spominje obara uredan rad', async () => {
    expect(await mutant((s) => once(s, 'withSpaces ? spaced(own) : unspaced(own)', 'spaced(own)'))).toEqual(['izvor bez riječi o razmacima broji bez njih']);
  });
  it('izostavljena donja granica propušta prekratak sažetak', async () => {
    expect(await mutant((s) => once(s, 'short = !long && !!min', 'short = false && !!min'))).toEqual(['znak ispod donje granice']);
  });
});
