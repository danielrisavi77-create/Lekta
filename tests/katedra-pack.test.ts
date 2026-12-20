// @vitest-environment node
/**
 * Drift + korektnost katedra-pack.json (izvoz za sestrinski proizvod Katedra).
 *
 * Vidi CLAUDE.md "Lekta nikad ne generira niti ne prepravlja sadrzaj rada": ovo je
 * jednosmjeran, cisto informativan izvoz (Lekta -> Katedra), racunat cistom funkcijom
 * (src/integrations/katedra-pack.ts) da generator (scripts/generate-katedra-pack.mts) i
 * ovaj test ne dupliciraju logiku. Ako padne: `npm run pack:katedra` pa commit.
 */
import { describe, it, expect } from 'vitest';

import committedPack from '../dist-packs/katedra-pack.json';
import statusLabels from '../data/profiles/profile-status.json';
import { VERIFIED_PROFILES_WITH_DRAFTS } from '../src/profiles/drafts-runtime';
import { ZAGREB_CATALOG } from '../src/catalog/catalog-loader';
import { buildKatedraPack, KATEDRA_PACK_SCHEMA_VERSION } from '../src/integrations/katedra-pack';

describe('katedra-pack: drift + korektnost', () => {
  it('commitani dist-packs/katedra-pack.json === svjezi izracun (drift guard)', () => {
    const fresh = buildKatedraPack(VERIFIED_PROFILES_WITH_DRAFTS, ZAGREB_CATALOG, statusLabels);
    expect(committedPack).toEqual(fresh);
  });

  it('sadrzi samo verified/partial profile, nikad research/generic', () => {
    expect(committedPack.profiles.length).toBeGreaterThan(0);
    for (const p of committedPack.profiles) {
      expect(['verified', 'partial']).toContain(p.status);
    }
  });

  it('svaki profil u packu pripada nekoj jedinici u units indeksu', () => {
    const unitIds = new Set(committedPack.units.map((u) => u.id));
    for (const p of committedPack.profiles) {
      expect(unitIds.has(p.unitId)).toBe(true);
    }
  });

  it('meta.schemaVersion je stabilna, versionirana vrijednost', () => {
    expect(committedPack.meta.schemaVersion).toBe(KATEDRA_PACK_SCHEMA_VERSION);
  });

  it('pack nikad ne nosi tekst dokumenta ili sadrzaj rada, samo profil-metapodatke', () => {
    const json = JSON.stringify(committedPack);
    expect(json).not.toMatch(/paragraphs|documentText|fileContent/i);
  });

  it('izgled stranice: margine, poravnanje i shema brojeva prenose se samo kad ih pravila nose', () => {
    const base = { unitId: 'x', profileLabel: 'X', status: 'verified', workTypes: ['graduate'] };
    const profiles = [
      { ...base, id: 'puni', rules: { margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 3.5 }, justify: true, checkPageNumberScheme: true, checkPageNumberStartAtIntro: true } },
      { ...base, id: 'od-uvoda', rules: { checkPageNumberStartAtIntro: true, checkPageNumberScheme: false } },
      { ...base, id: 'djelomicno', rules: { margins: { top: 2.5, left: 3 }, justify: false } },
    ] as unknown as Parameters<typeof buildKatedraPack>[0];
    const pack = buildKatedraPack(profiles, [], {});
    const byId = new Map(pack.profiles.map((p) => [p.id, p]));
    expect(byId.get('puni')).toMatchObject({ margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 3.5 }, justify: true, pageNumbering: 'rimski-pa-arapski' });
    expect(byId.get('od-uvoda')?.pageNumbering).toBe('od-uvoda');
    // Negativna kontrola: djelomicne margine i justify false ne postaju podatak.
    expect(byId.get('djelomicno')).not.toHaveProperty('margins');
    expect(byId.get('djelomicno')).not.toHaveProperty('justify');
    expect(byId.get('djelomicno')).not.toHaveProperty('pageNumbering');
  });

  it('naslovnica i fusnote: obvezni retci, raspored, mentor i velicina fusnote', () => {
    const base = { unitId: 'x', profileLabel: 'X', status: 'verified', workTypes: ['graduate'] };
    const profiles = [
      { ...base, id: 'pravo', rules: { footnoteSize: [10], titleMentorRequired: true, titlePageTypography: 'social-work', titlePageRequirements: [{ label: 'Sveučilište u Zagrebu' }, { label: 'Studijski centar socijalnog rada' }, { label: 'Zagreb i godina' }] } },
      { ...base, id: 'bez', rules: { footnoteSize: '10', titleMentorRequired: false, titlePageRequirements: [] } },
    ] as unknown as Parameters<typeof buildKatedraPack>[0];
    const byId = new Map(buildKatedraPack(profiles, [], {}).profiles.map((p) => [p.id, p]));
    expect(byId.get('pravo')).toMatchObject({ footnoteSize: 10, titlePage: { lines: ['Sveučilište u Zagrebu', 'Studijski centar socijalnog rada'], typography: 'social-work', mentorRequired: true } });
    // Negativna kontrola: tekstualna velicina, mentor false i prazni zahtjevi ne postaju podatak.
    expect(byId.get('bez')).not.toHaveProperty('footnoteSize');
    expect(byId.get('bez')).not.toHaveProperty('titlePage');
  });

  it('pravila za pisanje: kljucne rijeci, sazetak, naslovi, citat, prikazi i natpisi prenose se samo kad ih profil navodi', () => {
    const base = { unitId: 'x', profileLabel: 'X', status: 'verified', workTypes: ['graduate'] };
    const profiles = [
      { ...base, id: 'puno', rules: { keywordMin: 3, keywordMax: 5, abstractMaxWordsHr: 300, abstractMaxWordsEn: 300, requireBilingualAbstracts: true, maxDecimalLevels: 4, quoteLocatorRequired: true, accessDate: true, requireElementSources: true, documentLanguage: 'en', legalFootnoteProfile: true, wordCountMode: 'fpzg-main-plus-footnotes', elementCaptionRules: { captionPosition: { table: 'above', figure: 'below' } } } },
      { ...base, id: 'naslovi', rules: { headingRules: { maxLevel: 3 }, abstractMaxWords: 1000 } },
      { ...base, id: 'bez', rules: { keywordMin: 0, abstractMaxWordsEn: null, quoteLocatorRequired: false, elementCaptionRules: { captionPosition: { table: 'iznad' } }, documentLanguage: '' } },
    ] as unknown as Parameters<typeof buildKatedraPack>[0];
    const byId = new Map(buildKatedraPack(profiles, [], {}).profiles.map((p) => [p.id, p]));
    expect(byId.get('puno')?.writing).toEqual({
      keywords: { min: 3, max: 5 }, abstractMaxWords: { hr: 300, en: 300 }, bilingualAbstract: true, headingMaxLevel: 4, quoteLocator: true,
      accessDate: true, displaySources: true, language: 'en', legalFootnotes: true, footnotesInWordCount: true, captions: { table: 'above', figure: 'below' },
    });
    expect(byId.get('naslovi')?.writing).toEqual({ abstractMaxWords: { hr: 1000 }, headingMaxLevel: 3 });
    // Negativna kontrola: nula, null, false, nepoznat polozaj i prazan jezik ne postaju pravilo.
    expect(byId.get('bez')).not.toHaveProperty('writing');
  });

  it('paket nosi slozena pravila: potpisani ruleEntry ulazi, nacrt ne (2026-12-19)', () => {
    const base = { unitId: 'x', profileLabel: 'X', status: 'verified', workTypes: ['graduate'], rules: { wordMin: 1000 } };
    const profiles = [
      { ...base, id: 'potpisano', ruleEntries: [{ ruleId: 'a', checkId: 'char-count', value: { min: 45000, max: 72000 }, status: 'verified' }, { ruleId: 'b', checkId: 'keywords', value: { min: 3, max: 5 }, status: 'verified' }] },
      { ...base, id: 'nacrt', ruleEntries: [{ ruleId: 'a', checkId: 'char-count', value: { min: 45000, max: 72000 }, status: 'draft' }, { ruleId: 'b', checkId: 'keywords', value: { min: 3, max: 5 }, status: 'draft' }] },
    ] as unknown as Parameters<typeof buildKatedraPack>[0];
    const byId = new Map(buildKatedraPack(profiles, [], {}).profiles.map((p) => [p.id, p]));
    expect(byId.get('potpisano')).toMatchObject({ wordMin: 1000, charMin: 45000, charMax: 72000, writing: { keywords: { min: 3, max: 5 } } });
    // Negativna kontrola: nacrt ne smije doci do Katedre prije potpisa.
    expect(byId.get('nacrt')).toMatchObject({ wordMin: 1000 });
    expect(byId.get('nacrt')).not.toHaveProperty('charMin');
    expect(byId.get('nacrt')).not.toHaveProperty('writing');
  });

  it('citat u paketu je jedan stil ili nista, nikad popis (forenzika-diplomski, 2026-12-19)', () => {
    const base = { unitId: 'x', profileLabel: 'X', status: 'verified', workTypes: ['graduate'] };
    const profiles = [
      { ...base, id: 'popis', rules: { recommendedCitation: ['apa', 'vancouver'] } },
      { ...base, id: 'jedan', rules: { recommendedCitation: 'apa7' } },
    ] as unknown as Parameters<typeof buildKatedraPack>[0];
    const byId = new Map(buildKatedraPack(profiles, [], {}).profiles.map((p) => [p.id, p]));
    expect(byId.get('popis')).not.toHaveProperty('citation');
    // Negativna kontrola: jedan stil prolazi.
    expect(byId.get('jedan')).toMatchObject({ citation: 'apa7' });
  });

  it('nacrti idu u odvojen sloj draft, samo za ono sto potpisani sloj nema (2026-12-20)', () => {
    const base = { unitId: 'x', profileLabel: 'X', status: 'verified', workTypes: ['graduate'], rules: { wordMin: 1000 } };
    const profiles = [{ ...base, id: 'p', ruleEntries: [
      { ruleId: 'a', checkId: 'keywords', value: { min: 3, max: 5 }, status: 'draft' },
      { ruleId: 'b', checkId: 'char-count', value: { min: 45000 }, status: 'draft' },
      { ruleId: 'c', checkId: 'citation-style', value: 'apa7', status: 'draft' },
      { ruleId: 'd', checkId: 'access-date', value: true, status: 'verified' },
    ] }] as unknown as Parameters<typeof buildKatedraPack>[0];
    const p = buildKatedraPack(profiles, [], {}).profiles[0] as unknown as Record<string, any>;
    expect(p.citation).toBeUndefined();
    expect(p.writing).toEqual({ accessDate: true });
    // Opseg vec postoji u potpisanom sloju (wordMin), pa nacrt znakova ne ide; kljucne rijeci i stil idu.
    expect(p.draft).toEqual({ citation: 'apa7', writing: { keywords: { min: 3, max: 5 } } });
    // Negativna kontrola: profil bez nacrta nema sloj draft.
    const plain = buildKatedraPack([{ ...base, id: 'q' }] as unknown as Parameters<typeof buildKatedraPack>[0], [], {}).profiles[0];
    expect(plain).not.toHaveProperty('draft');
  });
});

