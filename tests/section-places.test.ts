/** Strana umetanja obveznog dijela dolazi iz profila (B7): analiza, isporuka popravka, podaci i shema. */
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { analyzeRequiredSectionsStructure, type SectionPlaces } from '../src/analysis/required-sections-structure';
import { VERIFIED_PROFILES_WITH_DRAFTS } from '../src/profiles/drafts-runtime';
import { ensureRepairMapHeavy, sectionInsertRules } from '../src/profiles/profile-runtime-maps';
import { validateProfiles } from '../src/profiles/profile-validator';
import { applyFixers, type FixerRequest } from '../src/repair/apply-fixers';
import { buildDocx } from './helpers/docx-builder';
import { FPZG_PLACES, FPZG_SHAPE, profileSections, sectionPlaceProblems } from './helpers/section-places';
import { visibleParagraphs } from './helpers/visible-text-contract';
import { documentXmlOf } from './helpers/heading-enumeration';

const T = 'Izmisljeno tijelo odlomka koje je dovoljno dugo da ga ni analiza ni popravak ne procitaju kao naslov, uz zavrsnu tocku na kraju.';
const CORE = ['Izmisljeni rad', 'Uvod', T, 'Zaključak', T, 'Literatura', 'Anic, A. (2020). Izmisljena knjiga. Zagreb.'];

/** Analiza, umetanje svega sto se nudi, drugi prolaz i ponovna analiza. Vraca tekst rada poslije. */
async function delivered(texts: string[], profile: Record<string, unknown>, profileId: string) {
  const analyze = (bytes: Uint8Array) => analyzeFixture(new File([Uint8Array.from(bytes)], 'rad.docx'), { profileId, profile });
  const missing = async (bytes: Uint8Array) => (await analyze(bytes)).details.requiredSectionsStructure.candidates.filter((c: { present: boolean }) => !c.present);
  const bytes = buildDocx({ paragraphs: texts.map((text) => ({ text, ...(text.length < 30 && text !== 'Izmisljeni rad' ? { styleId: 'Heading1' } : {}) })) });
  const all = await missing(bytes);
  const sections = all.filter((c: { insertionAnchor?: unknown }) => c.insertionAnchor)
    .map(({ id, kind, label, insertionAnchor, headingLevel, numbered }: Record<string, unknown>) => ({ id, kind, label, insertionAnchor, headingLevel, numbered, confirmed: true }));
  const withheld = all.filter((c: { insertionAnchor?: unknown }) => !c.insertionAnchor).map((c: { label: string }) => c.label);
  if (!sections.length) return { after: texts, withheld };
  const request = { ruleId: 'required-section-rules', fixerId: 'required-section-fixer', params: { version: 1, sections } } as unknown as FixerRequest;
  const first = await applyFixers(bytes, [request]);
  expect(first.integrityFailure ?? null).toBeNull();
  expect(first.changelog).toHaveLength(1);
  const second = await applyFixers(first.docxBytes, [request]);
  expect(second.changelog).toEqual([]);
  expect(second.docxBytes).toBe(first.docxBytes);
  expect((await missing(first.docxBytes)).map((c: { label: string }) => c.label).filter((l: string) => !withheld.includes(l))).toEqual([]);
  return { after: visibleParagraphs(await documentXmlOf(first.docxBytes)), withheld };
}

