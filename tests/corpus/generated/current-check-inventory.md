# Lekta - inventar provjera (auto-generirano)

> Izvor istine je KOD, ne prompt. Hibridno: staticki (makeCheck/issue) + runtime (analyzeDocx).

Hibridni inventar: STATICKI (makeCheck/issue izvor) UNIJA RUNTIME (analyzeDocx nad reprezentativnim profilima). Intake kodovi runtime-dokazani. Nije izvor pravila (CLAUDE.md).

## Brojke

- Provjere ukupno: **75** (bodovane 49, informativne 17, dinamicne/neokinute 9)
- Jedinstveni naslovi nalaza (issue): **77**
- Intake reject kodovi: **6** (+ suspicious signal)
- COMPILED_CHECK_IDS: **39**
- Profili u registru: **2195**
- Provjere bez stabilnog ID-a (faza 1): **75** (svi; ID dolazi u fazi 2)

## Provjere

| Kategorija | Naslov | Bodovano | Statusi | Izvor(i) |
|---|---|---|---|---|
| citations | Abecedni poredak literature | da | pass | src/analysis/analyze-docx.ts:430 |
| citations | Automatizacija citatnog stila | info | unmeasurable | (samo runtime) |
| citations | Citirano → literatura | da | pass/fail | src/analysis/analyze-docx.ts:414 |
| citations | Datumi pristupa mrežnim izvorima | da | pass/unmeasurable/informational | src/analysis/analyze-docx.ts:436 |
| citations | Dosljednost interpunkcije citatnica | da | pass | src/analysis/analyze-docx.ts:429 |
| citations | Fusnote ↔ bibliografija | da | warn | src/citations/legal-citation.ts:30 |
| citations | Isti autor i godina (a/b/c) | da | pass | src/analysis/analyze-docx.ts:431 |
| citations | Klasifikacija pravnih izvora | da | fail | src/citations/legal-citation.ts:30 |
| citations | Kratica id. u istoj bilješci | info | informational | src/citations/legal-citation.ts:30 |
| citations | Literatura → citirano | da | warn/unmeasurable | src/analysis/analyze-docx.ts:414 |
| citations | Lokator uz izravne citate | info | informational | src/analysis/analyze-docx.ts:428 |
| citations | Minimalan broj izvora profila | da | warn | src/analysis/analyze-docx.ts:432 |
| citations | op. cit. → prvo navođenje | da | pass | src/citations/legal-citation.ts:30 |
| citations | Potpunost bibliografskih zapisa | da | pass/unmeasurable | src/analysis/analyze-docx.ts:423 |
| citations | Potpunost prvog navođenja | da | pass | src/citations/legal-citation.ts:30 |
| citations | Pravne fusnote | da | pass/fail | src/citations/legal-citation.ts:30 |
| citations | Prepoznate citatnice | da | pass | src/analysis/analyze-docx.ts:414 |
| citations | Propisi i uvedene kratice | info | informational | src/citations/legal-citation.ts:30 |
| citations | Slijed Ibid. | da | pass | src/citations/legal-citation.ts:30 |
| citations | Sudska praksa | info | informational | src/citations/legal-citation.ts:30 |
| elements | Izvori ispod slika i tablica | da | pass | src/analysis/analyze-docx.ts:439 |
| elements | Naslovi slika i grafikona | da | pass/informational | src/analysis/analyze-docx.ts:438 |
| elements | Naslovi tablica | da | pass/informational | src/analysis/analyze-docx.ts:437 |
| elements | Oblik poveznica | da | pass/informational | src/analysis/analyze-docx.ts:441 |
| elements | Popisi slika i tablica | da | pass | src/analysis/analyze-docx.ts:440 |
| elements | Prazni odlomci | info | informational | (samo runtime) |
| formatting | Automatske fusnote | da | pass/fail | (samo runtime) |
| formatting | Dominantni font | da | pass/fail/informational | (samo runtime) |
| formatting | Format stranice (A3/A0) | da | warn | (samo runtime) |
| formatting | Format stranice (A4) | da | pass/warn | (samo runtime) |
| formatting | Format stranice A4 | da | pass/warn | (samo runtime) |
| formatting | Margine dokumenta | da | informational/pass/fail/warn | (samo runtime) |
| formatting | Oblikovanje fusnota | da | warn/unmeasurable | (samo runtime) |
| formatting | Položaj i stil oznaka fusnota | da | pass | (samo runtime) |
| formatting | Poravnanje osnovnog teksta | da | pass/warn/informational | (samo runtime) |
| formatting | Prored osnovnog teksta | da | pass/unmeasurable/informational/fail | (samo runtime) |
| formatting | Razmak prije i poslije fusnota | da | pass | (samo runtime) |
| formatting | Razmak prije i poslije odlomka | da | pass | (samo runtime) |
| formatting | Veličina osnovnog teksta | da | pass/fail/informational | (samo runtime) |
| structure | Broj glavnih poglavlja | dinamično | - | src/analysis/analyze-docx.ts:386 |
| structure | Brojevi stranica | da | pass/fail/informational | (samo runtime) |
| structure | Brojevi stranica u sadržaju | dinamično | - | src/analysis/analyze-docx.ts:127 |
| structure | Detalji automatskog sadržaja | dinamično | - | src/analysis/analyze-docx.ts:127 |
| structure | Dijelovi verificiranog profila | da | pass/warn | src/analysis/analyze-docx.ts:381 |
| structure | Dubina decimalnog numeriranja | da | pass/informational | (samo runtime) |
| structure | Duljina sažetka u znakovima | da | pass/informational | (samo runtime) |
| structure | Elementi naslovne stranice | da | warn/pass | src/analysis/analyze-docx.ts:401 |
| structure | Etički aspekti empirijskog istraživanja | dinamično | - | src/analysis/analyze-docx.ts:382 |
| structure | Font i veličina sadržaja | dinamično | - | src/analysis/analyze-docx.ts:127 |
| structure | Hijerarhija naslova | da | pass/informational | (samo runtime) |
| structure | Ključne riječi u samom radu | da | pass/warn | src/analysis/analyze-docx.ts:388 |
| structure | Metodološka varijanta rada | dinamično | - | src/analysis/analyze-docx.ts:382 |
| structure | Naslov nesigurnog položaja | dinamično | - | src/audits/structure.ts:61 |
| structure | Naslovi dokumenta ↔ sadržaj | dinamično | - | src/analysis/analyze-docx.ts:127 |
| structure | Naslovnica bez broja stranice | info | informational | (samo runtime) |
| structure | Numeriranje naslova | da | pass | src/audits/structure.ts:30 |
| structure | Numeriranje od prve stranice Uvoda | info | informational | (samo runtime) |
| structure | Oblikovanje naslova po razinama | da | warn/informational/pass | src/audits/structure.ts:29, src/audits/structure.ts:30 |
| structure | Omjer Uvoda i Zaključka | info | informational | src/analysis/analyze-docx.ts:396 |
| structure | Opseg u autorskim karticama | da | informational/warn | src/analysis/analyze-docx.ts:385 |
| structure | Opseg u stranicama | info | informational | (samo runtime) |
| structure | Osnovni dijelovi rada | da | pass/warn/informational | src/analysis/analyze-docx.ts:379 |
| structure | Položaj broja stranice | info | informational | (samo runtime) |
| structure | Poravnanje naslova slijeva | da | pass | src/audits/structure.ts:33 |
| structure | Profilni opseg riječi | da | warn/pass | src/analysis/analyze-docx.ts:395 |
| structure | Raspored naslovne stranice | info | informational | src/analysis/analyze-docx.ts:129 |
| structure | Redoslijed elemenata naslovnice | info | informational | src/analysis/analyze-docx.ts:401 |
| structure | Sadržaj dokumenta | da | fail/informational | (samo runtime) |
| structure | Sažeci u samom radu | da | pass/warn | src/analysis/analyze-docx.ts:387 |
| structure | Shema numeriranja stranica | info | informational | src/analysis/analyze-docx.ts:374 |
| structure | Struktura metodološkog profila | dinamično | - | src/analysis/analyze-docx.ts:382 |
| structure | Tipografija korica i naslovnice | info | informational | src/analysis/analyze-docx.ts:129 |
| structure | Uporaba Word stilova naslova | da | pass/informational | src/analysis/analyze-docx.ts:408 |
| structure | Zahtjevi za ručnu završnu provjeru | info | unmeasurable | (samo runtime) |
| typography | Tehničko-tipografska dosljednost | info | informational | src/analysis/analyze-docx.ts:468, src/analysis/analyze-docx.ts:470 |

