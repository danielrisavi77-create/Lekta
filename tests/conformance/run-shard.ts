/**
 * Runner jednog sharda pune conformance matrice (NIJE .test. datoteka - ne kolektira se
 * direktno). Shard datoteke su dvolinijske: import + runConformanceShard(N, TOTAL).
 * Interleaved podjela (i % TOTAL) je u conformanceShardCases; vitest paralelizira po
 * datoteci pa 8 shardova dijeli sirove i slozene slucajeve.
 *
 * Jedinica matrice je (profil, vrsta rada), ne profil: profil s vise vrsta rada dobiva
 * jedan slucaj po vrsti (vidi allConformanceCases).
 */
import { describe, it } from 'vitest';
import { VERIFIED_PROFILE_REGISTRY } from '../../src/profiles/profile-registry';
import { conformanceShardCases, expectConformanceCase, expectComposedConformance } from '../helpers/conformance';

export function runConformanceShard(shard: number, totalShards: number): void {
  const cases = conformanceShardCases(shard, totalShards);
  describe(`conformance matrica shard ${shard}/${totalShards} (${cases.length} slucajeva)`, () => {
    for (const c of cases) {
      it(c.id, () => expectConformanceCase(c), 30000);
      // Uključiti samo stvarno pridružene vrste. Profil bez vrste ostaje tehnička
      // provjera sirovog motora i nije dokaz za završni rad (PMF Geologija).
      const entry = VERIFIED_PROFILE_REGISTRY.find(p => p.id === c.profileId);
      if (c.workType && entry?.workTypes?.includes(c.workType)) {
        const actual = { ...c, workType: c.workType, id: 'primjena:' + c.id };
        it(actual.id, () => expectComposedConformance(actual), 30000);
      }
    }
  });
}
