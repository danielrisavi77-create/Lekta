# Ponovna provjera 16 pravila iz nacrta, 27. prosinca 2026.

Nijedno od 16 pravila iz #685 nema dovoljno uporišta za bodovanje **u sadašnjem obliku**. Svih 16 ima `status: needs-recheck` i `scored: false`. Ovo je pregled dokaza za odluku recenzenta. Statusi i bodovanje ostaju isti.

## EFZG · starije upute za seminarski rad

- `efzg-seminarski--margins`
- `efzg-seminarski--page-count`

[Upute iz 2003.](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/efzg/efzg-upute-diplomski-seminarski.pdf) na str. 6 preporučuju 10 do 15 stranica, a na str. 30 navode 2,54 cm sa svake strane. [Pravilnik iz 2011.](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/efzg/efzg-pravilnik-zavrsni-seminarski-2011.pdf) na str. 8 u čl. 26 propisuje „margina od 2,5 cm sa svih strana” i navodi „oko 15 stranica osnovnog teksta rada”. Iz opsega se izuzimaju naslovnica, sadržaj, popisi literature, slika i tablica te prilozi.

**Preporuka** je zadržati starije stavke izvan bodovanja prema [odluci o novijem izvoru](../decisions/2026-12-09-najnoviji-izvor-vrijedi.md). Nacrt već boduje `efzg-seminarski--margins-pravilnik-2011`. Iz riječi „oko” ne može se izvesti obvezan raspon 10–15.

## FFST · margine u predlošku

- `ffst-diplomski--margins`
- `ffst-zavrsni--margins`

[Pravilnik iz 2024.](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/ffst/ffst-pravilnik-zavrsni-diplomski-2024.pdf) na str. 5 u čl. 9 upućuje na pravilnik i upute za oblikovanje. [Upute](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/ffst/ffst-upute-pisanje-rada.docx) kažu da „studenti se mogu poslužiti i gotovim predloškom” (86. element `w:p` u `word/document.xml`, brojeno od 1). U tekstu uputa nisam pronašao brojčani zahtjev za margine.

U [predlošku](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/ffst/ffst-predlozak-zavrsnoga-diplomskoga-final.docx) u datoteci `word/document.xml` postoje tri zapisa `w:sectPr/w:pgMar`. Vrijednosti su u dvadesetinama tipografske točke (1440 = 2,54 cm).

| Odjeljak | Gore | Desno | Dolje | Lijevo |
| --- | ---: | ---: | ---: | ---: |
| 1 | 1440 | 1440 | 1440 | 1440 |
| 2 | 1440 | 1440 | 1440 | 1440 |
| 3 | 1320 | 1260 | 280 | 1300 |

**Preporuka** je ispraviti obrazloženje pri sljedećem pregledu nacrta. Samo prva dva odjeljka imaju jednake margine od 2,54 cm. Ni postavke predloška ni margine samog dokumenta uputa (1417) ne dokazuju obvezu za cijeli rad.

## SIMET · opseg i prored završnog rada

- `simet-zavrsni--line-spacing`
- `simet-zavrsni--page-count`