## Intake kodovi (runtime-dokazani)

| Kod | Dokazan | Poruka |
|---|---|---|
| too-small | da | Datoteka je premalena da bude pravi Word dokument. Ponovno spremi rad iz Worda k |
| not-zip | da | Datoteka nije pravi .docx dokument (nema Word ZIP potpis). Provjeri da nije prei |
| corrupt | da | Datoteka je oštećena ili nije valjan .docx. Ponovno je izvezi iz Worda (Spremi k |
| macros | da | Dokument sadrži makronaredbe (vbaProject) pa se ne može analizirati. U Wordu ga  |
| no-document | da | U datoteci nije pronađen glavni Word dokument. Ponovno je izvezi iz Worda. |
| empty | da | Dokument je prazan, nema teksta za analizu. Učitaj završni ili diplomski rad s t |
| suspicious | da | dokument bilježi samo 42 riječi |

## COMPILED_CHECK_IDS

`font`, `font-size`, `line-spacing`, `lines-per-page`, `margins`, `citation-style`, `required-sections`, `reference-count`, `word-count`, `page-count`, `toc`, `page-numbers`, `page-number-title-suppression`, `page-number-start-at-intro`, `paper-size`, `justify`, `footnote-font`, `footnote-size`, `footnote-spacing`, `footnote-justify`, `heading-rules`, `element-caption-rules`, `char-count`, `keywords`, `keyword-languages`, `abstract-length`, `access-date`, `quote-locator`, `element-sources`, `bibliography-rules`, `citation-sync-rules`, `legal-footnote-repair-rules`, `table-figure-rescue-rules`, `section-surgery-rules`, `croatian-typography-rules`, `consistency-rules`, `required-section-rules`, `link-rules`, `cross-file-submission-rules`

## Nalazi (issue naslovi)

| Kategorija | Naslov | Severity | Izvor(i) |
|---|---|---|---|
| citations | Citatnice koriste nedosljednu interpunkciju | warning | src/analysis/analyze-docx.ts:429 |
| citations | Fusnote i bibliografija nisu potpuno povezane | warning | src/citations/legal-citation.ts:30 |
| citations | Ibid. nema valjanu prethodnu poveznicu | error | src/citations/legal-citation.ts:30 |
| citations | Isti autor i godina možda nisu razlučeni slovima | warning | src/analysis/analyze-docx.ts:431 |
| citations | Mnogo fusnota nije klasificirano | warning | src/citations/legal-citation.ts:30 |
| citations | Moguća nepravilna uporaba kratice id. | warning | src/citations/legal-citation.ts:30 |
| citations | Moguće premalo izvora prema verificiranom profilu | warning | src/analysis/analyze-docx.ts:432 |
| citations | Mogući izravni citati bez broja stranice | info | src/analysis/analyze-docx.ts:428 |
| citations | Mogući nepotpuni izvori u literaturi | warning | src/analysis/analyze-docx.ts:423 |
| citations | Mogući nepotpuni navodi sudske prakse | warning | src/citations/legal-citation.ts:30 |
| citations | Mogući nepotpuni prvi navodi | warning | src/citations/legal-citation.ts:30 |
| citations | Mrežni izvori bez datuma pristupa | warning | src/analysis/analyze-docx.ts:436 |
| citations | Neispravno ili nejasno upućivanje op. cit. | error | src/citations/legal-citation.ts:30 |
| citations | Neke citatnice nisu pronađene u literaturi | error | src/analysis/analyze-docx.ts:414 |
| citations | Neki izvori iz literature nisu pronađeni u tekstu | warning | src/analysis/analyze-docx.ts:414 |
| citations | Nema pravnih fusnota | error | src/citations/legal-citation.ts:30 |
| citations | Nisu prepoznate autor-godina citatnice | info | src/analysis/analyze-docx.ts:414 |
| citations | Nisu pronađene automatske fusnote | error | (samo runtime) |
| citations | Odabrani citatni stil nije u potpunosti automatiziran | info | src/analysis/analyze-docx.ts:418 |
| citations | Popis literature možda nije abecedno poredan | warning | src/analysis/analyze-docx.ts:430 |
| citations | Provjeri navođenje pravnih akata | - | src/citations/legal-citation.ts:30 |
| elements | Mogu nedostajati izvori uz grafičke elemente | warning | src/analysis/analyze-docx.ts:439 |
| elements | Mogu nedostajati popisi ilustracija | warning | src/analysis/analyze-docx.ts:440 |
| elements | Moguće neispravno zapisane poveznice | warning | src/analysis/analyze-docx.ts:441 |
| elements | Neke tablice nemaju prepoznat naslov | warning | src/analysis/analyze-docx.ts:437 |
| elements | Neki grafički elementi nemaju prepoznat naslov | warning | src/analysis/analyze-docx.ts:438 |
| formatting | Dominantni font ne odgovara profilu | error | (samo runtime) |
| formatting | Format stranice možda nije A4 | warning | (samo runtime) |
| formatting | Format stranice ne odgovara profilu | warning | (samo runtime) |
| formatting | Fusnote odstupaju od pravnog profila | warning | (samo runtime) |
| formatting | Fusnote odstupaju od profila | warning | (samo runtime) |
| formatting | Informativno: Margine su neuobičajene | info | (samo runtime) |
| formatting | Margine nisu jednake očekivanim postavkama | warning | (samo runtime) |
| formatting | Margine su izvan dopuštenog raspona | warning | (samo runtime) |
| formatting | Osnovni tekst nije dominantno obostrano poravnat | warning | (samo runtime) |
| formatting | Prored nije usklađen s profilom | error | (samo runtime) |
| formatting | Veličina osnovnog teksta odstupa | error | (samo runtime) |
| structure | Broj riječi je izvan raspona odabranog profila (uz ±10% toleranciju) | warning | src/analysis/analyze-docx.ts:395 |
| structure | Dokument ne izgleda kao završni ili diplomski rad | error | src/ui/app.ts:909 |
| structure | Elementi naslovnice nisu centrirani | warning | src/analysis/analyze-docx.ts:129 |
| structure | Informativno: Broj stranice nije postavljen desno | info | (samo runtime) |
| structure | Informativno: Nisu prepoznati svi osnovni dijelovi rada | info | (samo runtime) |
| structure | Informativno: Omjer Uvoda ili Zaključka odstupa od FPZG smjernice | info | (samo runtime) |
| structure | Informativno: Provjeri je li naslovnica bez broja stranice | info | (samo runtime) |
| structure | Informativno: Provjeri početak numeriranja na Uvodu | info | (samo runtime) |
| structure | Informativno: Provjeri rimsku i arapsku numeraciju | info | (samo runtime) |
| structure | Korice ili naslovnica odstupaju od predloška | warning | src/analysis/analyze-docx.ts:129 |
| structure | Metodološku varijantu nije moguće pouzdano prepoznati | info | src/analysis/analyze-docx.ts:382 |
| structure | Naslovi ne prate profil razina | warning | src/audits/structure.ts:30 |
| structure | Naslovi nisu poravnani slijeva | warning | src/audits/structure.ts:36 |
| structure | Naslovi sadrže samo skriveni tekst | warning | src/audits/structure.ts:30 |
| structure | Naslovna stranica možda nije potpuna | warning | src/analysis/analyze-docx.ts:401 |
| structure | Nedostaju dijelovi odabranog metodološkog profila | warning | src/analysis/analyze-docx.ts:382 |
| structure | Nedostaju mogući obvezni dijelovi verificiranog profila | warning | src/analysis/analyze-docx.ts:381 |
| structure | Neke stavke sadržaja nemaju broj stranice | warning | src/analysis/analyze-docx.ts:127 |
| structure | Neki naslovi možda nisu označeni Word stilom | warning | src/analysis/analyze-docx.ts:408 |
| structure | Nije moguće utvrditi: rad je učitan kao PDF | info | src/analysis/analyze-docx.ts:453 |
| structure | Nije prepoznat osvrt na etičke aspekte | warning | src/analysis/analyze-docx.ts:382 |
| structure | Nije pronađen sadržaj | error | (samo runtime) |
| structure | Nisu prepoznati svi osnovni dijelovi rada | warning | src/analysis/analyze-docx.ts:379 |
| structure | Nisu pronađeni automatski brojevi stranica | error | (samo runtime) |
| structure | Numeriranje naslova nije dosljedno | warning | src/audits/structure.ts:30 |
| structure | Odabrana metodološka varijanta možda ne odgovara dokumentu | warning | src/analysis/analyze-docx.ts:382 |
| structure | Omjer Uvoda ili Zaključka odstupa od FPZG smjernice | info | src/analysis/analyze-docx.ts:396 |
| structure | Opseg je izvan propisanog raspona | warning | (samo runtime) |
| structure | Profil ograničeno terenski testiran | info | src/analysis/analyze-docx.ts:345 |
| structure | Provjeri ključne riječi u samom radu | warning | src/analysis/analyze-docx.ts:388 |
| structure | Provjeri rimsku i arapsku numeraciju | info | src/analysis/analyze-docx.ts:374 |
| structure | Provjeri ručno je li naslov poglavlje ili naslov rada | info | src/audits/structure.ts:63 |
| structure | Provjeri sažetke u samom radu | warning | src/analysis/analyze-docx.ts:387 |
| structure | Rad ima više glavnih poglavlja od katedarske preporuke | info | src/analysis/analyze-docx.ts:386 |
| structure | Redoslijed naslovne stranice nije očekivan | warning | src/analysis/analyze-docx.ts:401 |
| structure | Ručna završna provjera verificiranog profila | info | src/analysis/analyze-docx.ts:406 |
| structure | Sadržaj možda nije ažuriran | warning | src/analysis/analyze-docx.ts:127 |
| structure | Sadržaj nije oblikovan kao glavni tekst | warning | src/analysis/analyze-docx.ts:127 |
| structure | Službene tehničke provjere | info | (samo runtime) |
| typography | Pronađene su tehničko-tipografske nedosljednosti | warning | src/analysis/analyze-docx.ts:468, src/analysis/analyze-docx.ts:470 |
