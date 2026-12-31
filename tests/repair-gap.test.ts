// @vitest-environment node
/**
 * Gard za klasifikaciju "zasto profil nema profilnu repair opciju" (P2-4 u
 * docs/PLAN_POTPUNA_POKRIVENOST.md).
 *
 * Audit je prijavio 34 takva profila, mjerenje 40. Oba broja spajaju cetiri razlicite pojave s
 * cetiri razlicita ishoda, od kojih dvije uopce nisu kvar. Test cuva bas tu podjelu, jer zbirna
 * brojka vodi na krivi posao: izgleda kao "fali 40 fixera", a fali pet podatkovnih prijevoda.
 */
import { describe, it, expect } from 'vitest';
import {
  classifyRepairGap,
  buildRepairGapReport,
  PROFILE_REPAIR_CHECK_IDS,
  NOT_REPAIRABLE_CHECK_IDS,
  ASSISTED_GATES,
} from '../src/programs/repair-gap';
import baked from '../docs/generated/repair-gap.json';

describe('klasifikacija: cetiri razlicite pojave', () => {
  it('bez bodovanih pravila je POSLJEDICA, ne zaseban kvar', () => {
    expect(classifyRepairGap({ profileId: 'x', scoredCheckIds: [], rules: {} }).kind).toBe('no-scored-rules');
  });

  /**
   * Najvazniji slucaj: profil nosi gate-podatak asistiranog fixera, pa se popravak korisniku
   * NUDI iako ga profilni brojac ne vidi. To je rupa u mjerenju, a ne u proizvodu, i ne smije se
   * planirati kao "fali fixer".
   */
  it('gate-podatak asistiranog fixera znaci da se popravak ipak nudi', () => {
    const toc = classifyRepairGap({ profileId: 'geof', scoredCheckIds: ['toc'], rules: { requireToc: true } });
    expect(toc.kind).toBe('assisted-profile-gated');
    expect(toc.gates).toEqual(['requireToc']);

    const heading = classifyRepairGap({
      profileId: 'gradri',
      scoredCheckIds: ['heading-rules'],
      rules: { headingRules: { maxLevel: 3 } },
    });
    expect(heading.kind).toBe('assisted-profile-gated');
  });

  it('requireToc mora biti tocno true, ne bilo kakva istinita vrijednost', () => {
    const row = classifyRepairGap({ profileId: 'x', scoredCheckIds: ['toc'], rules: { requireToc: 'da' } });
    expect(row.gates).toEqual([]);
  });

  it('opseg rada i citatni stil su ISPRAVNA nula, ne propust', () => {
    expect(classifyRepairGap({ profileId: 'x', scoredCheckIds: ['page-count'], rules: {} }).kind).toBe(
      'not-repairable-by-nature',
    );
    expect(classifyRepairGap({ profileId: 'y', scoredCheckIds: ['citation-style'], rules: {} }).kind).toBe(
      'not-repairable-by-nature',
    );
  });

  /**
   * `required-sections` je slobodan popis naziva; `required-section-fixer` treba kanonske kljuceve
   * (`required-section-rules`). Rjesenje je podatkovno, ne kodno - zato zaseban ishod.
   */
  it('pravilo u neupotrebljivom obliku je podatkovni posao', () => {
    expect(classifyRepairGap({ profileId: 'umas', scoredCheckIds: ['required-sections'], rules: {} }).kind).toBe(
      'rule-shape-unusable',
    );
  });

  it('gate nadjacava "neispravljivo" kad profil ima oboje', () => {
    // vsite ima i page-count i toc: popravak sadrzaja se nudi, pa profil nije "neispravljiv".
    const row = classifyRepairGap({
      profileId: 'vsite',
      scoredCheckIds: ['page-count', 'toc'],
      rules: { requireToc: true },
    });
    expect(row.kind).toBe('assisted-profile-gated');
  });

  it('zbroj po vrstama pokriva sve retke', () => {
    const report = buildRepairGapReport([
      { profileId: 'a', scoredCheckIds: [], rules: {} },
      { profileId: 'b', scoredCheckIds: ['page-count'], rules: {} },
    ]);
    const { total, ...kinds } = report.summary;
    expect(Object.values(kinds).reduce((n, v) => n + v, 0)).toBe(total);
  });
});

