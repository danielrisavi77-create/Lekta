# Stanje naplate i istina o cijenama (A6, DAN-1652)

Stanje na dan 2026-12-19. Ovo je evidencija zatecenog stanja, NE nova odluka o cijenama.
Cijene mijenja samo vlasnik (T23), a izvrsava se kroz `set_product_price`
(`docs/GO_LIVE_NAPLATA.md`, odjeljak 3).

## Gdje zivi istina o cijeni

| Sloj | Izvor | Uloga |
|---|---|---|
| Naplata | tablica `products` (seed `supabase/migrations/0207_monetizacija_v1.sql`) | jedina istina za iznos koji se naplacuje |
| Prikaz u pregledniku | `src/report/pricing.ts` (`WORK_TYPE_TIERS`) | zaliha za paywall kad zivi katalog nije dostupan |
| Odluka | `docs/decisions/MONETIZACIJA_V1.md`, `MONETIZACIJA_V1_ODLUKA.md` (vlasnik, 27.9.2026.) | zasto su cijene takve |

Usklađenost prikaza i kataloga cuvaju `tests/pricing-window-sync.test.ts`,
`tests/pricing-receipt.test.ts` i `tests/monetizacija-v1-migracija.test.ts`.

## Vazeci cjenik (Monetizacija V1)

| Paket | Seminarski | Zavrsni | Diplomski | Specijalisticki | Doktorski |
|---|---:|---:|---:|---:|---:|
| Repair (slot) | 3,99 € | 5,99 € | 9,99 € | 16,99 € | 24,99 € |
| Prozor slota | 7 dana | 7 dana | 14 dana | 21 dan | 30 dana |
| Final Pass | nema | 12,99 € | 19,99 € | 29,99 € | 39,99 € |

Uz to `pass_semestralni` 14,99 € (6 seminarskih slotova, 180 dana) i Expert od 29,99 €.

## Ductura i cijene

Ductura ne nosi vlastiti cjenik: naplatu u Ducturi odreduje fakultet (institucijski
dogovor), pa Ductura cijene ne implementira (vlasnik, 2026-12-20). Raspon 5,99 do 29,99 €
koji se pojavljivao u Ducturi nije cjenik i ne trazi uskladivanje s Lektom.

Lektin cjenik vrijedi samo za izravnu prodaju studentima kroz Lektu. Odluka o njemu (T23)
postaje bitna tek kad se ukljuci naplata u Lekti.

## Je li naplata ziva

Nije. Kod je vecinom gotov, ali je iskljucen:

- `supabase/functions/create-checkout` (Stripe PaymentIntent), `webhook-mor` i 402 u
  `repair-docx` uz `consume_slot_and_bind` postoje i testirani su.
- Besplatna beta: `REPAIR_FREE_MODE=true` preskace naplatni gate u `repair-docx`.
- `src/config/production-config.ts`: `checkoutEndpoint` i `reportEndpoint` su prazni, pa
  `paidOffersLive()` vraca `false`.

## Sto ceka vlasnika

| Stavka | Zadatak |
|---|---|
| Pravni subjekt, OIB, Stripe racun za isplatu, DPA | T48 |
| Domena i e-posta | T49 |
| Konacni cjenik za izravnu prodaju u Lekti (tek pri ukljucenju naplate) | T23 |
| Kraj bete i opseg lansiranja | T50, T44 |
| `supabase db push`, deploy funkcija i tajne | vlasnik |

## Mjerenje potraznje po fakultetu

Djelomicno: `faculty_requests` (waitlist) i `admin_coverage_stats`. Naplatni dogadaji
(`paywall_viewed`, `checkout_started`, `repair_completed`) dobivaju `profileId` i
`workType` u zasebnom PR-u; agregat po profilu u bazi je zaseban zadatak s migracijom.

## Nije gotovo

- "Paket za predaju" (K10, `src/submission/package-builder.ts`) ne postoji.