describe('Strana umetanja obveznog dijela', () => {
  beforeAll(() => ensureRepairMapHeavy());

  it('susjed vrijedi samo na istoj strani, a bez dokaza se ne nudi nista', () => expect(sectionPlaceProblems(analyzeRequiredSectionsStructure)).toEqual([]));

  it('vise dijelova na kraju ostaje u redu profila, a izjava ide ispred uvoda', async () => {
    const id = 'fpzg-politologija-diplomski';
    const profile = { ...resolveProfile(id), requiredSections: profileSections(FPZG_SHAPE), sectionPlaces: FPZG_PLACES };
    const back = ['Prilozi', 'Sažetak', 'Ključne riječi', 'Abstract', 'Keywords'];
    expect(await delivered(CORE, profile, id)).toEqual({ after: ['Izmisljeni rad', 'Izjava o autorstvu', ...CORE.slice(1), ...back], withheld: [] });
    // Prilozi vec postoje: sazeci idu iza cijelog odjeljka.
    expect(await delivered([...CORE, 'Prilozi', T], profile, id)).toEqual({ after: ['Izmisljeni rad', 'Izjava o autorstvu', ...CORE.slice(1), 'Prilozi', T, ...back.slice(1)], withheld: [] });
    // Izjava sprijeda i dio na kraju: novi dio popunjava red na kraju.
    expect((await delivered(['Izjava o autorstvu', T, ...CORE.slice(1), 'Prilozi', T, 'Sažetak', T, 'Abstract', T], profile, id)).after.slice(-6))
      .toEqual(['Sažetak', T, 'Ključne riječi', 'Abstract', T, 'Keywords']);
  });

  it.each<[string, string[], string[]]>([
    ['ffzg-arheologija-graduate', ['Sazetak i kljucne rijeci', 'Abstract and key words'], ['Popis slika']],
    ['ffzg-povijest-umjetnosti-diplomski', ['Prilozi', 'Summary'], []],
    ['ffzg-sociologija-diplomski', ['Sazetak'], []],
    ['unizd-tko-diplomski', [], ['Sažetak']],
  ])('%s: dio ide na stranu koju trazi izvor', async (id, atEnd, withheld) => {
    expect(await delivered(CORE, { ...resolveProfile(id), ...sectionInsertRules(id) }, id)).toEqual({ after: [...CORE, ...atEnd], withheld });
  });

  // Upute FPZG, str. 9: "8. Popis literature", "9. Prilozi (ako postoje)", "10. Sažetak i ključne riječi"; str. 19: "Na samom
  // kraju rada potrebno je napisati njegov sažetak". Profil te dijelove drzi pod kljucevima `abstract` i `keywords`.
  it.each([
    'politologija-zavrsni', 'politologija-diplomski', 'novinarstvo-zavrsni-tekst', 'novinarstvo-diplomski', 'nacionalna-sigurnost-diplomski',
    'specijalisticki-odnosi-s-javnoscu', 'specijalisticki-prilagodba-eu', 'specijalisticki-sigurnosna-politika-rh',
    'specijalisticki-vanjska-politika-diplomacija', 'mes-master-thesis',
  ])('fpzg-%s: sazetak i kljucne rijeci idu na kraj rada, iza literature i priloga', async (name) => {
    const id = `fpzg-${name}`;
    const profile = { ...resolveProfile(id), ...sectionInsertRules(id) };
    const back = ['sažetak / abstract', 'ključne riječi / keywords'];
    expect(await delivered(CORE, profile, id)).toEqual({ after: [...CORE, ...back], withheld: [] });
    const appended = [...CORE, 'Prilozi', T];
    expect(await delivered(appended, profile, id)).toEqual({ after: [...appended, ...back], withheld: [] });
    // Rad koji dijelove vec ima, sprijeda ili na kraju, ne dobiva ponudu.
    const own = ['Sažetak', T, 'Ključne riječi', T];
    for (const texts of [[...CORE, ...own], ['Izmisljeni rad', ...own, ...CORE.slice(1)]]) expect(await delivered(texts, profile, id)).toEqual({ after: texts, withheld: [] });
    // Negativna kontrola: isti profil bez zapisa o mjestu i dalje umece ispred uvoda.
    expect((await delivered(CORE, { ...profile, sectionPlaces: undefined }, id)).after).toEqual(['Izmisljeni rad', ...back, ...CORE.slice(1)]);
  });

  it('FPZG profil bez zapisa o mjestu ostaje kako je bio', async () => {
    const id = 'fpzg-doktorski-politologija';
    expect(sectionInsertRules(id).sectionPlaces).toBeUndefined();
    expect((await delivered(CORE, { ...resolveProfile(id), ...sectionInsertRules(id) }, id)).after).toEqual(['Izmisljeni rad', 'sažetak / abstract', 'ključne riječi / keywords', ...CORE.slice(1)]);
  });

  it('svaki zapis o mjestu dokazuje citat istog pravila', () => {
    const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const stems: Record<string, string> = { 'summary-hr': 'saz|summary', abstract: 'abstract|summary|stranom jeziku', 'keywords-hr': 'kljucn', 'keywords-en': 'key words', 'figure-list': 'popis slik', 'abbreviation-list': 'popis kratic' };
    // Profil smije hrvatski dio drzati pod engleskim kljucem ("sažetak / abstract"); tada ga dokazuje i hrvatski naziv.
    const shared: Record<string, [key: string, term: string, stem: string]> = { abstract: ['abstract', 'sazetak', 'saz'], 'keywords-en': ['keywords', 'kljucne rijeci', 'kljucn'] };
    const stemOf = (entries: typeof VERIFIED_PROFILES_WITH_DRAFTS[number]['ruleEntries'], kind: string) => {
      const [key, term, stem] = shared[kind] ?? [];
      const sections = (entries ?? []).filter((e) => e.checkId === 'required-sections').flatMap((e) => e.value as Array<{ key: string; terms?: string[] }>);
      return [stems[kind] ?? '$^', ...(stem && sections.some((s) => s.key === key && s.terms?.includes(term!)) ? [stem] : [])].join('|');
    };
    const problems: string[] = [];
    let checked = 0;
    for (const profile of VERIFIED_PROFILES_WITH_DRAFTS) for (const entry of profile.ruleEntries ?? []) {
      const place = entry.checkId === 'required-section-rules' ? (entry.value as { place?: SectionPlaces }).place : undefined;
      for (const [kind, where] of Object.entries(place ?? {})) {
        checked += 1;
        const quote = fold(entry.quote ?? '');
        const at = [...quote.matchAll(new RegExp(stemOf(profile.ruleEntries, kind), 'g'))].map((m) => m.index);
        const refs = quote.lastIndexOf('literatur');
        const stated = /na (?:samom )?kraju rada/.exec(quote)?.index ?? -1;
        const proven = where === 'end'
          ? at.some((i) => (stated >= 0 && i > stated) || (stated < 0 && refs >= 0 && i > refs))
          : at.some((i) => i > quote.indexOf('zakljuc') && quote.includes('zakljuc') && i < refs);
        if (!proven) problems.push(`${profile.id}: ${kind} ${where}`);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(52);
    expect(problems).toEqual([]);
  });

  it('shema odbija nepoznat dio, nepoznato mjesto i prazan zapis', () => {
    const errors = (place: unknown) => validateProfiles([{ id: 'p', ruleEntries: [{ ruleId: 'r', checkId: 'required-section-rules', value: { place } }] }] as never).length;
    expect([{ 'summary-hr': 'end' }, { 'figure-list': 'before-references' }].map(errors)).toEqual([0, 0]);
    expect([{ 'summary-hr': 'kraj' }, { sazetak: 'end' }, { toString: 'end' }, {}, 'end', null, ['end']].map(errors)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });
});