[Arhivski pravilnik iz rujna 2014.](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/simet/simet-pravilnik-studiranje.pdf) u Prilogu II na str. 41 navodi „maksimalno 30 stranica” i „jednostruki prored”. [Pročišćeni tekst iz 2026.](https://www.simet.unizg.hr/sites/default/files/Dokumenti/Pravilnik%20o%20studiranju%202026%20procisceni%20tekst.pdf) u Prilogu II na str. 32 navodi „maksimalno 40 stranica” i „prored 1,5”. Prored potvrđuje i točka 6 na str. 35.

- Čl. 64 na str. 26 uvodi primjenu od 2026./2027. i izričito navodi prestanak važenja pravilnika od 17. srpnja 2024. Arhivski primjerak iz 2014. ne dokazuje sadržaj izdanja iz 2024.
- Čl. 61 st. 1 na str. 25 štiti pravo upisanih prije 1. listopada akademske godine 2023./2024. na dovršetak prema propisima pri upisu. Stavak 3 uređuje iznimku kad se program mijenja tijekom ponavljanja ili mirovanja.

**Preporuka** je za studente na koje se primjenjuje izdanje iz 2026. predložiti najviše 40 stranica i prored 1,5. Prije bodovanja treba utvrditi primjenjivost po upisu i programu. Za ranije upise potrebno je pribaviti odgovarajuće izdanje, uključujući tekst iz 2024.

## UNISB · format papira u četiri sastavnice

- `unisb-btho-zavrsni--paper-size`
- `unisb-btho-diplomski--paper-size`
- `unisb-odhz-zavrsni--paper-size`
- `unisb-odhz-diplomski--paper-size`
- `unisb-sfsb-zavrsni--paper-size`
- `unisb-sfsb-diplomski--paper-size`
- `unisb-teho-zavrsni--paper-size`
- `unisb-teho-diplomski--paper-size`

[Zajedničke upute iz 2024.](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/unisb/unisb-upute-zavrsni-diplomski-2024.pdf) na str. 2 u čl. 3 traže pisanje „samo s jedne strane lista”. Sva tri pojavljivanja oznake A4 u izdvojenom tekstu odnose se na istu rečenicu na str. 6 u čl. 18. Ona počinje riječima „Slike, sheme i dijagrame formata A4 ili nešto većeg od A4” i određuje mjesto uvezivanja tih priloga.

**Preporuka** je svih osam stavki ostaviti izvan bodovanja dok izvor za odgovarajući studij i vrstu rada izričito ne odredi format listova glavnog teksta.

## VUKA · margine strojarskih radova

- `vuka-strojarski-diplomski--margins`
- `vuka-strojarski-zavrsni--margins`

[Upute Strojarskog odjela iz 2025.](https://github.com/danielrisavi77-create/Lekta/blob/46c5da8f87b1b65bb382d3876ddc77e77cb2651b/data/sources/vuka/vuka-strojarski-upute-2025.pdf) na str. 4 izričito navode „Margine 2,0 cm (desno, gore i dolje) i 2,5 cm (lijevo).” Na prikazima korica i naslovnice na str. 5 i 6 nisam pronašao oznake margina od 3 cm koje navodi nacrt.

**Preporuka** je za oba rada recenzentu predložiti 2,5 cm lijevo i 2,0 cm na ostale tri strane, uz izravan citat sa str. 4. Prije uključivanja treba provjeriti obuhvat provjere na dokumentu s posebnim odjeljkom za korice.

## Kako ponoviti provjeru

Pregled obuhvaća sve zapise sa statusom `needs-recheck` u `data/profiles/*/drafts/*.json` na reviziji `77c1f52f`. Poveznice vode na izvorne primjerke prije prijenosa u tekst (#686). Stranice su redni brojevi u PDF datoteci od 1. Za tekst PDF-a korišten je `pdftotext -layout`, a za DOCX izravan pregled XML-a.

Za svih 16 zapisa `verifiedHash` odgovara SHA-256 izvornika. Za svih osam povezanih datoteka iz repozitorija taj se otisak podudara s `original.hash` u [registru](../../data/sources/source-registry.json) ili sa `snapshotHash` kad je sačuvana izvorna datoteka. Za ponovljeni dohvat koriste se adrese `url` iz registra.

- Svježi primjerci triju dokumenata FFST-a, arhivskog SIMET-a i uputa VUKA-e imaju iste otiske kao u repozitoriju.
- Za EFZG je dohvat zaustavljen zbog HTTP 503 za robots.txt, a za UNISB zbog zabrane u robots.txt. Zaključci za te izvore ograničeni su na pohranjena izdanja.
- Deveti dokument, sken SIMET-a iz 2026., provjeren je vizualno na navedenim stranicama. SHA-256 preuzetog PDF-a je `76370d4735824c399bd9c7cdf60ebd2d24a8e180322bca7c7f6283ecf7145fb1`.
