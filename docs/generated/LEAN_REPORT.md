# Lean izvjestaj (T56)

Generira `npm run lean:report`; ne uredjuj rucno. Mjerenje, ne ciscenje: nista od navedenog nije obrisano,
a knip na ovom repozitoriju ima i lazne pozitive (npr. HTML ulazi i skripte koje se zovu izvan package.json).
Ratchet: `docs/generated/lean-baseline.json`, gard `tests/lean-ratchet.test.ts` (brojevi ne smiju rasti).

| Metrika | Izmjereno | Baseline |
|---|---:|---:|
| knip: neiskoristene datoteke | 173 | 173 |
| knip: neiskoristeni exporti | 182 | 182 |
| knip: neiskoristeni tipovi i clanovi | 339 | 339 |
| knip: neiskoristene ovisnosti (dependencies + devDependencies) | 7 | 7 |
| knip: koristene a nenavedene ovisnosti | 0 | 0 |
| knip: nerazrijeseni importi | 0 | 0 |
| jscpd: duplicirani retci | 3446 | 3446 |
| jscpd: klonovi | 340 | 340 |

Duplicirano: 2.19 % od 157111 redaka (informativno, nije u ratchetu).

## Top 10 datoteka po knip nalazima (exporti, tipovi, ovisnosti)

1. `src/core/index.ts` (21)
2. `src/admin/admin-types.ts` (20)
3. `src/integration/academic-suite-contracts.ts` (20)
4. `src/ui/repair-panel.ts` (19)
5. `src/verification/completion-ledger.ts` (17)
6. `src/profiles/profile-schema.ts` (13)
7. `src/ui/results/visual-result-model.ts` (9)
8. `package.json` (7)
9. `scripts/laya/contracts-v2.ts` (7)
10. `scripts/lib/csp-headers.mjs` (7)

## Top 10 datoteka po dupliciranim retcima (jscpd)

1. `repair/apply-fixers.test.ts` (426)
2. `gen-private-batch2.mjs` (227)
3. `tools/citation.ts` (162)
4. `gen-small-unis.mjs` (156)
5. `repair/xml-patch.ts` (147)
6. `repair/paragraph-cleanup.test.ts` (136)
7. `generate-competitor-pages.mjs` (118)
8. `generate-title-page-tools.mjs` (117)
9. `session/indexeddb-document-session-store.ts` (114)
10. `migrate-required-sections.mjs` (109)
