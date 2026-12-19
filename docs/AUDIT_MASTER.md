# AUDIT_MASTER.md, Lekta: konsolidirani audit i status

Datum konsolidacije: 28. srpnja 2026. Pregledan commit: `1329c43` (grana `audit/remediation-2026-07-16`).

**Mjerodavno stanje zadataka je od 2026-10-08 u Linearu (DAN-79; `docs/agents/tasks.json` je snimak), a tehnicko stanje CI i generirani artefakti (`docs/generated/`); ovaj dokument je povijesni pregled.**

**Zadnje ažuriranje: 12. rujna 2026.** (poglavlje 17, program do javnog lansiranja). Ažuriranje od 17.
kolovoza 2026. (grana `fix/audit-remediation-2026-08`) napravljeno je nakon vanjskog
audita repozitorija i verifikacije njegovih tvrdnji protiv žive produkcije, staginga i GitHub
postavki. Do tog ažuriranja dokument je bio zamrznut na 28.7., a repozitorij je u međuvremenu
primio 221 commit, pa je sam bio primjer drifta na koji upozorava. Vidi poglavlje 4A.

## 0. Svrha ovog dokumenta

Ovo je JEDINI kanonski audit/status dokument za Lektu. Zamjenjuje 33 razasute
datoteke (9 raundova auditâ iz razdoblja 10.7. do 27.7.2026, njihove planove
remedijacije i statusne provjere) koje su obrisane iz repozitorija u istom
commitu koji uvodi ovaj dokument. Puni tekst svake obrisane datoteke ostaje
dostupan u git povijesti (`git log --follow -- <putanja>` ili `git show
<commit>:<putanja>`); popis obrisanih datoteka je u poglavlju 16.

**Pravilo održavanja od sada:** kad se napravi novi audit ili se nešto
popravi, ažuriraj OVAJ dokument (pomakni nalaz iz otvorenog u zatvoreni
registar, dodaj redak u promjenjivi zapisnik na dnu). Ne otvaraj novu
`AUDIT_*.md` ili `*_AUDIT.md` datoteku. Iznimka: dubinski, isključivo
read-only istražni materijal (sirovi nalazi prije sinteze) smije privremeno
živjeti u `docs/audit/` tijekom izrade, ali se unutar iste sesije mora
sažeti ovamo i obrisati, ne smije se akumulirati.

Ovaj dokument NE zamjenjuje forward-looking planove (`arhiva/LEKTA_90_DAY_PLAN.md`,
`arhiva/LEKTA_PRODUCT_ROADMAP.md`, `arhiva/LEKTA_IMPLEMENTATION_BACKLOG.md`,
`docs/roadmap/CO_PILOT_STRATEGY.md`, `docs/roadmap/PHASE4_CLOUD_INTEGRITY.md`,
`docs/roadmap/LAUNCH_CHECKLIST.md`) ni operativne runbookove (`PRE_LAUNCH.md`,
`PRE_LAUNCH_CHECKLIST.md`, `GO_LIVE_*.md`, `RUNBOOK_OPS.md`) koji ostaju
zasebni jer opisuju BUDUĆI rad i vlasničke korake, ne nalaze audita. Gdje se
preklapaju, ovaj dokument upućuje na njih umjesto da duplicira sadržaj.

---

## 1. Sažetak za odluku