describe('commitani izvjestaj', () => {
  it('drift: commitani === svjezi izracun nad istim ulazima (inace: npm run repair-gap)', () => {
    const fresh = buildRepairGapReport(
      baked.rows.map((r) => ({
        profileId: r.profileId,
        scoredCheckIds: r.scoredCheckIds,
        rules: Object.fromEntries(r.gates.map((g) => [g, g === 'requireToc' ? true : {}])),
      })),
    );
    expect(fresh.summary).toEqual(baked.summary);
  });

  /**
   * Zatecena podjela (2026-08-19). Brojke smiju pasti kad se posao odradi, ali ne smiju se tiho
   * promijeniti: 24 su posljedica P2-2/P2-3, a dodatnih 16 profila bez bodovanih pravila su
   * agromed-zavrsni, efri-specijalisticki, ffzg-svedski-zavrsni, geoteh-diplomski, geoteh-doktorski, geoteh-zavrsni, hig-zavrsni, medri-doktorski, medri-sanitarno-diplomski, mefst-doktorski, mefst-tribe-doktorski, mvi-diplomski, mvi-prijediplomski, pmf-biologija-zavrsni, pmf-geologija-zavrsni, vef-specijalisticki. Ostalih 6 je rupa u mjerenju, 5 je ispravna nula, a stvarni
   * P2-4 backlog je pet podatkovnih prijevoda.
   */
  /*
   * 2026-12-09, integracija profila (val 1 do 3): snimka 56 -> 50 (master -> grana). Nijedan profil
   * s mastera nije presao u losiju klasu. Iz no-scored-rules (40) je po odluci vlasnika 2026-12-09
   * (boduj nacrte vala 1) 16 profila izaslo iz izvjestaja jer su im bodovane formatne osi sada
   * popravljive, a 3 su presla u drugu klasu (adu-kazalisna-rezija-diplomski i
   * alu-novi-mediji-diplomski u not-repairable-by-nature, unidu-elektro-zavrsni u
   * assisted-profile-gated). Od 77 novih profila u izvjestaju je 10: 7 no-scored-rules (ebus x2,
   * fer, pfri, pravos-radno-pravo, ufri, vevu-fizioterapija), 1 assisted-profile-gated
   * (unidu-fepr), 1 not-repairable-by-nature (uaos-odnosi-s-javnoscu), 1 rule-shape-unusable
   * (ffri-pedagogija). Medusnimka 124 bila je artefakt bodovanih formatnih unosa bez autoFixable i
   * fixerId; uzrok je popravljen u nacrtima. Jednakost ostaje.
   */
  // DAN-6, 13. 12. 2026. Četiri profila ostaju bez posljednjeg globalnog prijedloga.
  // ARH ima različite formate knjižica. Otisci triju snimaka UNIZD-a razlikuju se od registra.
  it('zatecena podjela ostaje vidljiva', () => {
    // 2026-12-24: dva TVZ profila (samo savjet o opsegu) nemaju bodovanih pravila: ukupno 54 -> 56, bez pravila 29 -> 31.
    // 2026-12-26: nacrt efst-doktorski nema bodovanih pravila: ukupno 56 -> 57, bez pravila 31 -> 32.
    // 2026-12-27: alu-zavrsni ima bodovana pravila bez popravka (opseg, dijelovi, jezik kljucnih rijeci): ukupno 57 -> 58, rule-shape-unusable 9 -> 10.
    expect(baked.summary.total).toBe(58);
    // 2026-12-20: potpis nacrta pravila pisanja (docs/decisions/2026-12-20-potpis-nacrta-pravila-pisanja.md)
    // dao je bodovana pravila za jos jedan profil bez bodovanih osi; podjela se pomaknula 31/9/8/6 -> 30/10/7/7, a potpis obvezujucih pravila (isti dan) -> 29/10/7/8.
    expect(baked.summary['no-scored-rules']).toBe(32);
    expect(baked.summary['assisted-profile-gated']).toBe(10);
    // 2026-12-24: fpzg-novinarstvo-zavrsni-av dobio je bibliography-rules, pa je presao iz not-repairable-by-nature (7 -> 6) u rule-shape-unusable (8 -> 9).
    expect(baked.summary['not-repairable-by-nature']).toBe(6);
    expect(baked.summary['rule-shape-unusable']).toBe(10);
  });

  it('nakon povlačenja preporuka zadržava točan razlog za svaku od četiri promjene', () => {
    expect(baked.rows.find((row) => row.profileId === 'arh-diplomski')).toEqual({
      profileId: 'arh-diplomski', kind: 'assisted-profile-gated', scoredCheckIds: ['toc'], gates: ['requireToc'],
    });
    for (const profileId of ['unizd-filozofija-diplomski', 'unizd-filozofija-zavrsni', 'unizd-talijanistika-diplomski']) {
      expect(baked.rows.find((row) => row.profileId === profileId)).toEqual({
        profileId, kind: 'no-scored-rules', scoredCheckIds: [], gates: [],
      });
    }
  });

  it('profilna grana pokriva tocno sest osi, i to se ne smije tiho prosiriti', () => {
    expect([...PROFILE_REPAIR_CHECK_IDS].sort()).toEqual([
      'font',
      'font-size',
      'justify',
      'line-spacing',
      'margins',
      'paper-size',
    ]);
    expect(NOT_REPAIRABLE_CHECK_IDS.has('page-count')).toBe(true);
    expect(Object.keys(ASSISTED_GATES)).toHaveLength(3);
  });
});
