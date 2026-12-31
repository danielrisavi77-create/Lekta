# Stanje Lekte

> GENERIRANO (`npm run stanje`, scripts/stanje.mts). Ne uredjuj rucno: `tests/release-tag.test.ts`
> obara build kad datoteka ne odgovara izvorima.

## Verzija

- package.json: `2.2.2`. Oznaku izdanja `vX.Y.Z` stavlja `.github/workflows/release-tag.yml`
  na zeleni master koji mijenja jezgru ili pakete pravila; ovo je njezin pod, ne zadnji tag.

## Profili

- Registriranih profila: 2194 (`data/profiles/verified-profiles.json`).
- Jedinica s barem jednim profilom: 1057.
- Ustanova (naslovnica, `data/coverage/site-stats.json`): 43.

| Status | Profila |
| --- | --- |
| partial | 2156 |
| research | 2 |
| verified | 36 |

## Provjere i fixeri

- Provjera (jedinstveni `check.id`, `src/scoring/check-id-registry.ts`): 79.
- Fixera (`FIXER_IDS`, `src/repair/apply-fixers.ts`): 31.

## Gate

- Tri razine gatea (dok radis, prije commita, prije spajanja) propisuje `CLAUDE.md`, odjeljak
  "Gate: tri razine, svaka jednom".
- Oznaka izdanja ide samo na commit kojem je `check` zelen; ishod i vrijeme zadnjeg gatea su na
  check-runovima commita pod zadnjim tagom, ne u ovoj datoteci (determinizam).
