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
});
