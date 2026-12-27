# Stanje Lekte

> GENERIRANO (`npm run stanje`, scripts/stanje.mts). Ne uredjuj rucno: `tests/stanje.test.ts`
> obara build kad datoteka ne odgovara izvorima.

## Verzija

- package.json: `2.2.2`. Oznaku izdanja `vX.Y.Z` stavlja `.github/workflows/release-tag.yml`
  na zeleni master koji mijenja jezgru ili pakete pravila; ovo je njezin pod, ne zadnji tag.

## Profili

- Registriranih profila: 2191 (`data/profiles/verified-profiles.json`).
- Jedinica s barem jednim profilom: 1055.
- Ustanova (naslovnica, `data/coverage/site-stats.json`): 43.

| Status | Profila |
| --- | --- |
| partial | 2153 |
| research | 2 |
| verified | 36 |

## Provjere i fixeri

- Provjera (jedinstveni `check.id`, `src/scoring/check-id-registry.ts`): 79.
- Fixera (`FIXER_IDS`, `src/repair/apply-fixers.ts`): 31.

## Gate

- Svaka promjena prije commita: `npm run check` (lint, TypeScript, Edge, Vitest, build) i
  `npm run orphan-scan`.
- Oznaka izdanja ide samo na commit kojem je `check` zelen; ishod i vrijeme zadnjeg gatea su na
  check-runovima commita pod zadnjim tagom, ne u ovoj datoteci (determinizam).
