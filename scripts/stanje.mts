// scripts/stanje.mts
//
// L4 (DAN-1627): generirani `docs/STANJE.md`, jedna stranica s brojkama koje vlasnik i Ductura
// citaju bez pokretanja aplikacije: verzija, profili, provjere, fixeri i gate koji pusta izdanje.
//
// DETERMINIZAM. U datoteku ne ide ni datum ni commit: test `tests/release-tag.test.ts` regenerira je u
// memoriji i trazi bit-identicnost s commitanom, pa bi svaki vremenski pecat obarao provjeru na
// svakom commitu. Koji je commit i kada prosao gate pise na oznaci izdanja (git tag `vX.Y.Z`,
// `.github/workflows/release-tag.yml`), ne ovdje.
//
// IZVORI (svaki broj ima tocno jedan):
//   - verzija:   package.json `version` (pod za oznaku izdanja, scripts/release-tag.mjs);
//   - profili:   data/profiles/verified-profiles.json (duljina i raspodjela po `status`);
//   - ustanove:  data/coverage/site-stats.json `institutions` (isti broj koji tvrdi naslovnica);
//   - provjere:  CHECK_ID_BY_TITLE preko allCheckIds() (identitet provjere je check.id);
//   - fixeri:    FIXER_IDS iz src/repair/apply-fixers.ts.
//
// Uporaba: `npm run stanje` zapisuje docs/STANJE.md. Kad test padne, pokreni to i commitaj izlaz
// u istom commitu kao promjenu izvora.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStanje, renderStanje, STANJE_PATH } from '../tests/helpers/stanje';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
writeFileSync(join(root, STANJE_PATH), renderStanje(buildStanje()));
console.log(`zapisano ${STANJE_PATH}`);
