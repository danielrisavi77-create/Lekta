# Dokumentacija Lekte: indeks

Brojke (verzija, profili, provjere, fixeri) su u [STANJE.md](STANJE.md), koji generira
`npm run stanje`. Kanonska pravila rada su u korijenskom `CLAUDE.md` i scoped vodičima uz kod.

U korijenu `docs/` ostaju samo ovaj indeks, `STANJE.md` i aktivni dokumenti. Zastarjele
primopredaje i stari planovi su u [arhiva/](arhiva/), nepromijenjenog sadržaja. Svaki `.md` u
korijenu mora biti naveden ovdje; `tests/docs-index.test.ts` obara build za neindeksiran dokument.

## Proizvod i smjer

- [VISION.md](VISION.md): vizija i granica proizvoda.
- [ARCHITECTURE_NOTES.md](ARCHITECTURE_NOTES.md): mapa koda i arhitektonske bilješke.
- [UX_PRINCIPLES.md](UX_PRINCIPLES.md): UX principi i pravila po ekranu.
- [MONETIZATION_AND_ANTI_ABUSE.md](MONETIZATION_AND_ANTI_ABUSE.md): monetizacija i zaštita od zloupotrebe.
- [LEKTA_BUILD_PIPELINE.md](LEKTA_BUILD_PIPELINE.md): izvedbeni pipeline.
- [PLAN_POTPUNA_POKRIVENOST.md](PLAN_POTPUNA_POKRIVENOST.md): plan potpune pokrivenosti.
- [PLAN_KORPUS_PROVJERA_IZVORA.md](PLAN_KORPUS_PROVJERA_IZVORA.md): provjera postojanja domaćih izvora kroz korpus.

## Audit, nalazi i odluke

- [AUDIT_MASTER.md](AUDIT_MASTER.md): konsolidirani audit i status.
- [OTVORENI_NALAZI.md](OTVORENI_NALAZI.md): izmjereni kvarovi koje nitko ne drži.
- [ODLUKE_ZA_VLASNIKA.md](ODLUKE_ZA_VLASNIKA.md): odluke koje čekaju vlasnika.
- [REVIZIJA_BODOVANIH_PRAVILA.md](REVIZIJA_BODOVANIH_PRAVILA.md): revizija bodovanih pravila.

## Pravila, profili i verifikacija

- [VERIFICATION_PIPELINE.md](VERIFICATION_PIPELINE.md): pipeline verifikacije pravila.
- [DISCOVERY_PIPELINE.md](DISCOVERY_PIPELINE.md): discovery prije verifikacije.
- [Svjetski crawler uputa](../scripts/svijet-crawler/README.md): kandidati za upute s webova ucilista u 20 drzava.
- [AUTO_PROVJERA_ROKOVA.md](AUTO_PROVJERA_ROKOVA.md): auto-provjera rokova i pravila.
- [GODISNJI_PREGLED.md](GODISNJI_PREGLED.md): tjedni pregled službenih izvora i potvrda rokova za novu godinu.
- [FACULTY_MATRIX.md](FACULTY_MATRIX.md): fakultetska matrica popravka.
- [DATA_EXTRACTION.md](DATA_EXTRACTION.md): registri iz koda u `data/**`.
- [OCR_BACKLOG.md](OCR_BACKLOG.md): OCR i nedohvatljivi izvori.
- [PAPER_SIZE_A3_A0.md](PAPER_SIZE_A3_A0.md): skica provjere formata A3/A0.

## Popravak, parser i korpus

- [REPAIR_RECIPE.md](REPAIR_RECIPE.md): recept popravka po profilu (generirano).
- [REPAIR_CONTRACT_V1.md](REPAIR_CONTRACT_V1.md): Repair Contract v1.
- [LOCAL_REPAIR_RELEASE.md](LOCAL_REPAIR_RELEASE.md): lokalni popravak (WordReplica).
- [GOLDEN.md](GOLDEN.md): golden harness parsera.
- [REAL_CORPUS_TESTING.md](REAL_CORPUS_TESTING.md): testiranje stvarnog DOCX korpusa.

## Puštanje i operativa

- [GO_LIVE_REPAIR.md](GO_LIVE_REPAIR.md): go-live plaćenog popravka.
- [GO_LIVE_NAPLATA.md](GO_LIVE_NAPLATA.md): go-live naplate.
- [GO_LIVE_ROKOVI.md](GO_LIVE_ROKOVI.md): go-live rokova i podsjetnika.
- [PRE_LAUNCH.md](PRE_LAUNCH.md): prije javnog puštanja.
- [PRE_LAUNCH_CHECKLIST.md](PRE_LAUNCH_CHECKLIST.md): pre-launch checklist.
- [RUNBOOK_OPS.md](RUNBOOK_OPS.md): operativni runbook (GDPR, oporavak, retencija).

## Konkurencija

- [COMPETITORS.md](COMPETITORS.md): konkurentski krajolik.
- [COMPETITIVE_ANALYSIS.md](COMPETITIVE_ANALYSIS.md): usporedna analiza provjeritelja.
- [LEKTA_COMPETITIVE_POSITIONING.md](LEKTA_COMPETITIVE_POSITIONING.md): pozicioniranje.

## Podmape

`agents/` (koordinacija i zadaci), `architecture/`, `audit/`, `decisions/` (odluke i izvori
istine), `deploy/` (deploy i objava), `design/`, `generated/` (generirani artefakti), `incidents/`,
`laya/`, `legal/`, `quality/`, `roadmap/` (aktualni backlog), `superpowers/`, `verification/` i
`arhiva/` (zastarjelo).