> ### Dopuna 18.8.2026. (nadjacava tekst ispod gdje se razilaze)
>
> Vanjski audit od 17.8. proglasio je Lektu NO-GO za naplatu. Remedijacija je izvedena kroz
> `fix/audit-remediation-2026-08` (PR #39, 38 commita) i **vecina nalaza je zatvorena, ali NO-GO za
> naplatu i dalje stoji** i to iz istih razloga kao u srpnju: pravni subjekt i mapiranje proizvoda
> nisu radnje koje kod moze obaviti.
>
> Sto se promijenilo, s dokazom nad zivom bazom (detalji u 4A.2b):
> - Migracijski identitet **postoji**: 94 od 94 migracije zavedene cetveroznamenkasto, nula
>   timestampa. Prije zahvata: 67 zapisa, od kojih JEDAN cetveroznamenkast.
> - `anon` ne moze izvrsiti **nijednu** `SECURITY DEFINER` funkciju; servisne tablice imaju izricit
>   deny (17 od 17 bez ijednog granta).
> - Globalna brana istodobnih popravaka (DOCX-06) radi uzivo, potvrdjeno odbijenim trecim zahtjevom.
> - Produkcija ima 17 od 21 Edge funkcije; 4 su namjerno vani.
>
> Sto NIJE promijenjeno i drzi NO-GO: prazan `provider.json` (OIB, adresa, voditelj obrade),
> `mor_product_id = null` na svih 20 aktivnih proizvoda, i dominirani cjenik. Sve troje je radnja
> vlasnika, ne kod.
>
> Jedan zapis iz ovog vala bio je **pogresan** i ispravljen je u 4A.2c: zastita `mastera` je
> ukljucena, ali s imenom required checka koje GitHub nikad ne prijavljuje, pa nijedan PR ne moze
> proci. Ceka radnju vlasnika.

Lekta je tehnički zrela klijentska aplikacija: lokalna analiza radi u Web
Workeru, parser i citation engine su golden-pokriveni, `src/` je u cijelosti
tipiziran bez `@ts-nocheck`, CI (9 workflowa, stanje 17.8.) vrti typecheck/testove/build/
conformance/security na svaki push. Repair Engine je u zadnja 3 dana (25 do
28.7.) prošao veliku seriju popravaka: oba P0 nalaza (gubitak OMML jednadžbi,
malformed XML kod uparenih praznih elemenata) i gotovo svi P1 nalazi iz
adversarijalnog audita od 25.7. su zatvoreni kroz 20+ ciljanih commitova s
regresijskim testovima. Ovo je najvažnija promjena od zadnjeg pisanja bilo
kojeg internog audit dokumenta i nijedan od njih to još ne odražava (vidi
poglavlje 5).

Ono što ostaje stvarno otvoreno grupira se u tri vrste:

1. **Vlasnički/pravni koraci koji ne traže kod**: OIB, adresa i voditelj
   obrade u `data/legal/provider.json` su prazni; naplata (Lemon Squeezy
   varijante, webhook, tajne) nije spojena; domena je i dalje Netlify
   poddomena. Ovo je poznato i praćeno u `docs/PRE_LAUNCH.md` i
   `docs/GO_LIVE_NAPLATA.md`, nije novi nalaz.
2. **Stvarni preostali kod nalazi** (popisani u poglavljima 5 do 9): profil
   se može tiho potvrditi bez da je studij prepoznat (poglavlje 7, sad
   RIJEŠENO), preostali nalazi na ekranu rezultata iz audita 23.7. (poglavlje
   6), analytics/error endpointi prazni (poglavlje 9), Repair Engine ima
   preostala 4 do 5 P1/P2 nalaza plus podatkovni gap od 205/395 profila bez
   `autoFixable` pravila (poglavlje 5.2).
3. **Dokumentacijski dug**, sada zatvoren ovim dokumentom.

**Preporuka nepromijenjena naspram vanjskog audita od 27.7.**: besplatna
beta može krenuti čim se zatvori kratki popis u poglavlju 14; puna naplata
čeka pravni identitet i naplatnu infrastrukturu (vlasnički koraci, kod je
spreman prema `docs/GO_LIVE_NAPLATA.md`).

---

## 2. Status po površini (GO/NO-GO)

| Površina | Status | Uvjet |
|---|---|---|
| Javna lokalna analiza (bez naplate) | **CONDITIONAL GO** | Zatvoriti poglavlje 14 (P0 popis) |
| Besplatni server-side repair (beta, `REPAIR_FREE_MODE=true`) | **CONDITIONAL GO** | Isto + potvrditi rate limit slojeve (poglavlje 9) |
| Naplaćeni repair (produkcija) | **NO-GO** | Pravni identitet + Lemon Squeezy infrastruktura (vlasnički, kod gotov) |
| Rokovi/podsjetnici e-mailom | **NO-GO (inertno)** | Domena + Resend DPA/regija (vlasnički) |
| Cloud integritet (plagijat/AI-detekcija) | **Nije pokrenuto** | Faza 4, namjerno posljednja (`docs/roadmap/PHASE4_CLOUD_INTEGRITY.md`) |

---

## 3. Oznake korištene u ovom dokumentu

Preneseno iz izvornih audita radi razumljivosti povijesnih ID-jeva (AUD-\*,
RE-\*, LEKTA-SEC-\*, BL-\*, ux-\*, itd. i dalje se pojavljuju kao referenca).

- **Prioritet**: P0 (blokira launch površinu), P1 (jezgra iskustva/prihoda),
  P2 (kvaliteta), P3 (kozmetika/nice-to-have).
- **Verdikt nalaza**: CONFIRMED (dokazano čitanjem koda), PLAUSIBLE
  (vjerojatno, nije 100% reproducirano), REJECTED (provjereno, nije problem).
- **Status u ovom dokumentu**: OTVORENO / RIJEŠENO (s dokazom, commit ili
  file:line) / DJELOMIČNO / ODLUKA (čeka vlasnika) / BY-DESIGN (namjerno) /
  ODBAČENO (verificirano kao ne-problem).

---

## 4. P0, kriticno otvoreno, danas

| ID | Opis | Izvor | Dokaz stanja |
|---|---|---|---|
| PRAVNI IDENTITET | `data/legal/provider.json`: `oib`, `address`, `privacyController` prazni; `contactEmail` je Gmail adresa | Vanjski audit 27.7. + `docs/PRE_LAUNCH.md` sekcija C | Potvrđeno čitanjem datoteke 28.7., blokira svaku ozbiljnu B2C naplatu |

Napomena: RESULT-02, RESULT-03 i RESULT-05 su RIJEŠENI 28.7.; RESULT-01 i RESULT-04 (izvorno P0) su DJELOMIČNO ili
potpuno adresirani, sve u poglavlju 6. LEKTA-SEC-01/02 (izvorno High) su
RIJEŠENI, vidi poglavlje 8. RE-01/RE-02 (izvorno P0, gubitak sadržaja) su
RIJEŠENI, vidi poglavlje 5.1. Ovo je najkraći P0 popis otkad postoji audit
povijest za ovaj projekt.

---

## 4A. Vanjski audit repozitorija (17.8.2026.): rekoncilijacija

Vanjski audit proglasio je Lektu NO-GO za launch s naplatom. Svaka tvrdnja je prije unosa
ovamo VERIFICIRANA protiv stvarnog stanja (živa produkcijska baza `zrrjttizjyfcxmcpgzml`,
staging `bnyemcnsphlitjradrst`, GitHub API, kod na grani). Nalazi koji nisu izdržali provjeru
navedeni su odvojeno, jer je precijenjen nalaz jednako štetan kao propušten.

### 4A.1 Potvrđeno i OTVORENO (P0)

> **Ovo je snimka stanja na dan 17.8.2026.**, u trenutku rekoncilijacije vanjskog audita, i ostaje
> ovdje kao zapis onoga sto je tada bilo tocno. Nekoliko ovih nalaza je u medjuvremenu zatvoreno;
> mjerodavan je redoslijed **4A.1 -> 4A.2 -> 4A.2b -> 4A.2c**, dakle kasnija sekcija nadjacava
> raniju. Za trenutno stanje citaj 4A.2b (primijenjeno na produkciju, s dokazom iz zive baze).

| ID | Opis | Dokaz |
|---|---|---|
| A26-01 | `data/legal/provider.json`: `oib`, `address`, `privacyController` prazni, kontakt Gmail | Isto kao P0 iz srpnja, i dalje otvoreno |
| A26-02 | Svih 20 aktivnih redaka u `products` ima `mor_product_id = null`, pa `create-checkout` vraća `409 product_not_mapped` | SQL nad produkcijom 17.8. Nije bug nego neizvršen korak `GO_LIVE_NAPLATA.md` §3.3 |
| A26-03 | Cjenik proturječan: `pass_zavrsni` 9,99/180d dominira `slot_zavrsni_do_obrane` 9,99/120d; `pass_diplomski` 14,99/180d dominira `slot_diplomski_do_obrane` 16,99/120d | SQL nad produkcijom 17.8. |
| A26-04 | Migracijski identitet ne postoji: produkcija pamti 67 verzija od kojih je samo JEDNA četveroznamenkasta (`0053`), ostale su timestampi; repo ima 85 numeriranih | `supabase_migrations.schema_migrations` |
| A26-05 | Staging nije vjerna kopija: 3 Edge funkcije naspram 16 u produkciji, a migracijski je ISPRED produkcije (105 naspram 67) | `list_edge_functions` + SQL |
| A26-06 | `master` nezaštićen: jedini ruleset ("Tamara") ima `enforcement: disabled`, branch protection vraća 404 | GitHub API |
| A26-07 | `src/config/deployment.ts` bez env varijabli tiho pada na produkcijski Supabase URL i anon ključ, pa `npm run dev` može čitati živu produkciju | Čitanje datoteke |
| A26-08 | Privola nije dokaziva: server prima `consent.text`, `consent.timestamp` i `termsVersion` doslovno od klijenta; kanonski tekst živi samo u `src/ui/app.ts` i server ga nikad ne vidi | `create-checkout/index.ts:74-131` |
| A26-09 | Webhook ne provjerava `store_id`, `test_mode` ni plaćeni iznos; nepoznat proizvod vraća 200 pa provider ne retry-a; nema tablice sirovih evenata | `webhook-mor/index.ts`, `src/report/webhook.ts` |
| A26-10 | Baza: 13 tablica s RLS bez ijedne politike, `pg_net` u `public`, `increment_job_view(uuid)` izvršiva od `anon`, zaštita od kompromitiranih lozinki isključena | Supabase security advisor 17.8. |
| A26-11 | **NIJE BILO U AUDITU.** `src/repair/zip-codec.ts` nikad ne provjerava CRC ulaznih zip članova (`crc32()` se koristi samo pri pisanju), a integrity gate skenira isključivo dijelove koje je sam mijenjao. Motor nema nijedan mehanizam koji bi razlikovao oštećen ulazni docx od ispravnog | `zip-codec.ts:186-225`, `apply-fixers.ts:825-827` |
| A26-12 | Word Tier 2 nije release gate: `verify:word` je ručna PowerShell skripta koju ne zove nijedan od 9 workflowa | `package.json`, `.github/workflows/` |
| A26-13 | CI retry pretvara stvaran pad u zeleno (`playwright.config.ts:13`), a jedini repair E2E (`tests/ux/repair-panel.spec.ts`) ne zove `repair-docx` ni ne otvara izlazni docx | Čitanje konfiguracije i testa |
| A26-14 | `tsc --noEmit` pokriva samo `src`; `tests`, `scripts`, `supabase/functions` i `vite.config.ts` su izvan njega. `bundleSizeGuard` je definiran ali nije registriran u `plugins`, dakle mrtav | `tsconfig.json`, `vite.config.ts:143` naspram `:325` |

### 4A.2 Zatvoreno 17.8.2026.

| ID | Opis | Kako je zatvoreno |
|---|---|---|
| A26-15 | `preflight-start` i `preflight-result` bile su ACTIVE u produkciji dok je `docs/deploy/PREFLIGHT_DEPLOY.md` tvrdio da je stup ODGOĐEN. Frontend ih nikad nije zvao, pa su bile čista izložena površina | Obje undeployane; runbook nosi zapis o gašenju |
| A26-16 | `cleanup-orphan-repairs` i `delete-repair-job` nosile su oznaku "NACRT" iako su ACTIVE u produkciji | Zaglavlja ispravljena u stvarni status |
| A26-17 | Nije postojao način da se vidi razlika između repozitorija i deployanog stanja | `npm run deploy-drift` -> `docs/generated/DEPLOY_DRIFT.md` |
| A26-06 | `master` nezaštićen (ruleset "Tamara" `enforcement: disabled`) | Branch protection aktivna: obvezan PR, required checks `build-gate`/`conformance-matrix`/`check`, bez force-pusha i brisanja |
| A26-08 | Privola je bila ono što klijent kaže da jest | Kanonski tekst u `src/legal/consent-text.ts` (dijeli ga i Deno); verzija obavezna, tekst se uspoređuje, `consented_at` je serverski, klijentova tvrdnja ide u `client_claimed_at` (0091) |
| A26-09 | Webhook bez provjere `store_id`, `test_mode` i iznosa; nepoznat proizvod nestaje uz 200 | `acceptEvent` + `isFullRefund` (fail-closed); inbox `webhook_events` (0092) zapisuje događaj prije obrade, pa je replay moguć |
| A26-11 | `zip-codec.ts` nikad nije provjeravao CRC ulaznih članova | `readZip` provjerava CRC iz central directoryja i odbija oštećen paket imenujući dio; dokazano testom koji kvari jedan bajt sadržaja |
| SEC-01, SEC-02 | CSP je dopuštao `https://*.supabase.co` i `https://*.lemonsqueezy.com`, uz komentar da je odljev tehnički onemogućen | `cspAllowlist` plugin supstituira KONKRETNE hostove u `dist/_headers`; `verify-deploy-dist` pada na wildcard ili nesupstituiran token |
| SEC-11, SEC-12 | CORS je bezuvjetno dopuštao localhost, a tuđem porijeklu vraćao primarno dopušteno | localhost samo uz `LEKTA_ALLOW_LOCALHOST_CORS=1`; nedopušteno porijeklo NE dobiva `Access-Control-Allow-Origin` uopće |
| SEC-13 | `analytics-event` vraćao 200 i kad zapis padne, pa je gubitak telemetrije izgledao kao uredan rad | Neuspjeh vraća 202 uz `reason`, klijent i dalje nije srušen |
| SEC-21 | `repair-docx` provjeravao samo 2 magic bajta (slabije od `field-render`) | Provjeravaju se sva četiri bajta lokalnog ZIP zaglavlja |
| CODE-11 | `.gitignore` uzorkom `.env.*` pojeo i sablonu, pa kanonski popis varijabli nije postojao | `.env.example` (samo imena i objašnjenja, nijedna vrijednost) uz izričit izuzetak u `.gitignore` |
| OPS-01..03 | `health` je vraćao 200 za svaku metodu, nije provjeravao nijednu ovisnost i nije nosio verziju: monitor je javljao "zdravo" i kad je baza nedostupna | Metode osim GET/HEAD/OPTIONS daju 405; provjerava se baza uz 3 s timeout; odgovor nosi `release` i `commit`; pad ovisnosti daje **503**, ne 200 uz `degraded` u tijelu |
| OPS-13..17, UX-12..14 | Podsjetnici: sirova HTML interpolacija iz baze, naslovi otkrivaju vrstu rada i fakultet, `daysLeft <= 0` bez donje granice, odjava se izvršavala na GET, greške upisa se ignorirale | `esc()` na svim HTML interpolacijama; neutralni naslovi; granica `daysLeft >= -1`; odjava mijenja stanje samo na POST (GET pita), nudi povrat i pošteno prijavljuje neuspjeh; dodan `List-Unsubscribe` |
| TEST-01 (dio) | `tsc --noEmit` pokrivao je samo `src`, pa `supabase/functions/**` nije imao NIJEDNU provjeru: ondje živi kod koji barata novcem, tuđim dokumentima i pravom pristupa | `npm run check:edge` (`scripts/check-edge.mjs`) vrti `deno check` nad svih 21 funkcijom i **pada** ako Deno nedostaje, umjesto da se tiho preskoči; uvršten u `check:full` i u CI (`check.yml`) |
| TEST-04 | `bundleSizeGuard` je bio definiran, imao smislenu provjeru i komentar da "PADA produkcijski build", ali NIJE bio u `plugins` nizu, pa se nikad nije izvršio | Registriran. **Pritom se otkrilo da je glavni entry narastao s dokumentiranih ~502 KB na 929 KB**, dakle 33% preko starog budžeta od 700 KB, a nitko to nije vidio jer guard nije radio. Lazy split je netaknut (heavy chunkovi su zasebni), pa je riječ o postupnom rastu, ne o urušenom code-splitu. Budžet je postavljen na današnju mjeru (960 KB) da spriječi DALJNJI rast; smanjivanje entryja ostaje otvoreno |
| DOCX-01, DOCX-02 | Repair je na svaki poziv slao naslov, autora i naslove poglavlja (`parsedStructure`), a server ih je koristio samo kao presence-check | Polje uklonjeno iz repair puta (klijent i server); otisak se ionako računa iz bajtova zipa (RE-18). Put punog izvještaja ga zadržava jer ondje JEST potreban. Test sada čuva da se ne vrati |
| UX-07 | JSON-LD je oglašavao `Offer` s cijenom 0 uz plaćene pakete | `offers` uklonjen: proizvod ima besplatan i plaćen sloj, pa nijedna jedna cijena nije istinita, a cijene ionako žive u bazi (`products`), ne u HTML-u |
| CODE-22..24 | `package.json` bez `engines`, `packageManager`, `license`, `repository` | Dodani: `node >=20` (Netlify gradi na 20, CI dokazuje 20 i 24), `npm@11.11.0`, `UNLICENSED`, git URL |
| DOCX-13 | Zahtjev s nepoznatim `fixerId` tiho se preskakao: korisnik bi dobio dokument i vjerovao da je stavka primijenjena | Odgovor nosi `unknownFixers`, klijent ga čita I sučelje ga PRIKAZUJE (odvojeno od `skipped`, koji znači "prepoznato, ali nije trebalo"). Tišina je ovdje najgori ishod jer je nerazlučiva od uspjeha; podatak koji se vrati a ne prikaže bio bi ista rupa |
| DOCX-14 | Broj zahtjeva bio je ograničen (64), ali njihov SADRŽAJ nije: jedan zahtjev mogao je nositi niz od desetaka tisuća indeksa | `paramsWithinBudget` u `docx-budget.ts` (jedan izvor granica): 16 KB po zahtjevu i 2000 elemenata po nizu, uz dubinsko pretraživanje. Prekoračenje se odbija glasno, ne preskače |
| DOCX-19 | ZIP64 i lozinkom zaštićeni paketi nisu se prepoznavali: sentinel (`0xffff`/`0xffffffff`) uzeo bi se kao stvarna vrijednost i čitanje bi krenulo s besmislenog offseta | `readZip` odbija oboje s razlogom koji korisnika vodi u pravom smjeru; zaštićen dokument se izričito ne prijavljuje kao "oštećen" |
| SEC-06 | `adminSignOut` brisao je samo lokalni zapis; refresh token je ostajao valjan pa je ukraden token radio i nakon "odjave" | Poziva `/auth/v1/logout?scope=global`. Lokalni zapis se briše ODMAH i neovisno o ishodu poziva, da mrežna greška ne ostavi otvorenu sesiju na ekranu |
| DOCX-12 | Globalni Storage cap bio je fail-open na GREŠKI UPITA: `count` se defaultirao na 0, pa je pad upita značio "kvota je prazna, samo naprijed" — strop nije štitio ništa upravo kad je baza u problemu | Greška upita se razlikuje od "nula poslova" i vodi na preskakanje pohrane. Fail-closed je ovdje jeftin: popravljeni docx se svejedno vraća, gubi se samo zapis u "Moji popravci" i sučelje to pošteno kaže (`jobId: null`) |
| CODE-06, CODE-07 | Svi fallbackovi u `mapProductRow` išli su u smjeru "pretpostavi da je u redu": redak bez cijene postajao je AKTIVAN proizvod od 0 EUR, dakle nešto što se može prodati besplatno. Odgovor koji nije niz tiho je postajao prazan katalog | Redak s neispravnom/negativnom cijenom ili bez `id` označava se NEAKTIVNIM (jedan pokvaren proizvod ne ruši paywall, ali se ni ne prodaje); izričita cijena 0 ostaje legitimna. Odgovor koji nije niz baca umjesto da vrati `[]` |
| CODE-08 (točnije) | Audit navodi "više izvora istine za cijene". Izvora je **TRI**, i jedan je mrtav: popis u `src/ui/app.ts` (jedini koji korisnik vidi), `data/packages.json` kroz `config-loader` (ima paket `instant` 9 EUR kojeg u UI-ju nema, a čita ga samo test koji tvrdi da je jednak svojoj JSON datoteci), i tablica `products` (jedini mjerodavan cjenik popravka) | Granica je zapisana na sva tri mjesta. Namjerno BEZ promjene ponašanja: spajanje popisa promijenilo bi ono što korisnik vidi u obrascu narudžbe, što je proizvodna odluka, ne remedijacija |
| P0-13, P0-12 (dio) | Nije postojala jedna naredba koja vrti sve razine dokaza, pa se za konkretan commit nije moglo reći je li Tier 2 (pravi Word) uopće izveden | `npm run release:check` vrti svih 8 razina i piše `docs/generated/RELEASE_PROOF.json` (commit, vrijeme, ishod po razini). Nedostupna razina se bilježi kao `unavailable`, NE kao prolaz. `verify-deploy-dist` odbija zastario ili nepotpun dokaz kad je `LEKTA_REQUIRE_RELEASE_PROOF=1`; do tada glasno upozorava, da prvi sljedeći deploy ne padne prije nego vlasnik jednom odvrti višesatni lanac |
| TEST-10 | Playwright retry pretvarao je stvaran pad u zeleno (točno scenarij iz audita: glavni repair tok pao prvi put, workflow zelen) | `failOnFlakyTests` u CI-ju: retry ostaje (drugi pokušaj daje trace i screenshot), ali run više ne završava zeleno ako je test uspio tek iz drugog pokušaja |
| **NOVO, izvan audita** | **Vlastita regresija, uhvaćena prije commita.** Prvo rješenje za A26-07 bacalo je iznimku u dev načinu bez Supabase varijabli. To ruši app na učitavanju modula, dakle i Playwright UX suite (koji diže `npm run dev` i uopće ne treba backend). `npm run check` to NE bi uhvatio jer ne vrti Playwright | Dev bez konfiguracije sada pokazuje na LOKALNI Supabase (`127.0.0.1:54321`) uz glasno upozorenje: slučajan poziv pukne vidljivo umjesto da tiho uspije nad produkcijom, a app se i dalje diže. Potvrđeno punim UX prolazom (40/41; jedini pad je dokumentirani lokalni resursni flake koji izolirano prolazi) |
| DOCX-17, DOCX-18 | `writeZip` je REKOMPRIMIRAO svaki zapis, pa je popravak jednog XML-a usput prepisivao i ugrađene slike, fontove i medij, a gubili su se timestampovi, kompresijska metoda i atributi. Svako ponovno pakiranje je nova prilika da paket suptilno odstupi od onoga što je Word napisao | Zapis koji nijedan fixer nije dirao prepisuje se BAJT ZA BAJT, s izvornom metodom, vremenom i atributima. Kriterij je identitet objekta (`entry.data === raw.originalData`), pravilo na koje se `apply-fixers` već oslanja. **Dokazano na sve tri razine**: golden nepromijenjen, Tier 1 (python-docx) 33/33 popravljenih paketa, Tier 2 (pravi Word) oba gatea prošla uz očuvane tablicu, sliku, fusnotu, sekcije, zaglavlja i dijakritiku. Novi test hvata regresiju usporedbom KOMPRIMIRANIH bajtova, jer golden gleda dekomprimirani sadržaj i prošao bi i da se sve ponovno pakira |
| DOCX-20 (dio) | Vrata integriteta provjeravala su samo je li DIRANI dio dobro oblikovan XML. Paket može biti sastavljen od samih besprijekornih XML-ova i svejedno ne biti valjan OPC: dio bez zapisa u `[Content_Types].xml`, ili `.rels` koji pokazuje na dio kojeg nema. Word oboje javlja kao "dokument je oštećen", a nastaje upravo kad popravak DODA ili UKLONI dio | `checkPackageStructure` nad CIJELIM konačnim paketom, uz vrata isporuke. Dokazano u oba smjera: svih 13 fixtura prolazi bez lažnog pozitiva, a uklonjena slika i dio s nedeklariranim tipom se hvataju. Vanjske veze (`TargetMode="External"`) se preskaču, inače bi svaki dokument s hipervezom bio proglašen neispravnim. Zaustavlja SAMO ono što je popravak sam uveo (struktura se mjeri i na ulazu i na izlazu), isto pravilo koje gate već primjenjuje na XML kvarove: dokument koji je stigao neispravan takav i odlazi. Bez te razlike gate je odbijao 29 postojećih testnih paketa. Preostaje neprovjereno: puna OOXML shema i digitalni potpisi |
| TEST-15 | gitleaks binarij se preuzimao i instalirao BEZ ijedne provjere integriteta, i to u jobu koji postoji zbog sigurnosti | SHA256 se provjerava prije raspakiranja. Hash je UPISAN u workflow, ne dohvaćen uz binarij: to štiti od izmijenjenog/okrnjenog preuzimanja, ali NE od kompromitiranog releasea (za to bi trebao potpis, koji gitleaks ne nudi) |
| TEST-16 | Sve GitHub akcije koristile su promjenjive tagove, pa se sadržaj treće strane mogao promijeniti bez ijedne promjene u Lekti | Svih 9 referenci pinano na commit SHA uz komentar s verzijom (Dependabot ih i dalje ažurira) |
| TEST-20 | Dependabot je u CIJELOSTI ignorirao `netlify-cli` i `supabase`, a upravo ta dva alata kontroliraju deploy i bazu | Ignoriraju se samo major i minor (to je bio šum); PATCH se prati, jer u tom pojasu stižu sigurnosne zakrpe |
| TEST-09, TEST-12 (dio) | Playwright je vrtio samo Desktop Chrome; mobilni audit bio je uglavnom provjera vidljivosti | Dodan `mobile-chromium` projekt (Pixel 5 emulacija, bez novog preglednika): **38 provjera zeleno**. Firefox/WebKit ostaju otvoreni, jer ih nema smisla uključiti dok se ne može dokazati da prolaze |
| **NOVO, izvan audita** | **Pod stvarnom mobilnom emulacijom (`isMobile` + `hasTouch`) klik na "Nastavi na profil" nije prolazio ni u 120 s.** Na desktop Chromeu isti test prolazi, pa je nalaz bio nevidljiv. **ZATVORENO 1.9.2026.** Uzrok nije bila dodirna meta nego okomiti proračun na niskom zaslonu: `#browseBtn` završava točno na 667, pa je dropzone prelazio pregib za svojih 14 px paddinga i 1 px ruba. Uz to stavka `.wizard-grid` ima zadani `min-width:auto`, pa stupac nije mogao ispod svoje min-content širine (dropzone 378 px na zaslonu od 375, a `body` ima `overflow-x:clip` pa se višak tiho REZAO) | Popravljeno u `index.html` pod `(max-width:720px) and (max-height:720px)`; `roadmap-v2` je izvađen iz `testIgnore` i vrti se zeleno u oba projekta |
| **NOVO, izvan audita** | **Napredna provjera odzumirala je stranicu na ~52 %, pa dodirne mete više nisu pogađale.** `.result-cockpit-advanced-shell` je grid, a stavka grida ima zadani `min-width:auto`: sadržaj je tražio 710 px u spremniku od 353, pa je layout skakao s `393x727` na `752x1392` u trenutku otvaranja nalaza. Klik na "Prilagodi popravke" nije prolazio ni u 120 s, a Playwright je prijavljivao da ga presreće `deadline-card`, što je slalo na krivi trag. Nađeno PRVIM mobilnim prolazom `repair-panel.spec.ts`, koji je dotad tvrdo postavljao 1440x1000 i time davao nula mobilne pokrivenosti plaćenom dijelu proizvoda (UX-02) | `.result-cockpit-advanced-shell > * { min-width: 0 }`; s njim `404x746`. Tvrdi viewport maknut, spec prilagođen toku koji se stvarno razlikuje po širini, `repair-panel` izvađen iz mobilnog `testIgnore`: 4/4 mobile-chromium i 4/4 chromium |
| **NOVO, izvan audita** | **Prva vožnja `mobile-webkit` projekta ikad (iPhone 13).** Kritični put (`mobile-critical-path`) PROLAZI, dakle upload, profil, analiza i rezultat rade i u Safarijevu motoru. Dva nalaza ostaju otvorena: (1) na 390x844 nakon "Nastavi na profil" `data-step` je PRAZAN niz umjesto `"2"`, dakle WebKit se ponaša drukčije od Chromiuma na istom prijelazu; (2) na 375x667 `page.goto` istekne u 120 s | Zapisano, ne popravljeno. Projekt namjerno NIJE u gateu dok nema prvi zeleni prolaz, po vlastitom pravilu matrice. Preostaje i ~10 px vodoravnog prelijevanja u `#analyzer` (404 umjesto 393) |
| **NOVO, izvan audita, OTVOREN, PLACENI PUT** | **Otisak sidra nije isti u pregledniku i u Edge funkciji (T15, prvi korak).** `anchorFingerprintForXml` racuna otisak iz STRUKTURE preko `DOMParser`-a; kad parsiranje ne uspije, `catch` grana vraca posve drugi otisak iz regex normalizacije. Izmjereno IZVODJENJEM na istom ulazu: Deno `typeof DOMParser === "undefined"` daje `56373eeb`, Node/preglednik daje `b7bbf729`. `supabase/functions/deno.json` dodaje `dom` u `lib`, ali to su TIPOVI za `deno check`, ne runtime | Vazno jer je `element-caption-fixer` u serverskom lancu (`apply-fixers.ts:85`) i na retku 275 usporedjuje PONOVNO IZRACUNAT otisak s onim koji stize u zahtjevu, a klijent ga racuna u pregledniku. Dvije strane usporedbe nastaju u razlicitim granama iste funkcije. NE popravljam: dira analitcku jezgru koja je golden-zasticena. Zakljucano karakterizacijskim testom `tests/anchor-fingerprint-environment.test.ts`, koji PADA cim netko funkciju ucini okolinski neovisnom, sto je zeljeni ishod. NIJE provjeren puni put parametara od analize do Edge funkcije i to se ne tvrdi |
| **NOVO, izvan audita, OTVOREN** | **T16 je jedina stavka plana koja je otisla UNATRAG.** `src/ui/app.ts` je narastao s 334 KB / 1977 redaka na **359 KB / 2389**, a broj rucnih dodira `hidden` s 28 na **97**. Plan za tu stavku trazi ratchet PRIJE premjestanja koda; da je postojao, ovog rasta ne bi bilo | Postavljena su dva garda, oba s DONJOM granicom da budzet ne ostane naduvan nakon prvog izdvajanja: `tests/ui-module-budget.test.ts` (app.ts <= 359 KB, `src/ui` <= 821 KB, dodiri `hidden` <= 97) i `tests/module-graph.test.ts`. Drugi je usput izmjerio nesto sto nitko nije pratio: **16 kruznih uvoza** u `src/`, gotovo svi po obrascu `fixers.ts` -> pojedinacni fixer -> `fixers.ts`. Ne popravljaju se usput jer diraju golden-zasticenu repair jezgru; ratchet stoji na zatecenom broju. Sama stavka (razbijanje app.ts) i dalje je OTVORENA, gardovi je samo zaustavljaju da propada |
| **NOVO, izvan audita, CEKA VLASNIKA** | **Deploy manifest je postojao samo kao ideja (T12).** Izvjestaj o driftu usporedjuje repozitorij s deployanim stanjem, ali nije imao OCEKIVANJE s kojim bi ga usporedio, pa "produkcija ima 18 od 22" nije razlikovalo namjeru od propusta | Novi `supabase/deploy-manifest.json` (`npm run deploy-manifest`) nosi 24 funkcije, IZVEDENE iz koda: ime, `verify_jwt` iz `config.toml` i tajne koje funkcija stvarno cita (`Deno.env.get`). Tri polja su ODLUKA a ne cinjenica i namjerno stoje prazna na svih 24: `owner`, `intentionalExclusion`, `reason`. Gard `tests/deploy-manifest.test.ts` (6 testova, uz mutaciju koja izbacuje funkciju) drzi da manifest ne odluta, a ratchet da broj funkcija bez vlasnika smije samo padati. **Plan je i ovdje imao zastarjelu tvrdnju:** tri funkcije bez `verify_jwt` deklaracije vise ne postoje, sve 24 su deklarirane |
| **NOVO, izvan audita, CEKA VLASNIKA** | **Release dokaz je 8/9, i jedina prepreka je vlasnicka, ne tehnicka (T11).** Izmjereno na `docs/generated/RELEASE_PROOF.json`: osam razina prolazi (check, edge, conformance, slow, ux, strict-open, word, word-worst), a deveta, `extraction`, stoji na `unavailable` uz razlog `missing-env:LEKTA_STAGING_ORIGIN`. Kako je oznacena obaveznom, `complete` NIKAD ne moze postati istina, pa bi ukljucivanje `LEKTA_REQUIRE_RELEASE_PROOF=1` blokiralo svaki deploy. Sam dokaz je uz to star 39 commita (pecen 2026-09-01 na `ab2a108`, doduse nad CISTIM stablom) | Plan je za ovu stavku imao dvije zastarjele tvrdnje: dokaz danas ima 9 razina (ne 8), a obje varijable (`LEKTA_STAGING_ORIGIN`, `LEKTA_REQUIRE_RELEASE_PROOF`) SU dokumentirane u `.env.example`. Preostaje odluka koju ne mogu donijeti umjesto vlasnika: ili se dade zivi staging origin (probe ga trazi i izricito odbija produkcijski host), ili se `extraction` oznaci neobaveznom uz imenovan, zaseban zapis da staging dokaz nedostaje. Dok se to ne rijesi, zatezanje gatea je zamka za onoga tko ga ukljuci |
| **NOVO, izvan audita, OTVOREN** | **Nazivnici se razilaze, i razlika nosi dva stvarna kvara (T17).** Registar ima 407 profila, ledger 436 redaka, a jedinstvenih profila u njima 410. Dok to nije imenovano, svaki postotak nad "brojem profila" znaci nesto drugo ovisno o tome tko ga racuna | Novi `docs/generated/STATUS.json` (`npm run status`) imenuje nazivnike i izdvaja dvije anomalije: **3 rute bez profila** (`fpzg-ba-vvu`, `fpzg-joint-se`, `pravo-joint-repic`, student ih moze odabrati a odabir ne vodi nikamo) i **3 profila bez jedinice** (`radno-socijalno-pravo`, `sociologija`, `trgovacko-pravo`, imaju VERIFICIRANA pravila ali nisu dostizni kroz odabir, dakle rade se pravila koja nitko ne moze dobiti). Gard `tests/status-artifact.test.ts` je ratchet: brojevi smiju samo padati. Artefakt je ujedno prvi koji nosi `generatedAt` i `generatedFromCommit`; ostala 21 ih nema |
| **NOVO, izvan audita, ZATVORENO** | Plan je za T17 tvrdio CP1252 dvostruko kodiranje u `docs/VISION.md`, `docs/UX_PRINCIPLES.md` i `MONETIZATION_AND_ANTI_ABUSE.md` | **Provjereno 2026-09-03: nula tragova i nula U+FFFD u sve tri datoteke.** Netko je to sanirao u medjuvremenu; stavka se skida s popisa umjesto da se ponovo "popravlja" |
| **NOVO, izvan audita, OTVOREN** | **Prvo axe mjerenje stvarnih stanja proizvoda ikad (T8).** Zatečeno: axe se vrti u 5 datoteka, ali SVAKI poziv dolazi odmah nakon `goto`, i to na demo, galerijskim i alat rutama. Glavni tok analizatora nije imao nijednu provjeru poslije ijedne interakcije. Novi `tests/ux/a11y-states.spec.ts` obilazi čarobnjak 1 do 3, rezultat, otvorene nalaze, modal pregleda, panel popravka i ledger modal, iz JEDNE analize | **Nađeno 8 pravila / 18 čvorova u TRI stanja**, sva ostala čista: `nalazi otvoreni` i `panel popravka` nose `aria-allowed-attr` (critical, 4x svaki), `aria-required-children` (critical) i `color-contrast`; `ledger modal` nosi `aria-dialog-name` i `list`. Popravak NIJE napravljen: sve je u kokpitu i panelu popravka, površini koju druga sesija aktivno redizajnira, pa je odluka vlasnikova. Gard je ratchet, ne prag: novo kršenje pada odmah, ukupan broj smije samo padati. **Dvoje ostaje neizmjereno i imenovano:** stanje greške pri uploadu (`#dropError`; ulazna vrata su fail-open pa dva pokušaja izvana nisu do njega došla) i mobilni projekt (šetnja pod Pixel 5 emulacijom prijeđe 600 s, pa se promiče tek nakon prvog zelenog prolaza) |
| **NOVO, izvan audita** | **Nativni preglednički `DOMParser` prvi put je stvarno izvršen nad `.docx` XML-om (T10).** Analiza ima dvije izvedbe koje nisu isti kod: worker parsira preko `@xmldom/xmldom`, inline fallback preko nativnog `DOMParser`-a. Razliku dosad nije mjerilo ništa, jer `vitest.config.ts` podmeće xmldom kao globalni `DOMParser` u SVIM testovima, pa je postojeći test "bez Workera vraća identičan rezultat" uspoređivao xmldom protiv xmldoma. Pad na inline granu bio je uz to gol `console.warn`, bez ijednog brojača | `tests/ux/parser-parity.spec.ts` gasi `Worker` prije učitavanja stranice i uspoređuje ocjenu, broj grešaka i skup nalaza. **Na Chromiumu: identično.** Uveden biljeg putanje (`__lektaAnalysisPath`) i brojač padova, pa test tvrdi da su putanje bile RAZLIČITE; bez toga bi prolazio vakuumski. Opseg tvrdnje je jedna fixtura i jedan motor |
| **NOVO, izvan audita, OTVOREN uzrok, ZATVOREN utjecaj** | **U WebKitu se dogadaj `load` ne okine, i to na PRODUKCIJSKOM buildu.** Izmjereno nad `vite preview`: WebKit ne okine `load` ni u 90 s, dok ga Chromium okine za 2,9 s; `domcontentloaded` je uredan u oba (WebKit 3,7 s, Chromium 1,4 s). Isključeno je troje: fontovi (nula odbijenih zahtjeva), dev poslužitelj (mjereno na buildu) i `<video>` element (uklonjen kroz `MutationObserver`, i dalje visi). Resource Timing pritom prijavljuje **nula** nedovršenih resursa, pa uzrok ostaje NEIMENOVAN. Uz to, u WebKitu ni klik koji pokreće analizu (`#stepToAnalyze`) ne dovrši u 600 s, pa parnost ondje OSTAJE NEIZMJERENA; provjereno je da uzrok NIJE nepodržan modularni Worker (oba motora ga konstruiraju i dobivaju odgovor). Najvjerojatnije je riječ o brzini: dva trivijalna testa u WebKitu ovdje traju 4 minute | **Korisnika ne dira, i to je izmjereno, ne pretpostavljeno:** u cijelom repozitoriju nema nijedne pojave `window.onload` ni `addEventListener('load')`, a boot ide na `DOMContentLoaded` (5 modula). Šteta je ograničena na ALAT: Playwrightov zadani `waitUntil: 'load'` visi, što objašnjava i raniji istek `page.goto` u `mobile-webkit` projektu. `parser-parity.spec.ts` zato koristi `domcontentloaded`, uz bilješku. Raniji zapis ovdje je tvrdio da "neki podresurs nikad ne dovrši učitavanje"; to je POVUČENO, jer Resource Timing pokazuje suprotno | **DOPUNA 2026-09-03: parnost je izmjerena i u WebKitu i u Firefoxu, i DRZI.** Na mirnom stroju (1361 MB slobodno, 1 node proces) WebKit prolazi u 2,7 i 2,3 min u dva uzastopna prolaza, Firefox u 1,6 min; ocjena, broj gresaka i skup nalaza identicni su worker putanji. Raniji istek od 600 s bio je OPTERECENJE STROJA (25 tudjih node procesa), ne kvar: ista provjera uz jedan proces prolazi. Nalaz o `load` dogadaju ostaje, jer je neovisan i reproducibilan; `parser-parity` je promaknut u matricu za firefox i webkit.
| OPS-06, OPS-07, OPS-10, OPS-12 | Podsjetnici: `select('*')` bez ograničenja i bez prozora po datumu (raste s bazom, ne s poslom), pa se slalo PA tek onda upisivao marker. Dva usporedna cron poziva oba bi vidjela `null` i poslala duplikat; ako bi e-mail otišao a upis markera pao, sljedeći bi ga cron poslao ponovno | Prozor po datumu (-2 do +31 dan) i `limit(200)`; marker se postavlja PRVI, uvjetno (`is(col, null)`), pa uspije samo JEDAN pozivatelj. Ako slanje padne, marker se vraća na null. Preostali prozor je obrnut i sigurniji: moguć propušten podsjetnik, ne duplikat |
| OPS-18, OPS-19, OPS-20 | Katedra worker je runove samo ČITAO, pa su dva ticka dispatchala isti skup; serijska petlja s 180 s po runu mogla je trajati do 30 min (Edge toliko ne živi); djelomičan neuspjeh vraćao je 502 pa bi ponovni pokušaj re-dispatchao i uspjele runove | Atomsko preuzimanje UPDATE-om uz `updated_at < cutoff` (lease 10 min, bez nove kolone i migracije); budžet ticka (100 s) zaustavlja PRIJE novog poziva i prijavljuje `deferred`; djelomičan neuspjeh vraća 200, jer se neuspjeli runovi ionako vrate u red kad lease istekne |
| DOCX-21 (dio) | Nije postojala usporedba koja bi otkrila POMAKNUT ili slomljen sadržaj: postojeće Tier 2 provjere samo BROJE elemente (1 tablica, 1 slika), pa ne vide tablicu koja je izgubila stupac ni sliku koja je "preživjela" srušena na nulu | Tier 2 mjeri dimenzije tablica (`3x4`), dimenzije slika (`90x60`) i njihov međusobni REDOSLIJED (`TI`), sve iz živog Worda. Broj STRANICA se namjerno ne uspoređuje: popravak mijenja font, prored i margine, pa je drugačija paginacija očekivana, a ne kvar. Puna vizualna usporedba renderiranih stranica ostaje otvorena |
| DOCX-05 | Odgovor je bio JSON s `docxBase64`, pa su za dokument od 20 MB u istom trenutku živjeli: ulazni bajtovi, rezultat, base64 string (~27 MB) i JOŠ jedna njegova kopija unutar `JSON.stringify` (~27 MB). Edge runtime ima 256 MB | Binarni okvir (duljina + JSON metapodaci + sirovi bajtovi) briše obje kopije stringova, ~54 MB po velikom popravku. Vlastiti okvir, ne HTTP zaglavlje: metapodaci nose changelog i provjeru izvora (kilobajti), a zaglavlja imaju tihe granice od 8–16 KB. **Prijelazno razdoblje je ugrađeno**: server šalje binarno samo kad klijent pošalje `X-Lekta-Response: binary`, inače zatečeni JSON, jer deploy nije atomaran. Oba oblika grade ishod ISTOM funkcijom (`okFromMeta`), a test tvrdi da daju identičan rezultat |
| DOCX-07 | Slot concurrency gatea oslobađao se čim handler vrati odgovor, a NAJTEŽI dio (dva Storage uploada, do 2 × 20 MB) tek je tada kretao u `EdgeRuntime.waitUntil`. Gate je štitio lakši dio posla i puštao nove zahtjeve dok instanca gura desetke megabajta | Slot drži POHRANA i oslobađa ga kad završi. Time nastaje druga opasnost (dva mjesta mogu otpustiti isti slot), pa je uveden `acquire()` koji vraća JEDNOKRATNO oslobađanje: `release()` je branio samo pad ispod nule, ne i da drugi poziv oslobodi TUĐI slot. `src/report/repair-limits.ts` do sada nije imao nijedan test, iako je jedina brana pred paralelnim teškim zahtjevima |
| DOCX-06 | `ConcurrencyGate` je brojač U MEMORIJI JEDNOG IZOLATA, a Edge funkcije se autoskaliraju: uz limit 4 i pet toplih instanci u letu može biti 20 popravaka. Brana koja se množi s brojem instanci nije brana nego dojam brane, i to na najskupljoj operaciji u sustavu | Migracija `0094`: brojač u BAZI (`repair_inflight` + `try_acquire_repair_slot`/`release_repair_slot`), serijaliziran `pg_advisory_xact_lock`-om, jer bi brojanje-pa-umetanje inače bilo TOCTOU. Tablica s redcima, ne integer: proces koji umre ne može dekrementirati brojač, pa bi integer trajno curio; redak ima `started_at` i istekli nestaju sami. Funkcije su SECURITY DEFINER uz `revoke` za `anon`/`authenticated` (pouka iz 0093). **Dok migracija nije primijenjena, RPC ne postoji i kod pada natrag na per-instance gate uz glasan log** — isporuka koda i migracije nisu atomarne, pa bi tvrdo ponašanje rušilo svaki popravak u prozoru između dva deploya |
| **NOVO, izvan audita** | **`repair-docx` i `generate-report` ne bi se UČITALI da su deployani bez bundlanja.** `src/repair/zip-codec.ts`, `src/docx/parser.ts` i `src/report/report.ts` uvozili su relativne module BEZ `.ts` nastavka, što Deno zahtijeva, a CLAUDE.md izričito propisuje. Radilo je samo zato što `scripts/bundle-edge.mjs` (esbuild) razriješi nastavak prije deploya, pa je `supabase functions deploy` bio skrivena mina | Dodani `.ts` nastavci; `check:edge` sada hvata ovu klasu greške umjesto da se otkrije pri deployu |
| **NOVO, izvan audita** | **Link za odjavu u SVAKOM podsjetniku bio je 404.** Poruke su linkale na `${APP_BASE_URL}/odjava-podsjetnika`, a ta ruta ne postoji: nema je kao stranicu, `public/_redirects` ne postoji, `netlify.toml` nema redirect. Nije naškodilo samo zato što su podsjetnici još inertni (bez Resend tajni nijedna poruka nije poslana), ali bi puknulo u trenutku uključenja, i to na obavezi koja mora raditi iz prve | Linka se izravno na Edge funkciju; `UNSUB_PUBLIC_URL` ostaje za ljepši javni URL kad se doda pravi redirect |

### 4A.2b Primijenjeno na produkciju 18.8.2026.

Do 17.8. je ovdje pisalo "napisano, ali ceka primjenu". Zahvat je izveden 18.8.; svaka tvrdnja
ispod provjerena je UPITOM NAD ZIVOM BAZOM, ne izvedena iz koda.

| ID | Sto je izvedeno | Dokaz nad produkcijom |
|---|---|---|
| A26-04 | Dnevnik uskladjen (66 UPDATE-a verzije) i primijenjeno preostalih 27 migracija kroz `supabase db push --linked --include-all` | `schema_migrations`: **94 cetveroznamenkaste verzije, 0 timestampa** (bilo 67 zapisa od kojih 1 cetveroznamenkasta). `npm run migration-identity`: 94/94, nula nepodudaranja |
| A26-10 (dio) | `0093` primijenjena | **Nijedna** `SECURITY DEFINER` funkcija u `public` nije izvrsiva od `anon` (upit nad `has_function_privilege`). `increment_job_view` je time zatvoren |
| A26-10 (dio) | Servisne tablice imaju IZRICIT deny | Svih **17** tablica s RLS-om bez politike ima **nula grantova** za `anon`/`authenticated`. Advisor ih i dalje javlja kao INFO `rls_enabled_no_policy`, ali to je ovdje lazan alarm: deny je izveden povlacenjem prava, ne izostankom politike |
| DOCX-06 | `0094` primijenjena, globalna brana ozivljena | Provjereno uzivo: uz `max=2` treci usporedni zahtjev je odbijen; `anon` ne moze izvrsiti `try_acquire_repair_slot`. Testni redci uklonjeni |
| A26-05 (dio) | Deployano 8 Edge funkcija | Produkcija ima **17 od 21**; 4 su namjerno vani (integrity-check, katedra-agent-worker, preflight-start, preflight-result) |

**Sto od A26-10 OSTAJE otvoreno**, i to su jedina dva stvarna nalaza iz 66 WARN-ova advisora:

- `pg_net` i `vector` su i dalje u shemi `public` (2 x `extension_in_public`). **Nakon mjerenja to
  su dva razlicita nalaza, ne jedan:**
  - `vector` ima 0 ovisnih objekata i **0 stupaca tog tipa u cijeloj bazi**, dakle instalirana je i
    nekoristena. Migracija `0095` je premjesta u `extensions`. **PRIMIJENJENO 18.8.2026.**
    (`supabase db push --linked`, jedna migracija). Provjereno nad bazom nakon zahvata:
    `vector` je u `extensions`, tip se razrjesuje i kvalificirano i NEkvalificirano (jer
    `search_path` baze vec sadrzi `extensions`), dnevnik ima 95 migracija i nula verzija koje
    nisu cetveroznamenkaste. Advisor je pao s 2 na 1 `extension_in_public`.
  - `pg_net` je u `public` samo po `extnamespace`; **svih 15 njezinih objekata zivi u shemi `net`**,
    dakle u `public` od nje nema nicega. `ALTER EXTENSION ... SET SCHEMA` premjestio bi CLANOVE, pa
    bi `net.http_post` nestao pod tim imenom, a 2 cron posla ga zovu upravo tako (uz Supabaseove
    interne webhookove). Zahvat bi zamijenio upozorenje koje ne opisuje stvarnu izlozenost za tiho
    pokvaren cron. **SVJESNO PRIHVACENO ODSTUPANJE**; advisor ce ga i dalje javljati i to je tocno,
    ali mjeri deklarirani `extnamespace`, ne gdje su objekti. Potvrdjeno nakon primjene `0095`:
    `pg_net` je i dalje u `public`, njezine 4 `http*` funkcije su i dalje u shemi `net`, a svih 11
    aktivnih cron poslova je netaknuto.
- 13 x `authenticated_security_definer_function_executable`. Pregledano pojedinacno: **12 pripada
  Katedra povrsini** (`*_agent_run`, `*_agent_payload`, `completion_*`), ciji worker nije deployan,
  a 13. je `unsubscribe_own_deadline_subscription`, koji po namjeni MORA biti pozivljiv od
  prijavljenog korisnika za vlastitu pretplatu. Nijedan nije dosezan od `anon`.

Preostalih 50 WARN-ova (`auth_allow_anonymous_sign_ins`) svodi se na **11 politika** koje nemaju
izricit `TO`, pa im `pg_policies` prijavljuje `{public}`. Od tih 11 ih je **9 vezano na
`auth.uid()`**, sto za `anon` ne vraca nijedan redak. Preostale dvije su namjerno javne:
`products_select_active` (katalog koji paywall treba procitati prije prijave) i `jobs_public_read`
(tablica dijeljenog projekta, ne Lektina, vidi PROD-05). Nalaz je dakle higijena (`TO authenticated`
umjesto podrazumijevanog), ne otvorena rupa.

| ID | Sto JOS ceka | Gdje je |
|---|---|---|
| A26-05 | Staging se gradi iznova iz produkcije i dobiva svih 21 Edge funkciju | `docs/deploy/MIGRATION_IDENTITY.md`, korak 5 |
| A26-02, A26-03 | Mapiranje `mor_product_id` i ispravak dominiranog cjenika kroz `set_product_price` | `docs/GO_LIVE_NAPLATA.md` §3.2 i §3.3 (radnja vlasnika) |
| A26-10 | `pg_net`/`vector` iz `public` u zasebnu shemu | nema migracije |

### 4A.2c Ispravak zapisa: A26-06 je bio zatvoren POGRESNO

U 4A.2 stoji da je `master` zasticen uz required checks `build-gate`/`conformance-matrix`/`check`.
Zastita jest aktivna, ali je popis konteksta bio **neispravan i zato stetan**: `build-gate` je
matrix job, pa GitHub nikad ne prijavljuje golo ime nego `build-gate (20)` i `build-gate (24)`.
Kontekst koji se nikad ne prijavi ostaje trajno "pending", pa je `mergeStateStatus` svakog PR-a
zauvijek `BLOCKED` (potvrdjeno na PR #39, gdje su SVE provjere zelene). Review nije bio uzrok:
trazi se 0 odobrenja.

Ispravan popis je `check`, `ux-gate`, `build-gate (20)`, `build-gate (24)`, `conformance-matrix`.
`ux-gate` se dodaje jer je upravo on uhvatio stvaran kvar koji je retry dotad gutao (TEST-10), pa
bi bilo nedosljedno da ostane neobavezan. **Zahvat je radnja vlasnika** (mijenja postavke
repozitorija) i jos nije izveden.

Pouka je opcenitija od ove jedne postavke: zastita koja je "ukljucena" nije dokaz da radi. Required
check se mora potvrditi nad STVARNIM imenima koja workflow prijavljuje, isto kao sto se migracija
potvrdjuje upitom nad bazom, a ne citanjem datoteke.


### 4A.3 Nalazi audita koji NISU izdržali provjeru

Navedeni su namjerno: dokument koji prepisuje tuđe tvrdnje bez provjere sam postaje izvor drifta.

| Tvrdnja audita | Stvarno stanje |
|---|---|
| "Nepoznat `workType` tiho se pretvara u završni rad" | NETOČNO. `repair-docx/index.ts:222` odbija s 400 (`isReportWorkType`). Fallback postoji samo kao `suggestedWorkType` u 409 grani |
| "Copy tvrdi da doslovni tekst ne ulazi u metapodatke, a ulazi" | DJELOMIČNO. Pravni tekst (`src/legal/legal-content.ts:109`) pošteno navodi naslov, autora i strukturu naslova. Kontradikcija postoji samo u marketinškom copyju (`index.html:6`, `:2055`). K tome je `parsedStructure` na serveru funkcionalno mrtav (samo presence-check), pa je ispravan popravak brisanje polja |
| "Staging zaostaje za produkcijom (~0070 naspram 0085)" | OBRNUTO. Staging je ISPRED produkcije (105 naspram 67 migracija) |
| "Produkcijska migracijska povijest završava oko 0061" | GORE od toga. U produkciji postoji samo jedna četveroznamenkasta verzija (`0053`); numeracija praktički ne postoji |
| "`field-render` provjerava samo ZIP magic byteove" | DJELOMIČNO, i pogrešna meta: `field-render:27` provjerava punih 4 bajta. Slabija je `repair-docx:218` s 2 bajta |
| "FAQ schema je ručno duplicirana pa se vidljivi FAQ i JSON-LD mogu razići" (UX-08) | DJELOMIČNO. Nisu generirani iz istog izvora, to stoji, ali `tests/faq-jsonld.test.ts` već čuva sinkronizaciju i pada kad se raziđu (povod mu je bio točno takav slučaj). Rizik je zato manji nego što nalaz sugerira |
| "Repair E2E stvarno pada u CI-ju" | NEPOTVRĐENO iz CI-ja (GitHub Actions API nedostupan pri pregledu). Potvrđen je samo mehanizam koji to omogućuje, vidi A26-13 |

---

## 5. Repair Engine, pregled

Repair Engine je bio predmet zasebnog adversarijalnog audita 25.7.2026.
(`AUDIT_REPAIR_ENGINE_2026-07-25.md`, 16 dimenzija, 216 kandidata, 141
CONFIRMED) i pripadnog plana faza (`PLAN_REPAIR_REMEDIATION_2026-07-25.md`,
Faze 0 do 7). Nijedan od ta dva dokumenta nije ažuriran otkad je izvršenje
plana krenulo, pa je slika u njima danas netočna. Ovo poglavlje je
rekonstruirano iz `git log` (25. do 28.7., grana `audit/remediation-2026-07-16`)
i izravne provjere koda, ne iz teksta plana.

### 5.1 P0 (gubitak sadržaja/korupcija), oba RIJEŠENA

| ID | Opis | Commit | Dokaz |
|---|---|---|---|
| RE-01 | `empty-paragraph-fixer` brisao odlomak čiji je jedini sadržaj OMML jednadžba (`m:oMath`/`m:oMathPara`, tekst u `<m:t>` ne `<w:t>`) | `16cb20b` | `src/analysis/paragraph-cleanup.ts` sad eksplicitno štiti `m:oMath(Para)?`; regresijski testovi u `paragraph-cleanup.test.ts` (blok, inline i 3 uzastopne jednadžbe) |
| RE-02 | `upsertChild` mogao upisati atribut u ZATVARAJUĆI tag kod uparenog praznog elementa (`<name></name>`), dajući malformed XML | `089cd11` | `src/repair/xml-patch.ts`, komentar i grananje eksplicitno referenciraju RE-02: atribut ide isključivo u otvarajući tag |

### 5.2 P1, status po ID-ju

| ID | Opis | Status | Commit |
|---|---|---|---|
| RE-03 | Prored/poravnanje/razmak tvrdo ciljali literalni "Normal" stil, no-op na LibreOffice/Google Docs/hrvatski Word | RIJEŠENO | `6705276` |
| RE-04 | Poravnanje broja stranice mrtvo (gate `=== true` umjesto stringa) | RIJEŠENO | `2c14199` |
| RE-05 | Umetanje numeracije od Uvoda unosilo novi prekršaj poravnanja | RIJEŠENO | `05390a3` |
| RE-06 | 205/395 profila (uklj. SVI FPZG i Pravo) nemaju nijedan `autoFixable` ruleEntry | **OTVORENO** (podatkovni zadatak, veliki opseg) | nema commita; Faza 6 plana |
| RE-07 | `patchFooterPageAlignment` nije radio kad Word izostavlja `w:jc` | RIJEŠENO | `55572a3` |
| RE-08 | Velika slova naslova prepoznavala samo literalni "Heading{n}" | RIJEŠENO | `80a46eb` |
| RE-09 | `toCroatianUpper` kvario heksadecimalne XML entitete | RIJEŠENO | `e71b1b7` |
| RE-10 | Naslov unutar `w:pPrChange` (track changes) tretiran kao živi | RIJEŠENO | `083272b` |
| RE-11 | Prazan odlomak s vidljivim `pBdr`/`shd`/`numPr` (potpisne linije) brisan | RIJEŠENO | `c1388f5` |
| RE-12 | Odlomci s tracked-changes/comment markerima brisani kao "prazni" | RIJEŠENO | `20458c9` |
| RE-13 | `<w:tab/>` s leaderom (potpisna linija) brisan | RIJEŠENO | `0f7be85` |
| RE-14 | Front-matter zaštita naslovnice pucala na "Naslov"/"Podnaslov" stilu | RIJEŠENO | `6f93136` |
| RE-15 | Deep čišćenje skidalo prored s uvučenih blok-citata | RIJEŠENO | `be325c8` |
| RE-16 | Odlomak s inline `w:sdt` (Zotero/Mendeley) preskočen cijeli u deep čišćenju | RIJEŠENO | `e045587` |
| RE-17 | Plaćeni slot trošen prije `applyFixers`, nije se vraćao na pad/nula-izmjenu | RIJEŠENO | `94e28a2` (Faza 4) |
| RE-18 | Otisak naplatnog gatea iz klijentske meta, ne uploadane datoteke | RIJEŠENO | `94e28a2` |
| RE-19 | Serverski panel primjenjivao section-insert bez traženog potvrdnog koraka | RIJEŠENO | `94e28a2` |
| RE-20 | Dvoklik na "Popravi sve" mogao pokrenuti dva paralelna uploada | RIJEŠENO | `94e28a2` |
| RE-21 | `footnoteSpacingFixer` razrješavao stil fusnota samo po točnom "FootnoteText" | RIJEŠENO | `fffae27` |
| RE-22 | `patchDefaultFont` korak 3 mogao upisati font izvan `rPr` | RIJEŠENO | `058a6f9` |
| RE-23 | Self-closing `w:rPrDefault` davao lažni `applied:true` bez izmjene | RIJEŠENO | `5d19abf` |
| RE-24 | `maskElement`/`findStyleBlock` nisu pokrivali self-closing oblik | RIJEŠENO | `ae26f71` |
| RE-25 | O(n²) skeniranje sidra po tekstu (~10s na 4000 odlomaka) | **OTVORENO** | nema commita; Faza 7.1/7.2 |
| RE-26 | `applyFixers` nije imao try/catch po fixeru, jedan pad ruši cijelu bateriju | RIJEŠENO | `689247c` |
| RE-27 | `runFixer` upisivao `NaN` u XML za prazne parametre | RIJEŠENO | `fac26a8` |
| RE-28 | Zip-codec default budžet 64MB odbijao realne radove pune slika | **OTVORENO** | nema commita; Faza 7.3 |
| RE-29 | Golden harness tiho preskakao 4/16 fixera | **OTVORENO** | nema commita; Faza 0.1 |
| RE-30 | `patchSectionPageNumbering` mogao brojati fantomski `sectPr` unutar `pPrChange`/komentara (PLAUSIBLE, ne CONFIRMED) | **OTVORENO** | nema commita; Faza 3.5 |
| RE-31, 34, 35, 37, 38, 39, 40, 42, 45 | Poštenje UX povratne informacije (labele, Escape zatvara modal, download bez popup-blocka, itd.) | RIJEŠENO | `55fa66e` (Faza 5) |
| RE-32, RE-33 | Vezano uz server/naplatu | RIJEŠENO | `94e28a2` |
| RE-36, RE-41 | Razdvajanje "već usklađeno" od "nije bilo moguće" | **DJELOMIČNO** (9/16 fixera dobilo signal, `xml-patch.ts` nije dirano) | `55fa66e`, vidi commit napomenu |
| RE-43 | `CHECK_TITLES`/fixer mapa bez tripwire testa | RIJEŠENO | `e059ce3` |
| RE-31..45 ostatak (P2 izbor iz izvornog auditnog dokumenta) | Sirovi slugovi u UI, "0 izmjena"="Popravljeno" i sl. | Većina RIJEŠENA kroz `55fa66e`, provjeri pojedinačno prije oslanjanja | `55fa66e` |
| ~99 P3 nalaza | Bili u `scratchpad/audit/p3.md`, nikad uneseni u čitljiv korpus | **NEPOZNATO**, ne postoji izvor za provjeru | N/A |

**Zaključak za ovo poglavlje**: rizik profil Repair Enginea je danas
bitno bolji nego što bilo koji postojeći dokument tvrdi. Preostaje: RE-06
(najveći, podatkovni: proširiti `autoFixable` pokrivenost profila),
RE-25/RE-28/RE-29 (performanse i test-mreža), RE-30 (nizak rizik, PLAUSIBLE),
i verifikacija da RE-36/RE-41 doista pokrivaju preostalih 7/16 fixera.
`docs/AUDIT_REPAIR_ENGINE_2026-07-25.md` i `docs/PLAN_REPAIR_REMEDIATION_2026-07-25.md`
su obrisani jer je njihov sadržaj prenesen ovamo; za pun izvorni tekst
nalaza (RE-31..45 P2 opisi, metodologija D1-D16) vidi git povijest.

### 5.3 Kritični put popravka (arhitektura, 28.7.)

Commit `1329c43` (danas) izdvojio je provjeru izvora (`source-check`) u
zaseban, usporedan Edge poziv (ne blokira upload), a pohranu u "Moji
popravci" prebacio u `EdgeRuntime.waitUntil` (`storagePending` na
klijentu). Ovo NE zatvara nijedan RE-ID iz gornje tablice, riječ je o
odvojenoj arhitekturnoj promjeni (kritični put/latencija), dokumentiranoj u
memoriji projekta i generiranom `docs/REPAIR_RECIPE.md`.

---

## 6. Ekran rezultata (UX), preostalo

Izvor: `docs/audit/RESULT_EXPERIENCE_AUDIT_2026-07-23.md` (stvarna analiza
jedne fixture u Chromiumu). Djelomično adresirano commitom `ff660d7`
(25.7., "preuzimanje kao izričit gumb, prilozi na novoj stranici, 'Zašto
<ocjena>?', popravci pregleda dokumenta").

| ID | Opis | Prioritet | Status |
|---|---|---|---|
| RESULT-01 | Ocjena (score) izgleda kao izjava o spremnosti za predaju | P0 | **RIJEŠENO (28.7., nadograđeno na `ff660d7`).** `renderPhaseTwoResultViews` (vec u `ff660d7`, ali dokumentacija to nije znala do danas) vodi tekstom "Što prvo napraviti" i statusom "Nije spremno za predaju / Tehnička ocjena NE potvrđuje spremnost" ODVOJENO od broja; live-testirano. Otkriven i popravljen usput: "Zašto \<ocjena\>?" transparentni raspis je od `ff660d7` bio TIHO NEVIDLJIV (Phase Two je prepisivao cijeli `#resultGuide` i brisao ga bez traga greške); sad je vraćen kao jedini pisac istog elementa, vidi poglavlje 6a |
| RESULT-02 | Ručna promjena statusa nalaza sakrije kritičan nalaz bez undo | P0 | **RIJEŠENO (28.7.)**: `src/ui/finding-view-model.ts` odvaja `open`/`confirmed`/`ignored` (nikad tiho "riješeno"); `confirmed` NE nestaje iz `topFindings` (samo `ignored` se izdvaja, uz eksplicitan razlog koji korisnik upisuje); oba statusa imaju "Poništi" (`data-finding-reopen`). Ovo je bilo vec izgradjeno u WIP-u iz `ff660d7`, samo dokumentacija nije stigla do toga. Dodano 28.7.: `ignored` sad ima isti tretman kao `confirmed`, toast + on-card napomena da se ocjena ne mijenja i da je nalaz izdvojen iz tri najvažnija koraka (`wireFindingCards` u `app.ts`, `finding-status-note` u `finding-view-model.ts`); testovi u `tests/finding-view-model.test.ts` |
| RESULT-03 | "Automatski popravi" ne radi ono što obećava | P0 | **RIJEŠENO (28.7.), live-testirano.** Nova korelacija nalaz→popravak preko `matchKeys` (naslov checka/issuea): svaka `RepairableItem` u `src/ui/repair-items.ts` sad nosi `matchKeys` (naslov(i) checka čiju povredu popravlja), `FindingViewModel` nosi isto (`issue.title` + upareni `check.title`, `src/ui/finding-view-model.ts`). Nova čista funkcija `pickTargetItem(matchKeys, items)` (jedinično testirana, uklj. integracijski test sa stvarnim `pageNumberingRepairableItem`) nalazi točno onu stavku koja odgovara kliknutom nalazu. `data-finding-repair` sad prosljeđuje `finding` u `scrollToRepairPanel(r, finding)` (`app.ts`), koja: (a) kad je stavka nađena u već-mountiranom panelu (`data-rule-id` atribut na `<li>`/text-item redu), scrolla je u vidokrug, dodaje jednokratni highlight (`.lekta-repair-panel__item--target`, `repair-panel.css`), prisilno je označi (SAMO glavne stavke, ne one koje mijenjaju autorov tekst) i pomiče fokus na nju uz toast "Otvoren je popravak za: \<label\>."; (b) kad stavka NE postoji za ovaj dokument, honest toast umjesto tihog slijetanja na nepovezanu stavku: "Ovaj popravak trenutno nije ponuđen kao automatska stavka za ovaj dokument. Pogledaj cijeli popis ispod." **Live-testirano Playwrightom** (`fer-diplomski-prazni-odlomci.docx`): klik na "Provjeri rimsku i arapsku numeraciju" danas ispravno prepoznaje da ovaj dokument nema detektabilan split sekcija za numeriranje i prikazuje upravo tu honest poruku (umjesto da tiho označi nepovezanu "pretvori Sadržaj u TOC polje" stavku, kako je radilo prije popravka). Uspješan match-i-highlight put dokazan jedinično (`tests/repair-items.test.ts`, `tests/finding-view-model.test.ts`), DOM/vizualni dio dokazan čitanjem+buildom (live-dokazivanje kroz sve tipove nalaza ometano nestabilnošću dev servera zbog paralelne sesije koja je istovremeno mijenjala `data/profiles/**`, nevezano uz ovaj kod) |
| RESULT-04 | Desktop faksimil gubi prekidač Čitljivo/Faksimil zbog CSS-a (sticky zoom traka prekriva) | P0 | RIJEŠENO (`ff660d7`, `#previewZoomBar` više nije sticky, z-index popravljen) |
| RESULT-05 | Profilni izvor izgleda kao dokaz za SVAKI nalaz na kartici | P0 | **RIJEŠENO** (vec u WIP-u iz `ff660d7`, potvrdjeno citanjem koda 28.7.): `finding.source` se u `findingCardHtml` prikazuje SAMO kad `source.exact===true`; `buildFindingViewModels` danas taj flag postavlja uvijek na `false` (nema jos podatkovnog modela za izravnu vezu pravilo->izvor), pa se izvor NIKAD ne ponavlja po karticama; profilni kontekst (ista poveznica koju je audit uhvatio) prikazuje se JEDNOM, u `#profileNote` prije popisa nalaza (`updateProfile()`), ne po nalazu. Regresijski test vec postoji: `tests/finding-view-model.test.ts` provjerava `not.toContain('Kontekst profila')` na kartici. Nije dodan tekst "izvor nije povezan" na svaku karticu (audit preporuka) jer bi to danas znacilo isti redak na SVIM karticama (exact je uvijek false), sto ponovno uvodi gustocu/duplikat koju RESULT-06 kritizira; namjeran izbor da se blok jednostavno izostavi dok ne postoji stvaran per-pravilo izvor |
| RESULT-06..11 | 4 sloja dupliciranog sadržaja; mobilni prvi ekran bez jasne akcije; CTA nazivi zavaravaju; metapodaci pomiješani s greškama; status/score bez jasnog odnosa; serverski popravak dolazi nakon poruke o privatnosti | P1 | **RIJEŠENO, live-testirano 28.7.** Svih 6 je već bilo riješeno kroz "Fazu 2/3" (`renderPhaseTwoResultViews`/`renderPhaseThreeRepairEntry`), bačenu kao WIP u `ff660d7` (25.7., 2 dana nakon audita), samo dokumentacija nikad nije uhvatila taj commit. Vidi poglavlje 6a za dokaz po stavci i za čišćenje mrtvog koda otkriveno usput |

Vanjski audit od 27.7. (poglavlje 6.5 i 6.7 tog dokumenta) neovisno je
potvrdio istu klasu problema (gusto sučelje, AutoFix CTA trenje) ali
opisao KONKRETAN AutoFix CTA bug (drugi klik potreban za otvaranje panela)
koji **više nije reproducibilan**: `scrollToRepairPanel` (`src/ui/app.ts`)
danas u jednom pozivu otvara detalje, skrola i fokusira gumb, na PRVI klik
(commit `576b87e`, 20.7., prije reviewanog commita vanjskog audita). Postoji
mrtav, nikad ožičen gumb `data-triage-repair` u `src/ui/triage-view.ts`
(funkcija `triagePanelHtml` se nigdje ne importa), koji nije taj problem.

### 6a. RESULT-06..11: dokaz po stavci, čišćenje mrtvog koda, 3 usput otkrivene i popravljene regresije

Live-testirano Playwrightom (`fer-diplomski-prazni-odlomci.docx`) protiv
`renderPhaseTwoResultViews`/`renderPhaseThreeRepairEntry` u `src/ui/app.ts`:

- **RESULT-06** (4 sloja duplikata): stari "Plan ispravaka" tab trajno skriven
  (`$('#tabbtn-action')?.classList.add('hidden')`); jedan objedinjeni popis
  nalaza s 7 filtera (Problemi dokumenta/Blokatori/Dorade/Ručna provjera/
  Ograničenja analize/Ručno provjereno/Zanemareno).
- **RESULT-07** (mobilni ekran bez CTA): "Što prvo napraviti" + jedan primarni
  CTA (`guideOpenPreview`/`guideOpenPriority`).
- **RESULT-08** (zavaravajući "Otvori označeni pregled"): CTA sad glasi
  "Otvori označeno mjesto u dokumentu" SAMO kad postoji `anchored` nalaz.
- **RESULT-09** (metapodaci pomiješani s greškama): `#issueCountLabel`
  ispisuje "N problema dokumenta, M ograničenja analize" odvojeno; potvrđeno
  live da filter "Ograničenja analize" prikazuje isključivo `kind:'limitation'`.
- **RESULT-10** (status/score bez odnosa): `#resultReadiness` dobiva raspis
  "X blokatora, Y dorada, Z ručnih provjera" uz status spremnosti.
- **RESULT-11** (server-repair skriven do klika): tekst "Dokument se pritom
  šalje na server radi popravka i pohranjuje dok ga ne obrišeš" stoji na
  samom `#repairEntry` CTA-u, prije ijednog klika (`renderPhaseThreeRepairEntry`,
  RE-34).

**Čišćenje mrtvog koda (isti prolaz, `src/ui/app.ts`):** tri sloja renderiranja
su postojala usporedno (stari `renderResultGuide`/`renderActionPlan`/
`renderIssues`, posredni `renderUnifiedActionPlan`/`renderUnifiedIssues`, i
stvarni `renderPhaseTwoResultViews`), pri čemu su prva dva sloja bila
BEZUVJETNO pregažena trećim na svakom renderu (pisala u DOM, odmah izbrisano).
Uklonjeno: sve 5 starih/posrednih funkcija, njihovi pozivi iz `renderTriage`/
`refreshFindingViews`/`renderResult`, mrtva `_triageFilter` varijabla (nikad
čitana), i dva zastarjela `#issueFilters` onclick ožičenja koja su referencirala
uklonjene funkcije. `renderTriage` sveden na `renderReadinessHeader + renderPhaseTwoResultViews`.

**3 regresije otkrivene i popravljene TIJEKOM ovog čišćenja** (sve su bile
tiho aktivne već od `ff660d7`, 25.7., ne od danas):
1. `#resultGuide` počinje s `class="hidden"` u `index.html`; stara
   `renderResultGuide` je to čistila, `renderPhaseTwoResultViews` nikad nije
   imala svoj `classList.remove('hidden')`. Bez ovog popravka bi cijeli
   "Što prvo napraviti" blok ostao NEVIDLJIV usprkos ispravnom innerHTML-u
   (uhvaćeno live testom, ne statičkim čitanjem).
2. "Zašto \<ocjena\>?" (`scoreBreakdownHtml`) i "Podijeli ocjenu" (`shareScore`,
   `guideShareScore`) su živjeli isključivo u staroj `renderResultGuide`, koja
   je pisala u `#resultGuide` PRIJE nego ga `renderPhaseTwoResultViews`
   bezuvjetno prepiše: oba obilježja su bila tiho nevidljiva otkad je Faza 2
   uvedena. Sad su ugrađena izravno u `renderPhaseTwoResultViews`.
3. `suggestTool` (naslovnica/izjava/literatura/kartice/citat CTA po nalazu,
   `src/ui/tool-suggestions.ts`) je bio ožičen ISKLJUČIVO u staroj
   `renderActionPlan`, koja je pisala u `#actionPlan` unutar trajno skrivenog
   `#tab-action`: CTA je bio nedohvatljiv i PRIJE ovog čišćenja. Otkriveno
   preko `tests/tool-suggestions.test.ts` source-tripwirea (koji je ispravno
   pao kad je `renderActionPlan` uklonjena). Preseljeno u
   `finding-view-model.ts` (`FindingViewModel.tool`, računa se u
   `buildFindingViewModels` preko novog `settings`/`selection` konteksta na
   `FindingResultInput`), prikazano u `findingCardHtml` na SVAKOM mjestu gdje
   se nalazi renderiraju (triage, svi nalazi), umjesto samo u mrtvom planu.
   Live-testirano: 7 `.action-tool` CTA-ova ispravno prikazano na stvarnom
   dokumentu, uklj. parametriziranu naslovnicu (`?fakultet=fpzg&razina=diplomski&smjer=...`).

Testovi: `tests/finding-view-model.test.ts` (+2 nova, `tool` polje),
`tests/tool-suggestions.test.ts` (source-tripwire premješten na
`finding-view-model.ts`). `npm run check` zelen (vidi promjenjivi zapisnik).

---

## 7. Poznati preostali UX nalazi izvan ekrana rezultata

| ID | Opis | Prioritet | Status |
|---|---|---|---|
| Potvrda profila (novi, 27.7.) | `applyDetectedContext` (`src/ui/app.ts`): kad `ctx.program` nije prepoznat (null), select ostaje na alfabetski prvom programu (`populatePrograms`), ali kod je BEZUVJETNO postavljao `_profileConfirmed=true`, gaseći `needsProfileConfirmation` gate koji bi inače tražio potvrdu za verificirani profil | **P1** | **RIJEŠENO (28.7.)**: novi eksportirani `isConfidentDetection(ctx)` u `src/ui/profile-detect.ts` vraća `true` samo kad je `ctx.program` stvarno prepoznat; `applyDetectedContext` sad postavlja `_profileConfirmed=isConfidentDetection(ctx)`. Regresijski testovi u `tests/profile-detect.test.ts` (pozitivan slučaj, slučaj "fakultet prepoznat, program nije", `null` ulaz). `npm run check` zelen (196 datoteka, 2768 testova) |
| ux-02 / ux-07 (Jak default profil, nesklad limita) | Default FPZG/Politologija/Diplomski; auto-detekcija samo za unizg; dropzone tvrdi 50MB dok mobilni cap je 20MB | P2 | DJELOMIČNO (BL-P0-05-8 potvrda profila i BL-P0-05-9 graduirani prikaz limita po uređaju su odrađeni prema `AUDIT_STATUS_2026-07-11.md`; gornji "Potvrda profila" nalaz koji je otvarao istu rupu za slučaj neprepoznatog studija je sad RIJEŠEN) |
| ux-01 | Nigdje se eksplicitno ne kaže da Lekta NIJE provjera plagijata | P1 | OTVORENO, nema poznatog popravka teksta |
| accessibility-03..14 (12 preostalih P2/P3) | Težina nalaza samo bojom, forced-colors fokus, modal nije inert, nema axe u CI, tablica bez scope, spinner bez reduced-motion, ARIA menu desink, mali touch ciljevi, nizak kontrast fokusa, preskok h-razina, dropzone ugniježđena interaktivnost, tema bez aria-pressed | P2/P3 | OTVORENO (accessibility-01 skip-link i accessibility-02 fokus/najava nakon analize su RIJEŠENI, `BL-P1-01`/`BL-P1-02`) |
| performance-02, 03, 04, 06, 07, 08 | Draftovi+source-registry (1,45MB) samo za advisory listu; DOCX/PDF motor eager na landingu; nema prekid analize; nema immutable cache za `/assets/*`; font subseting; cijela datoteka u memoriji | P2/P3 | OTVORENO (`performance-01`, glavni chunk 2,4MB/369KB gzip, je RIJEŠEN light/heavy splitom, danas ~97KB gzip) |
| `docs/audit/PERFORMANCE_OPTIMIZATION_PLAN_2026-07-24.md` (bundle lazy-load plan) | Cilj: smanjiti glavni bundle 20 do 35KB gzip lazy-loadanjem legal-content, repair-history, preflight-panel, repair-panel, repair-client, auth/session, checkout | P2 | DJELOMIČNO: `repair-client`, `repair-history`, `auth/session`, `checkout`, `preflight-panel` su danas lijeno učitani (`src/ui/app.ts`, `loadRepairClient`/`loadRepairHistoryClient`/`loadAuthClient`/`loadCheckoutClient`, dinamički `import('../preflight/preflight-panel')`); `repair-panel` i `legal-content` NISU (statički import na vrhu `app.ts`) |
| seo-01..08 | Nekonzistentan default origin u 2 generatora (`lekta.hr` vs `lektahr.netlify.app`), tanki near-duplicate citatne stranice, tool stranice bez canonical/og:url, nema og:image, favicon samo na indexu, sitemap higijena | P1/P2/P3 | seo-01 (origin) DJELOMIČNO (BL-P0-01-4 origin-guard riješen za live deploy; ostaje footgun za build bez env varijable); seo-07 (404 stranica) RIJEŠEN (`public/404.html`); ostali OTVORENO |
| Broj "mogućih problema" vs broj trijažnih nalaza (npr. "15 vs 14") | `findingsFor()`/`metricIssues` (UI) broji iz `result.issues`; `src/analysis/triage.ts:buildTriage()` neovisno broji `counts.total` iz `result.checks` vlastitim `isFinding()` predikatom | P2 | DJELOMIČNO: uzrok koji je zabilježio interni audit 23.7. (advisory stavke ulazile u isti broj) je RIJEŠEN (`findingKind()` u `src/ui/finding-view-model.ts` ih danas isključuje kao `kind:'limitation'`), ali arhitektura i dalje ima DVA neovisna brojača bez garancije podudaranja; mismatch je i dalje moguć |

---

## 8. Sigurnost, preostalo

Root `SECURITY_AUDIT.md` (14.7., shema `LEKTA-SEC-01..07`) bio je aktualni
izvor istine i zamijenio je stariji `docs/audit/SECURITY_AUDIT.md` (10.7.,
shema `security-*`). Oba su obrisana, status ovdje.

| ID | Opis | Prioritet | Status |
|---|---|---|---|
| LEKTA-SEC-01 | `integrity-check` "full" bez kvote/idempotency/timeouta | High | RIJEŠENO (AUD-22/29) |
| LEKTA-SEC-02 | Retencija (pg_cron) nije bila dokazivo aktivna | High | RIJEŠENO (AUD-18/19/30, fail-closed) |
| LEKTA-SEC-03 | Preflight može premašiti CPU/mem budžet | Medium | DJELOMIČNO (busy-check + concurrency guard riješeno; CPU kill dretve ostaje "needs-decision") |
| LEKTA-SEC-04 | XML parser bez DTD/entity obrane | Medium | RIJEŠENO (AUD-31/39, `_xml_root` DOCTYPE/ENTITY guard) |
| LEKTA-SEC-05 | Preširok CORS (`*`) na autenticiranim funkcijama | Medium | RIJEŠENO (AUD-24/33, `corsHeadersFor` allowlist) |
| LEKTA-SEC-06 | Checkout bez server rate limita | Low | RIJEŠENO (AUD-23/35, dnevni cap) |
| LEKTA-SEC-07 | CI bez secret scanning/SAST | Low | RIJEŠENO (AUD-47, gitleaks job u `security-audit.yml`) |
| security-04 (stariji, 10.7.) | `verify_jwt` nije zakovan po funkciji u configu | P3 | OTVORENO |
| security-06 (stariji) | Purge RPC-ovi (`purge_old_report_generations`, `purge_faculty_request_ip`) nisu revocani od public/anon | P3 | OTVORENO (posljedica danas bezopasna, RLS odbija promjenu) |
| P0-02b (dependencies-01, `LAUNCH_BLOCKERS.md`) | 8 Edge funkcija uvozi `@supabase/supabase-js` s `esm.sh` bez pina/`deno.lock` | P1 | Status nepoznat u ovom prolazu, treba provjeru `supabase/functions/*/index.ts` importa i postoji li `deno.lock`; ovo je jedini P0-02 podnalaz koji nijedan naknadni dokument ne potvrđuje kao zatvoren |

### 8.1 Novi production audit, 4.8.2026.

Ovo su nalazi izravno provjereni na produkcijskom projektu
`zrrjttizjyfcxmcpgzml`, ne samo iz lokalnog koda.

| ID | Opis | Prioritet | Status i dokaz |
|---|---|---|---|
| PROD-01 | Klijent iz `repairEndpoint` izvodi `/source-check`, ali funkcija nije deployana | P1 | **RIJEŠENO**: `source-check` je deployan kao production Function, `verify_jwt=true`, a `OPTIONS https://zrrjttizjyfcxmcpgzml.supabase.co/functions/v1/source-check` sada vraća 200. |
| PROD-02 | Produkcijski `send-reminders` je stari, javno okidljiv deploy | P1 | **RIJEŠENO**: deployana je lokalna verzija s `isCronAuthorized` i `REMINDER_CRON_SECRET`; neautorizirani POST sada vraća 401. Generirana je nova cron tajna, spremljena samo u Supabase secrets, a postojeći cron poziv je ažuriran da je šalje. |
| PROD-03 | Produkcijski `send-reminders` ne podržava novih pet razina podsjetnika | P1 | **RIJEŠENO**: produkcijska shema sada ima svih pet markera (`30d`, `14d`, `7d`, `72h`, `1d`), insert policy provjerava da su svi prazni, a `send-reminders` je deployan u verziji 8. |
| PROD-04 | Produkcijski `create-checkout` zaostaje za lokalnim server-side tier gateom | P1 prije naplate | **RIJEŠENO**: deployana je lokalna verzija s `checkoutMismatch`/`tier_mismatch`; bundling je dodatno popravljen eksplicitnim `.ts` importima. Endpoint bez JWT-a vraća 401. |
| PROD-05 | Produkcijska baza i repo nisu jedan reproducibilan migration source of truth | P1 operativno | **POTVRĐENO, OTVORENO**: produkcija ima 56 zapisa u `supabase_migrations.schema_migrations`, repo ima 38 lokalnih migracija; produkcija dodatno sadrži `academic_suite`, `completion_app`, `jobs` i `record-completion-check` objekte koji nisu u ovom repozitoriju. Treba odlučiti je li Supabase projekt namjerno dijeljen i dokumentirati granicu ili ga razdvojiti. |
| PROD-06 | Supabase Security Advisor i dalje vidi higijenske rizike | P2 | **POTVRĐENO, neujednačene težine**: `generate_referral_code` i `purge_old_report_generations` imaju mutable `search_path`; `pg_net` je u `public`; Auth zaštita od procurjelih lozinki je isključena. `increment_job_view` je javno izvršiva SECURITY DEFINER funkcija, ali pripada tablici `jobs` iz drugog sustava i nije dio Lekta koda. |
| PROD-07 | Staging preflight funkcije imaju hardkodirani production origin | P2 staging | **LOKALNO RIJEŠENO, DEPLOY ODGOĐEN**: `preflight-start` i `preflight-result` sada čitaju `ALLOWED_ORIGIN` kao zarezom odvojenu listu, uz production fallback. Staging backend je pauziran, pa se deploy radi pri ponovnom uključivanju staginga. |

Status nakon sanacije 4.8.2026.: PROD-01 do PROD-04 su riješeni i potvrđeni production smoke testom. PROD-05 ostaje otvoren kao širi migration drift. PROD-06 je djelomično riješen: production funkcijama `generate_referral_code` i `purge_old_report_generations` postavljen je `search_path = public`, a purge RPC-u opozvan je public EXECUTE; preostaju `pg_net`, leaked-password zaštita i javna funkcija iz drugog sustava. Leaked-password zaštita je provjerena, ali Supabase je odbija na trenutnom planu, dostupna je na Pro planu i višem. PROD-07 je lokalno riješen, a deploy čeka ponovno uključivanje staginga.

Production end-to-end test 4.8.2026.: anonimna sesija 200, `source-check` 200, `repair-docx` 200 sa stvarnom promjenom (`changelogCount=1`), zapis `storagePending` postao vidljiv u povijesti nakon čekanja, brisanje je vratilo 200, a naknadna provjera potvrdila je nula redaka i nula Storage objekata. Vraćeni DOCX prošao je `strict-open` i otvorio se Microsoft Wordom s `OpenAndRepair=false`.

`npm audit`: 20 ranjivosti (1 critical, 1 high, 14 moderate, 4 low), SVE u
dev-only lancima (`vitest`/`vite`/`esbuild` i `netlify-cli`). Produkcijski
`npm audit --omit=dev --audit-level=high` = 0. **Odluka (14.7., potvrđena
16.7.): prihvaćeno, ne popravljati**, jer nijedan napadački put nije dostupan
u workflowu (vitest UI se nikad ne pokreće, `netlify-cli` nije u nijednom
npm skriptu). Re-verificiraj ako `npm audit --omit=dev` ikad prijavi > 0,
ili ako se počne koristiti `vitest --ui`.

---

## 9. Operativno: analytics, error monitoring, rate limit, backup

| Stavka | Status | Dokaz |
|---|---|---|
| `analyticsEndpoint`, `errorEndpoint`, `reportEndpoint`, `checkoutEndpoint` | Prazni u `DEFAULT_PRODUCTION_CONFIG` (`src/ui/app.ts`) | Potvrđeno 28.7.; poznato i praćeno (`docs/PRE_LAUNCH.md` D, `docs/PRE_LAUNCH_CHECKLIST.md` sekcija 8) |
| `paymentProvider` u istom configu | **RIJEŠENO (28.7.)**: default promijenjen sa zastarjelog `'stripe'` na `'lemonsqueezy'` (uskladjeno s podatkom da je Lemon Squeezy stvarni MoR), na sva 3 mjesta gdje se defaultira (`DEFAULT_PRODUCTION_CONFIG`, `productionStatus()`, `openSetup()`). Napomena: `paymentProvider` nije bio mrtav kod kako je izvorno opisano, aktivno grana `buildPaymentUrl()` (Stripe vs Lemon Squeezy vs generic query params) za legacy `PACKAGES` rucni narudzbeni tok; taj tok ostaje izvan opsega ove izmjene (vidi BL-12/BL-13 za konsolidaciju/uklanjanje) | `src/ui/app.ts` |
| `repairEndpoint` | Aktivan (živi Supabase URL) | `src/ui/app.ts` |
| Production Edge deploy | **RIJEŠENO za obuhvaćene funkcije**: `source-check` v1, `send-reminders` v8 i `create-checkout` v8; smoke testovi: 200/401/401 | Production audit 4.8., PROD-01 do PROD-04 |
| Production migration schema | **DJELOMIČNO RIJEŠENO**: reminder schema je primijenjena kroz Supabase managed migration endpoint i potvrđena s pet markera; širi drift produkcijske baze i repozitorija ostaje PROD-05 | Production audit 4.8., PROD-03, PROD-05 |
| Rate limit na `repair-docx` | **RIJEŠENO (28.7.)**: file-size limit i dvostruki dnevni cap i dalje postoje, plus tri nova sloja: (1) kill switch `REPAIR_DISABLED` (isti obrazac kao `preflight-start`), (2) `ConcurrencyGate` best-effort limit paralelnih teskih zahtjeva PO IZOLATU (`REPAIR_MAX_CONCURRENT`, default 4, 503 `{error:'busy'}`; honestno dokumentirano da NIJE globalno atomican, isto ogranicenje kao vec postojeci per-user TOCTOU), (3) globalna dnevna storage-kvota (`REPAIR_STORAGE_DAILY_CAP`, default 500 `repair_jobs` redaka/24h) koja preskace pohranu (ne sam popravak) kad je dosegnuta, fail-open isto kao postojeci null-storage slucajevi. Odluke izdvojene u `src/report/repair-limits.ts` (ciste, jedinicno testirane: `tests/repair-limits.test.ts`), DB/env glue u `index.ts`. Provjereno `deno check` (0 novih gresaka naspram baselinea, 12 pred-postojecih DOM-tip gresaka iz `helpers.ts` nepromijenjeno) jer Supabase MCP i `tsc` scope ne pokrivaju ovaj direktorij | `supabase/functions/repair-docx/index.ts`, `src/report/repair-limits.ts` |
| `REPAIR_FREE_MODE` | Postoji kao flag, gate preskače naplatu ali čuva auth/consent/rate-limit; trenutni operativni mod (besplatna beta strategija) | `supabase/functions/repair-docx/index.ts`, `supabase/migrations/0029_repair_gen_status_free.sql`; stvarna vrijednost na živom Supabase projektu nije provjeriva iz repozitorija (dashboard postavka) |
| CI | 9 aktivnih workflowa (stanje 17.8.): `check.yml` (gate na svaki push/PR + Playwright), `conformance.yml`, `docx-smoke.yml`, `docx-strict-open.yml`, `foundation-check.yml`, `repair-slow.yml`, `academic-suite-db.yml`, `security-audit.yml` (npm audit + gitleaks, i tjedni cron), `training-pipeline.yml` (manual). Nijedan nema `concurrency`, pet nema `timeout-minutes`, nijedan `uses:` nije pinan na SHA (A26-14 susjedstvo) | `.github/workflows/*`; vanjski audit od 27.7. koji tvrdi da CI ne postoji je ZASTARIO (ili je testirao stariju živu deploy verziju) |
| Retencija, korisnički tekst | Dosljedan: "dok je ne obrišeš... kod prijave bez e-maila najviše 30 dana" na svim mjestima (`app.ts`, `src/legal/legal-content.ts`); server provodi (`cleanup-orphan-repairs`, `ANON_RETENTION_DAYS=30`) | Uskladeno od commita `71c8631` (19.7.), prije vanjskog audita 27.7. koji tvrdi suprotno, taj nalaz je ZASTARIO |
| Retencija za e-mail prijavljene korisnike | OTVORENO ("sada: neograničeno" po `docs/PRE_LAUNCH.md`) | |
| PITR i uptime monitor | Vlasnička radnja, status neizvjestan iz repozitorija | `docs/RUNBOOK_OPS.md` |
| Ugniježđeni git repo `lekta-pipeline/` (1,6GB) | ODLUKA (AUD-43/AUD-57), čeka izbor submodule/.gitignore/spajanje; trenutno stanje radnog stabla (28.7.) ponovno pokazuje `lekta-pipeline/` kao untracked, provjeri da odluka nije regresirala | `git status` |
| `debug.log` u working tree (28.7.) | Neobrisana skitnica datoteka, nisko prioritetno čišćenje | `git status` |
| `netlify-cli`/`supabase` teške dev-ovisnosti | ODLUKA (AUD-52), operativni/deploy rizik, namjerno nije uklonjeno | |
| Demo video 15,95MB u gitu | ODLUKA (AUD-53/AUD-12), čeka LFS/CDN izbor | |

---

## 10. Pravni i komercijalni blokatori

- **Pravni identitet prazan** (poglavlje 4). Blokira svaku naplatu.
- **Cjenovnik, rekoncilijacija (novo u ovom dokumentu)**: postoje DVA odvojena
  proizvoda s vlastitim cijenama, ne konflikt kako je prvotno izgledalo:
  - Automatski repair (`src/report/pricing.ts`, `PRICING_TIERS`): seminarski
    3,99 €, završni 5,99 €, diplomski 9,99 €, doktorski 24,99 €. Ovo se
    poklapa s `docs/GO_LIVE_REPAIR.md` i je BLIZU (ne identično) preporuci
    vanjskog audita od 27.7. (6,99/7,99/11,99/24,99 €). Starija tablica u
    `docs/MONETIZATION_AND_ANTI_ABUSE.md` (3/5/10/19 do 25 €) je nacrt,
    superseded je stvarnim `pricing.ts`.
  - Ručna ljudska usluga (`PACKAGES` u `src/ui/app.ts`, legacy Netlify
    obrazac): formatiranje 39 €, "Predaja bez panike" 69 €, premium 99 €.
    Zaseban `premium_human` proizvod u `src/catalog/products-catalog.ts` (49 €)
    preklapa se konceptno s ovim paketima; `arhiva/LEKTA_IMPLEMENTATION_BACKLOG.md`
    (BL-12, BL-13) već identificira potrebu konsolidacije i uklanjanja starog
    obrasca. Ovo OSTAJE otvoreno, ali je poznat, praćen zadatak, ne novi nalaz.
  - Preporuka vanjskog audita da se automatska cijena testira agresivnije
    (osnivačka cijena, vremenski ograničena) je vrijedna razmatranja kad se
    naplata uključi, ali ne mijenja da je `pricing.ts` već razumno postavljen.
- **Ručna usluga nema operativni okvir**: opseg, rok, revizije, refund
  politika za PACKAGES (39/69/99 €) nisu dokumentirani nigdje u repozitoriju.
  Ovo JEST nov, konkretan gap koji je vanjski audit (poglavlje 8.5) točno
  pogodio; vrijedi riješiti prije nego se ta ponuda aktivno promovira.
- **Domena**: i dalje `lektahr.netlify.app`, blokira e-mail (Resend traži
  verificiranu domenu), i sputava SEO/brand autoritet. Poznato,
  `docs/PRE_LAUNCH.md` sekcija A.
- **Fiskalizacija/eRačun 2026.**: spomenuto u vanjskom auditu kao razlog za
  konzultaciju s računovođom prije prve žive naplate; nema internog traga da
  je ovo provjereno, treba dodati na `docs/GO_LIVE_NAPLATA.md` checklistu.

---

## 11. Vanjski marketinški/UX/go-live audit (27.7.2026.): rekoncilijacija

Vanjski audit (commit `deee9fde`, jedan dan prije ovog pregleda) dao je
vrijedan vanjski pogled, ali dio njegovih nalaza o STANJU KODA bio je
zastario već u trenutku pisanja (izgleda da je testiran stariji živi deploy,
ne sadržaj navedenog commita). Sažetak provjere svih njegovih 12 provjerljivih
tvrdnji o kodu:

| Tvrdnja vanjskog audita | Verdikt danas |
|---|---|
| Config prazan (checkout/analytics/error/report), `paymentProvider:'stripe'` | **TOČNO**, vidi poglavlje 9 |
| `data/legal/provider.json` prazan (OIB/adresa/voditelj obrade), Gmail kontakt | **TOČNO**, vidi poglavlje 4 |
| Automatska detekcija profila tiho odabire pogrešan/prvi studij | **TOČNO**, novi potvrđeni nalaz, vidi poglavlje 7 |
| AutoFix CTA treba drugi klik da otvori panel | **VIŠE NIJE TOČNO**, popravljeno commitom `576b87e` prije reviewanog commita |
| Retencija nedosljedna ("do brisanja" vs "30 dana") | **VIŠE NIJE TOČNO**, uskladeno od `71c8631` (19.7.), prije reviewanog commita |
| Nema CI-ja osim npm audit workflowa | **VIŠE NIJE TOČNO**, 9 aktivnih workflowa (17.8.) |
| Rate limit/file-size/concurrency/kill switch za repair nepotvrđeni | **DJELOMIČNO TOČNO**, vidi poglavlje 9 (2 od 5 mehanizama postoje) |
| "15 vs 14" broj problema neobjašnjen | **DJELOMIČNO TOČNO**, vidi poglavlje 7, uzrok djelomično popravljen, arhitekturni rizik ostaje |
| Sitemap `.html` vs extensionless nesklad | **NIJE REPRODUCIRANO**, sitemap i navigacija dosljedno koriste `.html` |
| `src/ui/app.ts` ~1300-1530 redaka, monolitan | **TOČNO**, danas 1613 redaka, poznat i praćen zadatak (CLAUDE.md backlog #3) |
| Ne postoji kanonski `GO_LIVE_STATUS.md` | **BILO TOČNO**, ovaj dokument je odgovor na taj nalaz |

### Što je vanjski audit donio NOVO i vrijedno (nije bilo u internim dokumentima)

1. **Konkretan popis analitičkih događaja** (`landing_view`,
   `analyzer_opened`, `upload_completed`, `profile_suggested`,
   `profile_changed`, `analysis_completed`, `result_viewed`,
   `repair_cta_clicked`, `repair_panel_viewed`, `server_consent_given`,
   `checkout_started`, `purchase_completed`, `repair_started/succeeded/failed`,
   `repaired_doc_downloaded`, `recheck_completed`, `support_opened`,
   `refund_requested`) s ciljanim pragovima konverzije po koraku. Interni
   dokumenti su prepoznali da analytics fali, ali nisu imali ovu razinu
   detalja. Preporuka: usvojiti ovaj popis kad se `analyticsEndpoint` ozici.
2. **SEO long-tail popis ključnih riječi** (margine diplomskog FPZG, rokovi
   obrane po fakultetu, "je li diplomski spreman za predaju", itd.) i
   koncept programatskih landing stranica po profilu
   (`/pravila/<fakultet>/<vrsta-rada>`). Nadopunjuje postojeći SEO backlog
   (BL-18) konkretnim primjerima.
3. **Ručna usluga, operativni okvir** (poglavlje 10 iznad), pogodio pravu
   rupu.
4. **Launch dashboard, jedna stranica metrika** za tjedan lansiranja
   (posjetitelji, otvoreni analizatori, uploadi, dovršene analize,
   promijenjeni auto-profili, verificirani vs generički profili, AutoFix
   klikovi, repair panel view, checkout start/success, prihod/AOV, repair
   success, download rate, refund rate, storage/function trošak). Korisna
   praktična lista za operativni sastanak, nema internog ekvivalenta.
5. **Tržišna veličina/ekonomika** (DZS 31.237 diplomiranih 2024., scenariji
   2/5/10% penetracije, Lemon Squeezy 5%+0,50€ naknada primijenjena na
   raspon cijena). Novi vanjski kontekst, ne postoji u internim dokumentima,
   koristan ulaz u odluku o cijeni.
6. **Pozicioniranje**: "hrvatski preflight za akademske radove" kao interni
   okvir kategorije. Komplementarno postojećem `docs/LEKTA_COMPETITIVE_POSITIONING.md`,
   ne proturječi mu.

### Već pokriveno u postojećem 90-dnevnom planu (ne duplicirati)

`docs/arhiva/LEKTA_90_DAY_PLAN.md` (13.7.) je već postojeći tjedan-po-tjedan
launch plan vezan uz jesenski predajni val, s pragovima uspjeha i stop-loss
pravilima. `docs/arhiva/LEKTA_PRODUCT_ROADMAP.md` i `docs/arhiva/LEKTA_IMPLEMENTATION_BACKLOG.md`
su njegova strateška/taktička podloga, s AutoFix re-check petljom kao
najviše rangiranom stavkom (43/45 bodova u prioritizacijskoj matrici).
Vanjski audit predlaže sličan redoslijed (dokaži AutoFix, onda naplata) ali
BEZ znanja da ovaj plan postoji. Prije pokretanja bilo koje nove
"30-dnevne" inicijative iz vanjskog audita, provjeri poklapa li se s
postojećim planom umjesto da se paralelno izvodi.

---

## 12. Poznate namjerne odluke (BY-DESIGN, nisu bug)

- Hardkodiran javni anon ključ za Supabase u klijentskom configu (AUD-13):
  namjerno, anon ključ je dizajniran za javnu izloženost, RLS je stvarna
  granica.
- Teaser gate za integrity/preflight je prezentacijski, ne sigurnosni
  (AUD-16).
- `m4_corpus` (interni korpus podataka) već ispravno skriven iz javnog
  builda (AUD-37).
- `performance-05` (JSON stringify eksperiment): implementirano pa VRAĆENO
  jer je pogoršalo transfer za hrvatsku dijakritiku. Namjerna odluka, ne
  propust.
- `npm audit`: prihvaćeno stanje dev-only ranjivosti, vidi poglavlje 8.

## Odbačeni nalazi (verificirano kao NE-problem)

- AUD-21: RPC revoke `from public` bio dovoljan, nije bio problem.
- AUD-51: tvrdnja da je `NPM_AUDIT_ACCEPTED.md` zastario, odbačena nakon
  reverifikacije (brojke 20/1/1/14/4 su i dalje točne).
- `architecture-01` (10.7.): placeholder stub bez sadržaja, nema dokaziva
  nalaza.
- `seo-01` (10.7.): tvrdnja da je pogrešan origin "već utisnut u commitani
  dist" je osporena, `dist/` je u `.gitignore`, živi Netlify deploy dobiva
  ispravan origin preko env varijable; ostaje kao latentni footgun za build
  bez te varijable (npr. Cloudflare Pages), ne kao aktivna šteta.

---

## 13. Što ovaj dokument NE pokriva

Nepromijenjeno naspram svih prijašnjih audit rundi: Netlify/Supabase/Resend/
Lemon Squeezy administracijski dashboardi, produkcijske tajne, stvarni status
RLS-a/rate limita/kvota/backupa na živim projektima, knjigovodstvena/porezna
struktura, stvarni checkout tijek (endpoint prazan), mobilni fizički uređaji,
ponašanje popravljenog docx u desktop Wordu nakon deploya. Sve stavke koje
ovise o tome tretiraj kao "treba potvrditi", ne kao dokazano riješeno ili
dokazano nepostojeće.

---

## 14. Preporučeni sljedeći koraci

Redoslijed usklađen s postojećim `arhiva/LEKTA_90_DAY_PLAN.md`, ne zamjenjuje ga.

**Novi production audit, prije šire beta upotrebe:**
- Deployati `source-check`, zatim redeployati `send-reminders` s cron tajnom i
   primijeniti migraciju 0036. Prije uključivanja naplate redeployati
   `create-checkout` i provjeriti serverski `tier_mismatch`.
- Uvesti deployment gate koji uspoređuje live Edge funkcije i migration history
   s repo verzijom. Trenutni `npm run check` ne može otkriti da je live funkcija
   starija ili da je live baza bez lokalne migracije.
- Odlučiti je li produkcijski Supabase namjerno dijeljen s drugim sustavom.
   Ako jest, dokumentirati vlasništvo i security boundary; ako nije, razdvojiti
   projekte prije naplate.

**Odmah, prije bilo kakvog šireg besplatnog puštanja:**
1. ~~Popraviti "Potvrda profila" nalaz~~ RIJEŠENO 28.7., vidi poglavlje 7.
2. ~~RESULT-02 i RESULT-05~~ RIJEŠENO 28.7., vidi poglavlje 6 (oboje su
   se pokazala vecim dijelom vec izgradjena u ranijem WIP-u, ostao je samo
   mali asimetrican gap na "zanemari" putanji, sad zatvoren).
3. ~~Ponovno testirati RESULT-03~~ RIJEŠENO 28.7., vidi poglavlje 6: nalaz→popravak
   korelacija (`matchKeys`/`pickTargetItem`) + honest fallback kad stavka ne postoji.
4. ~~Ukloniti `paymentProvider:'stripe'`~~ RIJEŠENO 28.7., vidi poglavlje 9
   (default promijenjen na `'lemonsqueezy'`; polje samo nije bilo mrtvo kako je opisano).

**Prije naplate (vlasnički, kod je spreman):**
5. Pravni identitet, `docs/GO_LIVE_NAPLATA.md`.
6. RE-06 profilna pokrivenost `autoFixable` pravila (najveći preostali
   Repair Engine zadatak, podatkovni; u tijeku, druga sesija).
7. ~~Concurrency limit i storage-quota/kill switch za `repair-docx`~~ RIJEŠENO
   28.7., vidi poglavlje 9.
8. `analyticsEndpoint`/`errorEndpoint` uz popis događaja iz poglavlja 11.1.

**Kad postoji kapacitet, niži prioritet:** RE-25/28/29/30, preostali
accessibility/SEO/performance P2/P3 (poglavlje 7), operativni okvir za
ručnu uslugu (poglavlje 10).

---

## 15. Zatvoreno, kompaktni povijesni zapisnik

Grupirano po auditnoj rundi radi sljedivosti; puni file:line dokazi su u
git povijesti obrisanih izvornih dokumenata (poglavlje 16).

- **10 do 12.7.2026.** (9-dimenzijski audit: architecture, data-flow,
  routes, dependencies, security, ux, accessibility, seo, performance,
  sintetiziran u `LAUNCH_BLOCKERS.md` P0-01..07, izvršen kroz
  `PRODUCTION_BACKLOG.md`, verificiran u `AUDIT_STATUS_2026-07-11.md`):
  gotovo sve P0/P1/P2/P3 stavke GOTOVO. Ostaci: seo-01 origin footgun
  (djelomično), routes/seo P2/P3 higijena (djelomično), vidi poglavlje 7.
- **14.7.2026.** (`SECURITY_AUDIT.md` root, LEKTA-SEC-01..07): svih 7
  RIJEŠENO ili DJELOMIČNO, vidi poglavlje 8.
- **16.7.2026.** (`AUDIT_2026-07-16/`, 62 nalaza AUD-01..64, 12 findera + 5
  adversarijalnih verifiera): 50+ nalaza RIJEŠENO kroz 8 remedijacijskih
  batcheva (`REMEDIATION_LOG.md`), uklj. oba High nalaza (AUD-17 kolizija
  migracija 0008/0009, AUD-38 OOM DoS preko footnotes/endnotes). Preostalo:
  AUD-52 (netlify-cli/supabase devDeps), AUD-53/AUD-12 (demo video), AUD-43/
  AUD-57 (ugniježđeni `lekta-pipeline/` repo), sve ODLUKA (vlasnička), vidi
  poglavlje 9.
- **23.7.2026.** (Result Experience audit): djelomično adresirano
  commitom `ff660d7` (25.7.), vidi poglavlje 6.
- **24.7.2026.** (Bundle lazy-load plan): djelomično izvršeno, vidi
  poglavlje 7.
- **25. do 28.7.2026.** (Repair Engine adversarijalni audit + izvršenje):
  oba P0 i gotovo svi P1 RIJEŠENI kroz 20+ commitova, vidi poglavlje 5.
  Ovo je najveći pojedinačni remedijacijski poduhvat u povijesti projekta.
- **27.7.2026.** (Vanjski marketinški/UX/go-live audit): rekoncilirano u
  poglavlju 11.

---

## 16. Izvori spojeni u ovaj dokument (obrisani, puni tekst u git povijesti)

```
docs/AUDIT_REPAIR_ENGINE_2026-07-25.md
docs/AUDIT_REPAIR_ENGINE_PROMPT.md
docs/LEKTA_CURRENT_STATE_AUDIT.md
docs/PLAN_REPAIR_REMEDIATION_2026-07-25.md
docs/audit/ACCESSIBILITY_AUDIT.md
docs/audit/AUDIT_BRIEF.md
docs/audit/AUDIT_STATUS_2026-07-11.md
docs/audit/CURRENT_ARCHITECTURE.md
docs/audit/DATA_FLOW.md
docs/audit/LAUNCH_BLOCKERS.md
docs/audit/NPM_AUDIT_ACCEPTED.md
docs/audit/PERFORMANCE_AUDIT.md
docs/audit/PERFORMANCE_OPTIMIZATION_PLAN_2026-07-24.md
docs/audit/RESULT_EXPERIENCE_AUDIT_2026-07-23.md
docs/audit/ROUTE_INVENTORY.md
docs/audit/SECURITY_AUDIT.md
docs/audit/SEO_AUDIT.md
docs/audit/THIRD_PARTY_DEPENDENCIES.md
docs/audit/UX_AUDIT.md
docs/audit/AUDIT_2026-07-16/00_SCOPE.md
docs/audit/AUDIT_2026-07-16/01_EXECUTIVE_SUMMARY.md
docs/audit/AUDIT_2026-07-16/02_FINDINGS.md
docs/audit/AUDIT_2026-07-16/10_CODE_TS.md
docs/audit/AUDIT_2026-07-16/11_SECURITY.md
docs/audit/AUDIT_2026-07-16/12_SUPABASE.md
docs/audit/AUDIT_2026-07-16/13_PIPELINE_PY.md
docs/audit/AUDIT_2026-07-16/14_DATA.md
docs/audit/AUDIT_2026-07-16/15_TESTS_CI.md
docs/audit/AUDIT_2026-07-16/16_DOCS_HYGIENE.md
docs/audit/AUDIT_2026-07-16/17_DEPS_PERF.md
docs/audit/AUDIT_2026-07-16/README.md
docs/audit/AUDIT_2026-07-16/REMEDIATION_LOG.md
SECURITY_AUDIT.md
SECURITY_REMEDIATION_PLAN.md
SECURITY_TEST_PLAN.md
THREAT_MODEL.md
```

Prilog A (skraćena metodologija sigurnosnog testiranja iz obrisanog
`SECURITY_TEST_PLAN.md`, zadrži se za buduće runde): staging projekt +
sintetički računi + canary tekst `LEKTA-AUDIT-CANARY-2026`, nikad stvarni
radovi. Automatizirane provjere: RLS po tablici (anon/vlasnik/drugi
korisnik), izvještaj s promijenjenim `slotId`/`userId`/entitlementom
(očekuje 401/403/402), webhook loš potpis/replay/paralelni isti order, OTP
limit, preflight privola/replay/malformed DOCX (magic/DTD/entity/zip bomba),
integrity paralelni teaser+full, retencija canary teksta nakon roka,
lokalnost (instrumentirani fetch/XHR/beacon/WebSocket), XSS payload u
nazivu/profilu/bibliografiji, HTTP security headeri. Ručna provjera:
Supabase RLS/Storage/tajne, Auth redirect/SMTP/rate-limit/CAPTCHA, cron
izvršenja, Netlify deploy postavke, Lemon Squeezy test event.

Prilog B (skraćen threat model iz obrisanog `THREAT_MODEL.md`): granice
sustava su (1) neprijavljeni korisnik → Netlify statička app → lokalni
parser/Worker, (2) prijavljeni korisnik+JWT → Supabase Edge → Auth/Postgres/
RLS → Lemon Squeezy/Resend, (3) preflight uz posebnu privolu → HMAC
propusnica → Python/Cloud Run → Supabase+bibliografski API-ji, (4) integrity
uz posebnu privolu → Integrity Edge → embedding/AI provider. Najosjetljivija
imovina: DOCX/PDF radovi i puni tekst integrity provjere (vrlo visoka
povjerljivost), JWT/webhook/HMAC/service-role tajne (vrlo visoka
povjerljivost i integritet). 5 obveznih produkcijskih dokaza prije
lansiranja: (1) screenshot/API dokaz RLS+Auth redirect+SMTP+CAPTCHA+rate
limit, (2) dokaz da pg_cron purge/reminder jobovi rade s alertom na
preskok, (3) staging test s dva računa da se ne može čitati/mijenjati/
brisati tuđe, (4) mrežni canary test da lokalni DOCX ne napušta preglednik
bez preflight privole, (5) opterećenje unutar sigurnih granica za
preflight/integrity.

---

## 17. Program do javnog lansiranja (12. rujna 2026.): nalazi i vlasnički zadaci

Unos vlasnikova pregleda od 12. rujna 2026. Puni tekst je vendoran u
`docs/agents/plan-do-live-2026-09-12.md`; ovdje je registar nalaza i njihovih vlasnika.
Nijedan postojeći unos (poglavlja 0 do 16) nije promijenjen ni obrisan.

**Polazište pregleda:** master `7e52bc66551d7d920ab83810f87f0c52a10f8c16` (spojen PR #73).
**Polazište unosa u red zadataka:** `afccbdd78af4d09f7ff9097adc45e05e3fc41287`, koji se od
pregledanog mastera razlikuje samo za PR #74 i #75 (workflow bez Fablea), bez izmjene
aplikacijskog koda. Nalazi se time ne mijenjaju.

**Opseg pregleda i njegove granice:** pregledani su kod i upute repozitorija, konfiguracija
gradnje i objave, glavni korisnički i serverski tokovi, testovi, GitHub CI, metapodaci
Supabasea, dio stvarno objavljenog Edge izvornog koda i HTTP smoke javne stranice. NIJE
provedena nova puna lokalna testna sesija, vizualni pregled svih ekrana, stvarna kupnja,
slanje e-pošte ni nova Word provjera; lokalni skup od 321 dokumenta nije bio dostupan za
ponovno mjerenje. Ti dokazi su zadaće programa, ne tvrdnje ovog unosa.

### 17.1 Aktualni nalazi i vlasnički zadatak

Stupac "vlasnik" je T-zadatak iz reda `docs/agents/tasks.json`. Gdje ga plan ne imenuje
izričito, oznaka je **(procjena)** i vlasnik ju smije korigirati.

| Područje | Dokaz na dan pregleda | Posljedica za program | Vlasnik |
|---|---|---|---|
| Arhitektura | Vite, TypeScript, Vitest, Playwright, Deno/Supabase Edge, PostgreSQL, Netlify; paket 2.2.2. Frontend nema React/Next.js. | Raditi unutar postojeće arhitekture. | T16 (procjena; trajna odluka o opsegu) |
| CI na masteru | 11/11 workflowa uspješno na točnom pregledanom SHA-u. | Stare crvene CI nalaze ne prepisivati kao aktualne. | T16 |
| Dokaz izdanja | `docs/generated/RELEASE_PROOF.json` odnosi se na `e9dcc52…`, 10. 9.; izračun stanja prema aktualnom kodu daje `stale`. | Obnoviti dokaz tek nakon finalizacije kandidata; `complete: true` sam nije dovoljan. | T19, završno T46 |
| Javni deploy | Smoke: 27 provjera prolazi, ali `/build-info.json` vraća 404. Stroga naredba završava kodom 1. | Ne može se dokazati da javni frontend odgovara pregledanom SHA-u. | T19, završno T47 |
| Produkcijski backend | Produkcija aktivna, staging neaktivan. U repozitoriju 25 Edge ulaznih funkcija, objavljeno 19. | Obnoviti staging i uskladiti manifest, kod, konfiguraciju i uključivanje mogućnosti. | T18, T20 |
| Nedostajuće funkcije | `client-error`, `process-bonus-outbox`, `field-render`, `integrity-check`, `preflight-start`, `preflight-result`. | Dio je povijesno namjerno isključen; dovršiti preduvjete, testirati i uključiti. Posebno je važan `client-error`, na koji zadana konfiguracija već upućuje. | `client-error` T20/T45; `process-bonus-outbox` T38; `field-render` T35; `integrity-check`, `preflight-start`, `preflight-result` T34 |
| Razlika izvornog koda | Objavljeni `repair-docx/index.ts` nema aktualni `readFormDataBounded`; razlikuju se i `delete-repair-job/index.ts` te `profile-rules/index.ts`. | Sigurnosni popravak u GitHubu još nije dovoljan ako ga nema na poslužitelju. | T20 (uz T25, T27, T36, T28 po funkciji) |
| Granica tog nalaza | `apply-fixers.ts`, `package-integrity.ts` i ulaz `generate-report` podudaraju se nakon normalizacije završetaka redaka. | Nema dokaza da je cijeli repair engine zastario. Uspoređivati sadržaj, ne samo duljinu ili datum. | T20 (metodološko ograničenje nalaza iznad) |
| Verzija pravila | Objavljeni server dataset `37cc1b5a…`, repozitorij `8ce3bee1…`; oba s 407 profila. | Jednak broj profila nije jednak skup pravila. Potrebna je provjera hasha i kompatibilnosti klijenta i servera. | T20, T28 |
| Migracije | Produkcija ima numerirane migracije 0001 do 0103 i još četiri vremenski označene migracije drugih cjelina. | Baza je dijeljena. Ne resetirati je niti naslijepo ponavljati povijesne migracije. | T18 |
| Konfiguracija ponude | Zadano `enabled: false`; prazni endpointi za izvještaj, checkout, garanciju, preporuke, preflight i field-render. | Dovršiti centralnu konfiguraciju i provjeriti je iz potpuno novog preglednika. | T20 |
| Katalog | 23 aktivna proizvoda; 3 pripadaju Katedra/Stripe toku. Svih 20 preostalih Lekta proizvoda nema `mor_product_id`. | Dovršiti mapiranje proizvoda i potvrdu prava nakon naplate. Tri Katedra proizvoda ne računati kao Lemon Squeezy grešku. | T23, T24 |
| Nelogičnost ponude | Završni pass: 9,99 EUR / 180 dana naspram slota do obrane 9,99 EUR / 120 dana. Diplomski pass: 14,99 EUR / 180 dana naspram 16,99 EUR / 120 dana. | Razjasniti razlike ili urediti ponudu; ne predlagati nove cijene bez provjere što svaki SKU uključuje. | T23 |
| Sigurnosni advisor | 22 INFO i 67 WARN; u dohvaćenom nalazu nema ERROR. | Ovo nisu 67 potvrđenih ranjivosti. Provjeriti namjeru i dostupnost RLS/RPC pravila prije izmjena. | T21 |
| Pozadinski poslovi | 11 aktivnih cron poslova; najnoviji zapisi raspoređivača uspješni. Nema crona za `process-bonus-outbox`. | Uspješan SQL/HTTP raspored nije dokaz dostave poruke ili brisanja objekta. Testirati krajnji učinak. | T38 (cron za outbox), T45 (signali i krajnji učinak) |
| Produkcijski E2E | Postoji test nad `dist/`, ali mockira `profile-rules` i završava u toku planiranja popravka. | Dodati stvarni staging tok kroz backend, naplatu u test modu, popravak i preuzimanje. | T44 |
| Ovisnosti | Ratchet bilježi 7 high/critical nalaza punog razvojnog grafa, od toga 1 critical; iznimke istječu 9. 10. 2026. | Ponovno provjeriti identifikatore i izloženost; sanirati ili vremenski ograničiti opravdanu iznimku. | T41 |
| Plan razvoja | T00 do T14 označeni `done`, T15 `ready`. Postoji autonomni kontroler; konfiguracija je `observe`, publisher isključen. | Ne graditi treći sustav statusa. Pripremiti rad u postojećem sustavu i stvarno provesti pilot. | T16 (unos programa), T17 (kontroler), T15 (pilot) |

Sigurnosni WARN nalazi uključuju `pg_net` u javnoj shemi, dostupnost 13 SECURITY DEFINER
funkcija autentificiranim korisnicima, pravila vezana uz anonimnu autentifikaciju i postavku
zaštite od kompromitiranih lozinki. Namjerno zatvorene servisne tablice mogu imati RLS bez
politika. T21 provjerava konkretan pristup i vlasništvo, a ne boju advisora.

### 17.2 Što mjerenja popravaka trenutačno dokazuju

Ovo je registar tumačenja, ne novih mjerenja. Sprječava da se zabilježeni brojevi čitaju kao
stopa točnosti automatskog popravka ili kao udio dovršene aplikacije.

| Skup / artefakt | Zabilježeno | Kako ga tumačiti | Vlasnik |
|---|---|---|---|
| Povijesno lokalno mjerenje, 10. 9., master `59adbc8c` | 321 dokument; 0 integritetskih kvarova, 0 regresija; 15 `pass`, 304 `review`, 2 `noop`. Od 645 ciljanih nalaza 116 riješeno, 9 automatskih neriješeno, 520 asistiranih neriješeno. | Nije ponovljeno u ovom pregledu. Oko 18% ukupno riješenih ciljeva NIJE stopa točnosti automatskog popravka; `review` često znači preostali ljudski rad. | T27 |
| Neovisnost tog mjerenja | Holdout ima 63 dokumenta; 0/321 neovisno potvrđenih očekivanja. | Treba označiti ispravne i pogrešne primjere neovisno o implementaciji, pa ponovno mjeriti. | T27 |
| Trenutačni spremljeni real-corpus artefakt | 7 stvarnih dokumenata; 0 ciljanih provjera; `measuresRepairEffectiveness: false`. | Koristan za integritet i regresije; nije mjera učinkovitosti popravka. | T27 |
| Synthetic repair-net | 24 autorska sintetička dokumenta, 14 obuhvaćenih fixera od 31 registriranog. | Proširiti pokrivenost i negativne kontrole. Dva fixera bez promjene nisu sama po sebi dokaz da su pokvarena. | T27 |
| Fakultetski ledger | 436 redaka, 410 različitih oznaka profila; 41 redak s real dokazom, 347 sa sintetičkim, 48 bez izvršenog dokaza. | Ledger ima dodatne retke; ne dijeliti te brojeve sa 407 i ne predstavljati ih kao udio dovršene aplikacije. | T28 |
| Registar profila | 407 profila kroz 131 jedinicu u generiranoj matrici. | To su profili i varijante rada, ne 407 fakulteta. | T28 |

U ledgeru je 37 redaka klase A, 301 B, 8 C, 42 D i 48 E. Za pravila je 380 redaka označeno
verified, 8 bulk-pending, 19 advisory i 29 none. Ti stupci mjere različite stvari i javni prikaz
treba zadržati tu razliku. Potpisana ovjera iz rujna ne prenosi se na novi skup, commit ili Word
verziju bez novog stvarnog izvođenja.

### 17.3 Trijaža otvorenih PR-ova

Trijaža je prema dohvaćenom stanju i opisu na dan pregleda, NE završen review svakog diffa.
Prije spajanja ponovno provjeriti head, ovisnosti i CI na aktualnom masteru. PR se ne spaja
samo zato što se naziv poklapa sa zadatkom.

| PR | Pristup u ovom programu | Vlasnik |
|---|---|---|
| #74 workflow bez Fablea | Usporediti s postojećim kontrolerom i pravilom drugog providera; preuzeti kompatibilne dijelove bez novog paralelnog sustava. Napomena od 12. 9.: #74 i #75 su u međuvremenu SPOJENI u master, pa T17 radi nad spojenim stanjem, ne nad otvorenim PR-om. | T17 |
| #59 synthetic corpus | Provjeriti dodaje li nove korisne slučajeve u odnosu na već spremljene rezultate; ne prihvatiti broj dokumenata kao jedini dokaz. | T27 |
| #57, #71 Katedra ugovori i oporavak | Pregledati kao lanac s povezanim Katedra/package promjenama; posebno migracije i kompatibilnost. | T40 |
| #29 zahtjevi za raskid | Procijeniti i dovršiti cijeli tok; tablica `withdrawal_requests` nije zatečena u produkciji. | T37 |
| #31 Katedra pass proizvodi | Usporediti s tri već postojeća proizvoda; moguća redundancija. | T23, T40 |
| #38 WordReplica ugovor | Razriješiti granicu i potrebni ugovor. Nema dokaza da je to gotov installer ili desktop servis. | T35 |
| #34 Academic IR Core | Odvojeni razvojni prijedlog; uključiti samo nužan kompatibilni ugovor ako postojeći tok to zahtijeva. | Izvan programa (bez T-zadatka) |
| #16 Dabar objekti | Provjeriti dopuštenje i provenijenciju ako treba za korpus; bez nekontroliranog preuzimanja ili objave radova. | T27, T36 |
| #46 cleanup dry-run | Koristan razvojni alat ako rješava stvaran operativni rizik; bez zamjene za pravi dokaz brisanja. | T45 |
| Dependabot #8, #40, #41, #42, #53 | Grupirati prema kompatibilnosti i aktualnim advisoryjima. Veći broj verzije nije dokaz sigurnog popravka. | T41 |

PR #60 i #73 su već spojeni; njihove isporučene rezultate ne planirati kao da ih nema.

### 17.4 Što ovaj unos ne tvrdi

Nema tvrdnje "aplikacija je X% gotova". Zeleni CI na pregledanom SHA-u dokazuje kandidata, ne
spremnost proizvoda: produkcijska verzija nije pouzdano identificirana, dokaz izdanja je
zastario, dio Edge koda i podataka nije usklađen s repozitorijem, naplata nije potpuno
konfigurirana. Kontrolne točke G0 do G6 i matrica scenarija E01 do E36 su u odjeljcima 7 i 8
vendoranog plana; njihovi dokazi nastaju u T44, T46 i T47, a ne ovim unosom.

## 18. Vizualni audit sučelja i koda — 2026-09-29

### 18.1 Opseg i dokaz

Pregledan je lokalni HEAD/base `07ae8dd502900c4dd3741211012bb022929c3587`, u izoliranom
worktreeu na grani `codex/visual-audit-2026-09-29`. Aplikacijski kod nije mijenjan.
Ovo je audit, ne potvrda popravaka ili spremnosti izdanja.

[Detaljni lokalni izvještaj s galerijom](../output/playwright/visual-audit-2026-09-29/report.html)
sadrži reprodukciju, opažanje, učinak, granicu tvrdnje, lokacije u kodu, preporuku i
kriterij prihvata za svaki nalaz. Uz njega su `findings.json` i `manifest.json` sa SHA-256
i dimenzijama snimki. Artefakti u `output/` su lokalni i ignorirani u Gitu; nisu objavljeni.

Spremljeno je 30 izvornih JPEG snimki; 28 je prihvaćeno kao dokaz. Full-page snimke 02 i 09
isključene su zbog kvalitete prikaza i zamijenjene viewport snimkama. Pregledani su viewporti
širine 320, 375, 390, 768 i 1440 CSS px te svijetla i tamna tema prema scenariju;
nije testirana svaka kombinacija rute, širine i teme niti fizički mobilni uređaj.

Pregledani koraci:

1. Ulaz, rok, nepoznati rok, prvi i povratnički prikaz te lokalni upload.
2. Dokument, prijedlog/odabir i potvrda profila FPZG završnog rada.
3. Nalazi, promjena širine prozora, ulaz u obrazac popravka i povratak na dokument.
4. Mobilni izbornik, postavke prikaza, dvije teme i opcija manje pokreta.
5. Pregled alata, brojač kartica, citat, literatura, naslovnica i izjava; relevantna
   prazna i popunjena stanja s ugrađenim primjerima.
6. Marketinško podnožje i mobilni cjenik, bez kupnje.
7. Moji radovi s lokalnim sintetičkim dokumentom i dugim nazivom.

Dokument za pregled bio je `tests/fixtures/docx/synthetic-fpzg-zavrsni-verzija-2.docx`.
Pristanak na serverski popravak nije dan i popravak nije izvršen. Ocjena i nalazi prikazani
u sučelju nisu ovim auditom potvrđeni kao akademski točni.

### 18.2 Nalazi po prioritetu

Nema P0 nalaza. P1 ovdje označava pogrešno očekivanje na ključnom prijelazu, ne automatsko
slanje dokumenta. P2 su funkcionalni ili bitni UX nedostaci, P3 poboljšanja jasnoće i rasporeda.

| ID | Prioritet i nalaz | Dokaz i minimalni smjer popravka |
| --- | --- | --- |
| F01 | **P1 — Simulacija otvara stvarni repair obrazac.** | `src/ui/results/results-cockpit.ts:39,155`, `src/ui/app.ts:1162,1404`. „Simuliraj popravak” vodi na „Popravi sve jednim klikom”, uz 0 automatskih popravaka u rezultatima i 5/12 odabranih stavki u obrascu. Snimke 11, 13, 24. Razdvojiti simulaciju/izvršenje ili točno imenovati ulaz i objasniti različite brojače. Zaseban pristanak postoji; nije opažen automatski submit. |
| F02 | **P2 — CTA se reže na mobilnim alatima.** | `src/shared/tool-page.css:222-223`, `kartice.html:249`. `white-space:nowrap` drži poveznicu u jednom retku. Na širini 375 px brojač ima desni rub poveznice 496,6 px; na 390 px izlaze i citat, literatura i naslovnica. Snimke 08, 16–19. Dopustiti prelamanje i prilagoditi flex/min-width. |
| F03 | **P2 — Datum izjave stisnut je na 27,6 px.** | `izjava.html:41,226,229`. Ugniježđena mreža dva stupca ostavlja tekstualnom datumu 27,6 px uz nativni birač od 159,4 px; mjesto je na 320 px široko samo 44,4 px. Snimke 22, 23, 25; tabletna kontrola 21. Slagati kontrole okomito na uskom zaslonu. |
| F04 | **P2 — Prazni obrasci prikazuju uspjeh.** | `src/tools/citat-page.ts:112-130`, `src/tools/naslovnica-page.ts:193`. Prazan citat u FPZG stilu daje interpunkcijski izlaz, aktivne gumbe i „Citat je spreman”. Naslovnica s naslijeđenom ustanovom pokazuje uspjeh bez autora/naslova. Snimke 15, 18. Razlikovati nacrt od spremnog sadržaja; provjeriti sadržajne obavezne podatke. |
| F05 | **P2 — Pregled dokumenta ne oživi nakon širenja prozora.** | `src/ui/results/results-cockpit.ts:392`, `src/ui/results/desk-mount.ts:181`, `src/ui/results/desk-view.ts:161`. Analiza na uskom viewportu pa širenje na 1440 px ostavlja poruku pripreme; svježa desktop analiza istog dokumenta radi. Snimke 12, 14 nasuprot 24. Ponoviti odgođeno montiranje kada host postane vidljiv, uz uredan životni ciklus i oporavak. |
| F06 | **P2 — Pokazivači koraka nisu usklađeni.** | `src/ui/results/results-cockpit.ts:298`, `src/ui/repair-phase.ts:44`, `src/shared/site-chrome.ts:562`. Gornji „Nalazi” ostaje aktivan uz glavni korak „Popravak” i nakon povratka na dokument. Snimke 13, 30. Izvoditi pokazivače iz zajedničkog stanja ili jasno razdvojiti njihovo značenje. |
| F07 | **P2 — Dvije primarne radnje potvrde/analize.** | `src/ui/profile-card.ts:59`, `rad/index.html:146`. „Potvrdi i provjeri” i „Analiziraj dokument” istodobno konkuriraju. Snimka 30; kontekst profila 10. Odrediti jednu primarnu radnju po stanju. Nije dokazan zaobilazak validacije. |
| F08 | **P3 — Preduvjet roka dolazi iza blokiranog uploada.** | `src/routes/intake/intake.css:371`, `src/routes/intake/intake-live.ts:114,257`, `index.html:174`. Na 375 × 667 px kontrola roka dolazi ispod prvog ekrana, dok upload već traži potvrdu. Snimka 29; desktop kontrola 01. Približiti preduvjet radnji. Postojeći onBlocked fokusira rok, pa ovo nije blokada bez oporavka. |
| F09 | **P3 — Previsok prored višerednih oznaka postavki.** | `src/shared/display-settings.css:216,240`. `line-height:38px` daje 76 px teksta za dvoredne oznake osvjetljenja. Snimka 04. Normalizirati prored, a veličinu cilja održati paddingom/min-heightom. Kontrole rade; funkcionalna nedostupnost nije utvrđena. |

### 18.3 Kontinuitet, provjere i ograničenja

U cijelosti je pročitan raniji `docs/audit/FREE_TOOLS_VISUAL_UX_AUDIT_2026-08-06.md`.
Zajednički tool-workspace i minimalne visine kontrola postoje u aktualnom CSS-u; povijesni
rezultat 12/12 nije prihvaćen kao svjež test. Ciljano su pregledani ovaj kanonski audit,
`docs/arhiva/PLAN_AUDIT_2026-09-03.md` i `design/README.md`.

U cijelosti pročitani izvori: `src/ui/profile-card.ts`, `src/ui/results/desk-document.ts`,
`src/ui/results/desk-mount.ts`, `src/ui/repair-phase.ts` i `src/shared/a11y.css`.
Ostali izvori uz nalaze pregledani su ciljanim odjeljcima i pretragom, ne u cijelosti.

Potrebni alati već su instalirani: Node 24.14.1, Vite 8.3.1, Playwright 1.63.0,
@axe-core/playwright i axe-core 4.13.0. Nije mijenjan dependency manifest/lockfile.
Vite je pokrenut naredbom:

```text
node scripts/with-gate-lock.mjs visual-audit-preview -- node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4189 --strictPort
```

Interaktivni pregled i snimke izvedeni su u Codexovu pregledniku. Nisu pokrenuti CLI
Playwright/axe suite ni `npm run check`; ovo nije zeleni projektni gate. Projektna pravila
za teške Playwright poslove zahtijevaju koordinirani termin. Nisu provjereni čitač zaslona,
automatizirani kontrast, fizički iOS/Android, Safari/Firefox, izvoz, naplata ni serverski repair.

Postojeći `free-tools-audit.spec.ts` preskače mobilni axe i koristi desktop širinu;
`a11y-states.spec.ts` preskače mobilni puni tok. Druge mobilne provjere postoje, uključujući
`workspace-a11y.spec.ts`; ne tvrdi se da projekt nema mobilne testove. Nakon popravaka treba
dodati/pokrenuti provjere upravo reproduciranih stanja i obavezni lokalni gate.

Preporučeni redoslijed: F01/F04/F06/F07 (značenje radnji i stanja), F02/F03 (mobilni raspored),
F05 (prikaz dokumenta), zatim F08/F09. Identitet s tipografijom, papirom i crvenim naglaskom
vrijedi zadržati; problemi većinom traže ciljane popravke komponenti i prijelaza.


### 18.4 Provedba nalaza u izoliranoj grani — 2026-09-29

**Završni status: F01–F09 popravljeni s lokalnim vizualnim dokazom; puni `npm run check` PASS, exit 0.**
Ovaj nastavak ažurira stanje popravaka; odjeljci 18.1–18.3 ostaju povijesni zapis izvornog audita.

HEAD/base: `07ae8dd502900c4dd3741211012bb022929c3587`. Grana: `codex/visual-audit-2026-09-29`.
Worktree: `C:\Users\PC\.codex\worktrees\lekta-visual-audit-2026-09-29\Lekta`.
Izmjene su necommitane; nema pusha, mergea ili deploya.

[Izvještaj provedbe s usporedbama prije/poslije](../output/playwright/visual-audit-implementation-2026-09-29/report.html),
[rezultati provjera](../output/playwright/visual-audit-implementation-2026-09-29/verification.json) i
[manifest snimki](../output/playwright/visual-audit-implementation-2026-09-29/manifest.json) lokalni su artefakti.
Izvornih 30 snimki nije promijenjeno: SHA-256 ponovno je uspoređen s izvornim manifestom.
Izvještaj povezuje devet nalaza s odabranim pregledanim snimkama, uz dimenzije, scenarij i granicu dokaza.

| Nalaz | Provedena promjena | Dokaz |
| --- | --- | --- |
| F01 | „Pregledaj mogućnosti popravka”, pojašnjenje AUTO i nule, bez obećanog stropa pri nuli; brojač „Odabrano” | Cockpit/summary/ledger testovi; pregled panela bez slanja, prazna privola, sačuvan odabir i fokus |
| F02 | Zajednički CTA normalno prelama tekst u sva četiri alata | 320/375/390/768/1440 CSS px, obje teme, desktop i mobilna emulacija |
| F03 | Mjesto i datum na mobitelu u stupcu; unutarnji birači datuma okomiti na svim širinama | Datum više nije 28 px; kratki i dugi datum, tablet, 200% ekvivalentni reflow |
| F04 | Prazno / nacrt / popunjeno izvedeno iz unosa i postojećeg missing popisa | DOM regresije i stvarno odgođeni fakultetski moduli; zadnji unos ostaje aktualan |
| F05 | Vidljivost hosta pokreće jedan mount, lokalni retry, AbortSignal i čišćenje zooma | 375 → 1440 → 375 → 1440 bez reloada; RED/GREEN kasnog renderera |
| F06 | `renderView` jedini postavlja gornje korake | Niz faza, repair povratak, Tab/Enter i fokus |
| F07 | Jedan primarni `analyzeBtn`; „Promijeni profil” sekundaran | Predloženi/promijenjeni/vraćeni profil, dvostruki klik i neovisni docgate u stvarnoj aplikaciji |
| F08 | Rok izvan upload papira, prije radnje u mobilnom i DOM redoslijedu | Novi/povratnički ulaz, unknown rok, drop, obnova i mobilni raspored |
| F09 | Prored 1,25 i najmanje 44 px mete osvjetljenja | Pregledane obje teme; postojeći testovi odabira, zatvaranja i povrata fokusa |

Dodatne minimalne korekcije kontrasta otkrivene su obveznim axe provjerama istih površina:
success CTA, citat unutar teksta i oznake upozorenja literature koriste postojeći čitljivi token.
Nisu mijenjani parser, formatteri citata, akademska pravila, repair motor/eligibility, cijene ni backend.

Svježi završeni prolazi:

- Puni `npm run check` (`VITEST_MAX_THREADS=2`): **670/670 datoteka, 8976 prolaznih testova, 10 postojećih Windows skipova**, exit 0. Lint/TypeScript, svih 27 Edge funkcija i Deno smoke prolaze; Vite build 3,69 s. Log: `check-release-final.log`.
- Posljednja korekcija bundlea: dinamički import adaptera dokumenta, nepromijenjen limit 960 KiB; ciljano **45/45**, mobilno–desktop **2/2**, izravan desktop **1/1**, novi screenshotovi pregledani.
- Ciljani Vitest: 338/338; lifecycle/stage/budget 217/217; profil/desk 39/39; ledger 20/20; završni UI 124/124.
  Skupovi se preklapaju i ne zbrajaju se kao jedinstveni testovi.
- Završna preglednička regresija: **42/42**, oba Chromium projekta, bez skipova.
- Dopunska provjera: **2/2**; izravna desktop analiza u obje teme, postavke 320/375/390 px i
  ekvivalentni 200% reflow, stvarni Tab redoslijed roka/uploada i strelice/Space/Escape.
- Novi axe popunjenih mobilnih alata: **2/2**, četiri rute × obje teme, bez serious/critical nalaza.
- Postojeći axe glavnog toka: **1/1** na desktop Chromiumu. Njegov postojeći mobilni skip nije uklonjen;
  mobilna tipkovnica/fokus pokriveni su zasebnim `workspace-a11y` prolazom.
- Odgođeno učitavanje citata/naslovnice: **4/4** async scenarija; prvotne greške testa i datumskog
  reflowa zabilježene su i popravljene, ne preimenovane u prolaz.
- `--list` novih triju specova: **55 testova**, po 11 u pet browser projekata.
- `node scripts/with-gate-lock.mjs visual-audit-orphans -- npm run orphan-scan`: čisto.
- `git diff --check`: bez whitespace grešaka.

Točne naredbe i povijesni/neuspjeli prolazi sačuvani su u
`.superpowers/sdd/2026-09-29-visual-audit-implementation/`; rezultat svakog završnog opsega
naveden je i u `verification.json`. Read-only pregled zatvorio je pronađeni lifecycle propust;
ne zamjenjuje zasebni cross-provider pregled prije eventualnog budućeg commita.

Granice: lokalni Chromium/mobilna emulacija; Firefox/WebKit samo prikupljanje, bez fizičkog uređaja,
čitača zaslona, browser zoom kontrole, kupnje, serverskog repaira ili produkcijskog dokaza.
Usporedbe nisu pixel-diff; dio profila, skrola i širina razlikuje se, pa se ne tvrdi jednakost ocjene rada.

Završne okolnosti: prostor oslobođen NTFS kompresijom triju potvrđenih cacheva ove sesije, bez brisanja sadržaja. Prethodni pad CRLF testa riješen je lokalnim LF zapisom workflowa, identičnim HEAD blobu (bez logičkog diffa). Deset skipova su postojeći POSIX CLI/permission scenariji na Windowsu. Završni read-only pregled dinamičkog importa nema nalaza; završni orphan-scan čist. Nema aktivnog testnog procesa ni zaostalog gate locka.

### 18.5 Dopunski Firefox i WebKit — 2026-09-29

**Proširena browser matrica nije zelena: 85/90, bez skipova.** Ovaj odjeljak proširuje
granice dokaza iz 18.4 i ponovno otvara WebKit povrat fokusa u F06. HEAD/base ostaje
`07ae8dd502900c4dd3741211012bb022929c3587`, grana `codex/visual-audit-2026-09-29`.
Aplikacijski kod i izvorni testovi nisu mijenjani; svih 51 otisaka prethodnog source-manifesta
podudaralo se prije ove dopune dokumentacije.

Instalirani su Firefox 155.0 / build 1543 i WebKit 26.6 / build 2359. Prvi pokušaj nije mogao
pokrenuti preglednike zbog nedostajućih izvršnih datoteka; sačuvan je kao infrastrukturni neuspjeh.
Nakon instalacije, `npm run test:ux:browsers` izvršio je šest specova (`free-tools-responsive`,
`visual-audit-surfaces`, `visual-audit-edge-cases`, `workspace-viewports`, `workspace-a11y`,
`workspace-entry`) jednim radnikom kroz gate lock, bez automatskih retryja, za 30,6 minuta.

| Projekt | Prvi izvršeni prolaz | Izolirano ponavljanje padova |
| --- | --- | --- |
| Firefox | 29/30 | Isti test zaglavlja 2/2 PASS, nepromijenjen timeout |
| WebKit | 28/30 | Axe i povrat fokusa 0/2, isti padovi |
| mobile-webkit | 28/30 | Axe i povrat fokusa 0/2, isti padovi |

1. **F06 — potvrđen povrat fokusa na pogrešan element.** Nakon klika na ulaz u popravak i
   „Natrag na nalaz”, `repair-entry` nije fokusiran. Dijagnostika capture-click pokazuje
   `main#workspace` kao aktivni element pri otvaranju i nakon povratka. `src/ui/app.ts:1394`
   šalje `enterRepairPhase(null, ...)`; `src/ui/repair-phase.ts` pamti `activeElement`.
   Potrebno je proslijediti stvarni okidač. Sam prikaz dokumenta nakon promjene širine,
   panel popravka i oznake koraka prolaze; završna asercija fokusa pada u oba WebKit projekta.
2. **Sinkronizacija axe mjerenja s temom.** `free-tools-responsive.spec.ts:53` u oba WebKita
   ponovljivo prijavljuje tri naslova `h2.sec-h` na `citat/dark`, omjer 1,14:1.
   Dopunsko mjerenje odmah nakon axe vidi ispravne boje `#ede7dc` / `#191512`; nakon dva
   animacijska kadra axe nema serious/critical nalaza, kao ni nakon skrola i screenshota.
   Trajno loš kontrast nije potvrđen. Izvorni test nije promijenjen niti proglašen zelenim;
   treba stabilizirati preduvjet mjerenja, uz očuvane kontrastne provjere.
3. **Firefox — nestabilno čekanje.** `workspace-entry.spec.ts:127` nije vidio `radDocBar`
   unutar pet sekundi; na snimci nakon pada traka je vidljiva. Dva nepromijenjena izolirana
   ponavljanja prolaze. Prvi pad ostaje u izvještaju, ne prepisuje se uspjehom ponavljanja.

[Dopunski izvještaj i 43 vizualno pregledane snimke](../output/playwright/visual-audit-implementation-2026-09-29/cross-browser-report.html),
[rezultati s greškama i SHA-256](../output/playwright/visual-audit-implementation-2026-09-29/cross-browser-verification.json),
[izmjerene boje i fokus](../output/playwright/visual-audit-implementation-2026-09-29/cross-browser-diagnostic-measurements.json).
Po 14 snimki iz svakog projekta pokriva CTA, datum, prazna stanja, postavke, rok,
rezultate, dokument i plan; dodatna snimka pokazuje dijagnostički naslov citata.
Tema u imenu slike označava traženi `data-theme`, ne zaseban dokaz završenog bojanja.
Točne naredbe, traceovi i exit kodovi ostaju u lokalnim `cross-browser*` artefaktima i
`.superpowers/sdd/2026-09-29-visual-audit-implementation/` zapisima.

Prethodni puni `npm run check` PASS odnosi se na isti aplikacijski kod; nije ponavljan za
ovu dopunu izvještaja. WebKit na Windowsu / iPhone emulacija nisu fizički Safari/iPhone.
Nema commita, pusha, mergea, deploya, kupnje ili serverskog repaira.


### 18.6 Dovrsetak testova i zatvaranje F06 — 2026-09-29

HEAD/base: `07ae8dd502900c4dd3741211012bb022929c3587`; grana `codex/visual-audit-2026-09-29`.
Aplikacijski popravak prenosi stvarni kliknuti opener kroz cockpit/desk/app u `enterRepairPhase`.
F06 povrat fokusa sada prolazi u svih pet projekata. TDD nova asercija prvo pada; potom **91/91**
ciljanih testova prolazi. Axe ceka stvarnu computed ink boju prije mjerenja; namjerno losa boja
mora proizvesti color-contrast nalaz. Nema gasenja pravila ni ponavljanja axe do prolaza.

Zavrsni rezultat nije jedan neprekinuti zeleni 150-testni run:

| Skup | Stvarni rezultat |
| --- | --- |
| Puni `npm run check`, nakon svih izmjena (`check-completion-final.log`) | **PASS exit 0: 670 datoteka, 8976 testova, 10 postojecih Windows skipova**, lint/TS, 27 Edge typecheckova, Deno smoke i build; jedan worker |
| Pocetna matrica sest audit specova (`completion-browser.log`) | Prekinuta bez exit/JSON-a; log potvrduje Chromium **30/30**, mobile-chromium **30/30**, Firefox 26 zavrsenih prolaza |
| Zavrseni nastavak (`completion-resumed-results.json`) | **89/90**, exit 1: Firefox 29/30; WebKit 30/30; mobile-webkit 30/30; bez skipova/retryja |
| Pogodeni test obnove nakon korekcije (`session-ready-results.json`) | **10/10**, exit 0, dva izvođenja u svakom od pet projekata; bez skipova/retryja |

Jedini pad nastavka bio je `workspace-entry.spec.ts`, prije reloada: korak profila vec postoji,
ali DOCX intake jos nije objavio prihvacanje, pa je `radDocBar` skriven. `setFile` postavlja korak
prije async `admitFile`, a `wireDocumentBar` reagira tek na settled/accepted. Postojece cekanje
`#session=` zato je premjesteno ispred pocetne asercije zaglavlja. Timeouti i sve provjere nakon
reloada su ocuvani. Prvotni pad, trace i screenshot ostaju dostupni. Napredak je ranije pogresno
prenesen kao broj prolaza prema rednom broju testa; konacni JSON i ova tablica ispravljaju to.

Svih 150 odabranih scenarija sada ima prolaz kroz navedene runove; to nije tvrdnja da je cijeli
repozitorijski UX suite zelen. Jedina izmjena izmedju matrice i ciljanog ponavljanja jest redoslijed
u jednom UX testu; 52 otiska provjerena su prije i poslije. Dokumentacija je dopunjena nakon gatea.

Pregledano je **16 novih izvornih screenshotova** (po tri iz pet projekata i screenshot Firefox
pada), uz 43 prethodno pregledana dopunska. Slike povratka prikazuju vraceni ekran, dok fokus
dokazuje `toBeFocused`, ne pretpostavljeni pointer focus ring. `resized-document-dark` u mobilnom
WebKitu uhvatio je jos svijetlu vanjsku pozadinu pri prijelazu: ime je trazena tema, ne potvrda
stabilizirane boje. Axe alata ima zasebnu provjeru stabilizacije.

**Novi otvoren nalaz F10 (P2, zaseban nastavak):** `citat.html:321-324`, mobile-chromium, 320 CSS px:
red gumba Kopiraj / Kopiraj u tekstu / +Dodaj u popis literature izlazi iz papira i desnog ruba.
Dokaz je `completion-browser/free-tools-responsive-cita-22097-ni-CTA-stane-na-uski-zaslon-mobile-chromium/citat-320-dark.png`.
Postojeci responzivni test provjerava zasebnu success CTA poveznicu; taj prolaz nije dokaz ovog
reda. Nije mijenjano u opsegu zatvaranja F01-F09. Nije potvrđena funkcionalna nedostupnost gumba.

[Izvjestaj, sva povijest i pregledane snimke](../output/playwright/visual-audit-implementation-2026-09-29/cross-browser-report.html).
Izvorni audit JPG-ovi, neuspjeli runovi i traceovi sacuvani su. Lokalni WebKit/iPhone emulacija
nisu fizicki Safari/iPhone. Nema produkcijskog, kupovnog ili serverskog repair dokaza, commita,
pusha, mergea ili deploya. Prije eventualnog commita i dalje vrijedi projektni cross-provider gate.

Zavrsni `visual-completion-orphans -- npm run orphan-scan`: PASS exit 0. Vitest 2522,20 s; Vite build 3,85 s.

### 18.7. Zatvaranje F10 i F11 — 2026-09-30

Vlasnik je nakon ponovne provjere zatrazio "Popravi sve". HEAD/base ostaje
`07ae8dd502900c4dd3741211012bb022929c3587`, grana `codex/visual-audit-2026-09-29`.
Ova dopuna zatvara otvoreni F10 iz 18.6 i F11 iz naknadne provjere; prethodni dokazi ostaju sacuvani.

- **F10 zatvoren:** `citat.html` dopusta prelamanje reda gumba. Nova browser regresija mjeri
  rubove gumba, citljivost njihovog teksta i sirinu dokumenta prema zadanom viewportu, umjesto
  potencijalno prosirenog mobilnog `innerWidth`. Matrica: 320/375/390/768/1440 CSS px, obje teme,
  Chromium, mobile-chromium, Firefox, WebKit i mobile-webkit.
- **F11 zatvoren:** `workspace-entry.spec.ts` (identitet i dugo ime) te `save-indicator.spec.ts`
  cekaju stvarnu vidljivost prihvacenog dokumenta do 20 s. Provjere imena, lokalne obrade,
  skracivanja imena i stvarne pohrane ostaju. Kontrolirano kasnjenje intake modula od 12 s
  prolazi u svih pet projekata; vidljivost nakon 12,5–14,5 s pokazuje zasto starih 5 s nije dosta.
- Dodatna korekcija testnog cekanja teme: WebKit izlozi novu CSS varijablu prije naslijedjene
  computed boje. Dva render-framea cekaju se prije provjere boja. Rok, asercije boja, axe pravila
  i negativna kontrola losim kontrastom nisu uklonjeni niti ublazeni.

| Svjeza provjera | Rezultat |
| --- | --- |
| Pocetna dva cijela UX speca | 84/85; jedan mobile-webkit pad cekanja boje na 1440 px, exit 1, sacuvan trace |
| Geometrija i axe nakon korekcije cekanja | 10/10, exit 0, svih pet projekata |
| Identitet, dugo ime i indikator spremanja | 25/25, exit 0, svih pet projekata |
| Prihvat s namjernim kasnjenjem 12 s | 5/5, exit 0, svih pet projekata |
| `npm run check` | exit 0; 670 datoteka, 8976 PASS, 10 postojecih Windows skipova; lint/TS, 27 Deno Edge provjera, Deno smoke i build |
| `orphan-scan` i `git diff --check` | oba exit 0 |

Nema retryja ni skipova u navedenim browser runovima; nema tvrdnje o jednom neprekinutom 85/85
prolazu. Vitest je trajao 2293,40 s, build 4,08 s. Ukupno 375 novih PNG-ova; 19 izravno
pregledanih, ukljucujuci screenshot sacuvanog pada. Svih 53 hashova datoteka odgovaralo je stanju
prije zavrsnih provjera; nakon gatea dopunjeni su samo ovaj audit i plan.

[Zavrsni izvjestaj, naredbe, JSON rezultati, manifesti i screenshotovi](../output/playwright/visual-audit-fixes-2026-09-30/report.html).
Rad ostaje lokalno u worktreeu. Nema commita, pusha, mergea ili deploya. Lokalna emulacija nije
provjera fizickog iPhonea/Safarija niti produkcije; cijeli repozitorijski UX suite nije izvrsen.
Projektni pregled drugog providera i dalje je obvezan prije eventualnog commita.
