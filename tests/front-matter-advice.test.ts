// @vitest-environment node
/**
 * Savjet uz sažetak smije navesti samo granicu odabranog profila. Do ovog popravka je svakom
 * fakultetu pisalo "Za završni rad hrvatski sažetak ima najviše 200 riječi", uz upućivanje na
 * zaseban dokument koji aplikacija prati samo za Pravni fakultet. Svi radovi su izmišljeni.
 */
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import type { Check } from '../src/scoring/checks';
import { buildComposedProfile } from './helpers/conformance';
import { buildDocxFile } from './helpers/docx-builder';

const EMPTY = { paragraphs: [{ text: 'Uvod', styleId: 'Heading1' }, { text: 'Izmišljena rečenica rada bez sažetka i ključnih riječi.' }] };

async function advice(id: string) {
  const workType = VERIFIED_PROFILE_REGISTRY.find((p) => p.id === id)!.workTypes[0];
  const profile = buildComposedProfile({ id, profileId: id, workType });
  const result = await analyzeDocx(buildDocxFile(EMPTY, 'rad.docx'), profile, {
    profileId: id, workType, language: 'hr', citationStyle: profile.recommendedCitation || 'fpzg',
    strictness: 'standard', methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  const text = (check: string): string | undefined => (result.checks as Check[]).find((c) => c.id === check)?.issue?.detail;
  return { profile, abstract: text('structure.abstract'), keywords: text('structure.keywords') };
}

/** Brojevi u savjetu koje profil ne propisuje za sažetak. */
const foreign = (text: string, profile: Record<string, unknown>): number[] => {
  const own = [profile.abstractMaxWords, profile.abstractMaxWordsHr, profile.abstractMaxWordsEn];
  return (text.match(/\d+/g) ?? []).map(Number).filter((n) => !own.includes(n));
};
const SEPARATE = /zaseban|zasebnog/i;

describe('savjet uz sažetak i ključne riječi', () => {
  it.each([
    ['unin-tehnicki-zavrsni', 'Oba sažetka trebaju biti jasno naslovljena. Svaki sažetak smije imati najviše 400 riječi.'],
    ['pfri-zavrsni', 'Oba sažetka trebaju biti jasno naslovljena. Svaki sažetak smije imati najviše 150 riječi.'],
    ['pmf-biologija-graduate', 'Sažetak treba biti jasno naslovljen. Hrvatski sažetak smije imati najviše 200 riječi.'],
    ['efzg-diplomski', 'Oba sažetka trebaju biti jasno naslovljena.'],
  ])('%s: %s', async (id, expected) => {
    expect((await advice(id)).abstract).toBe(expected);
  });

  it('različite granice imenuju svaki jezik', async () => {
    const { abstractAdvice } = await import('../src/scoring/evaluate/front-matter-advice');
    expect(abstractAdvice(250, 201, true, 'x')).toBe('Oba sažetka trebaju biti jasno naslovljena. Hrvatski sažetak smije imati najviše 250 riječi, a engleski najviše 201 riječ.');
    expect(abstractAdvice(null, 300, true, 'x')).toBe('Oba sažetka trebaju biti jasno naslovljena. Engleski sažetak smije imati najviše 300 riječi.');
  });

  it('zaseban dokument nakon obrane spominje se samo na Pravnom fakultetu', async () => {
    const pravo = await advice('pravo-socijalni-rad-zavrsni');
    expect(pravo.abstract).toBe('Oba sažetka trebaju biti jasno naslovljena. Hrvatski sažetak smije imati najviše 200 riječi. '
      + 'Zahtjevi zasebnog Word dokumenta nakon obrane prikazuju se u kartici Spremnost za predaju kad odabereš fazu nakon obrane.');
    expect(pravo.keywords).toMatch(SEPARATE);
    expect((await advice('pravos-zavrsni')).keywords).not.toMatch(SEPARATE);
  });

  it('nijedan profil ne dobiva tuđi broj ni tuđi postupak', async () => {
    let abstracts = 0, keywords = 0;
    const bad: string[] = [];
    for (const { id } of VERIFIED_PROFILE_REGISTRY) {
      const a = await advice(id);
      if (a.abstract) { abstracts++; if (foreign(a.abstract, a.profile).length) bad.push(`${id}: broj`); }
      if (a.keywords) keywords++;
      if (!id.startsWith('pravo-') && [a.abstract, a.keywords].some((t) => t && SEPARATE.test(t))) bad.push(`${id}: postupak`);
    }
    expect(bad).toEqual([]);
    expect(abstracts).toBeGreaterThan(100);
    expect(keywords).toBeGreaterThan(100);
  }, 120_000);

  it('negativna kontrola: stari fiksni broj pada', async () => {
    const { profile } = await advice('unin-tehnicki-zavrsni');
    expect(foreign('Za završni rad hrvatski sažetak ima najviše 200 riječi.', profile)).toEqual([200]);
  });
});
