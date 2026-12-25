# Lekta Slovenija, nedostajući UL fakulteti FE, PEF, FF, MF, BF, FA

Datum: 2026-12-25. Daniel ništa nije skidao. Sve skinuto kodom u
`lekta-crawler/out4/dokumenti/`, Wayback kad proxy blokira .si, uključujući
Wayback save za dokumente bez snapshota. Pravila su doslovni citati sa
stranicom PDF-a. Za DOCX predloške stranica ne postoji, naveden je stil iz
XML-a predloška. Što izvor ne kaže, piše nepoznato.

## Sažetak

| Fakultet | Status | Službeni dokument | Pismo i veličina | Prored | Margine | Opseg | Povzetek / ključne besede | Citiranje |
|---|---|---|---|---|---|---|---|---|
| FE Elektrotehnika | verified-oblik | Word predloga 2026 i LaTeX predloga | Times New Roman 12, stil Normal | 1,5 u Word predlošku, 1,2 u LaTeX navodilu | 30/20/30/30 mm | dogovor s mentorom | najviše 1 stranica, do 20.000 znakova, ključne besede na istoj stranici | brojčano u uglatim zagradama, IEEE način |
| PEF Pedagoška | verified-oblik | Pravilnik o študiju prve in druge stopnje, čistopis 23. 2. 2023 | Times New Roman ili Arial, 12 | 1,15 | nepoznato | 100.000 do 200.000 znakova bez razmaka | povzetek i ključne besede SL i EN, duljina i broj nepoznati | točno, jedinstveno, po disciplini |
| FF Filozofska | verified-oblik | Pravilnik o zaključku študija 24. 9. 2025 i Tehnična priporočila DOCX | standardno čitljivo pismo, bez imena, 12 | 1 ili 1,5 | 25 mm | nepoznato, odjel može odrediti | izvleček SL i EN, do 5 ključnih beseda SL i EN | sustav koji objavi odjel |
| MF Medicinska | nepoznato | Pravila študija EMŠ Medicina i Dentalna medicina 29. 1. 2024, bez pravila oblika | nepoznato | nepoznato | nepoznato | nepoznato | nepoznato | nepoznato |
| BF Biotehniška | verified-oblik | Navodila za pripravo zaključnih pisnih izdelkov na BF, izdanje 2026 | Times New Roman 12 | oko 40 redaka, npr. 1,15 | oko 25 mm sve | nepoznato u navodilima | izvleček oko 200 riječi, ključne besede bez zadanog broja, povzetek preporučeno 2 stranice | autor i godina |
| FA Arhitektura | partial | Pravilnik o zaključnem delu EMŠA 2024 i Navodila EMŠA travanj 2022 | nepoznato, nije propisano | nepoznato | nepoznato | nepoznato, projektni A3 rad | izvleček do 250 riječi SL i EN, do 6 ključnih beseda | autor i godina, Harvard, APA |

Riješeno s pravilima oblika: 5 od 6. Verified-oblik: FE, PEF, FF, BF.
Partial: FA. Nepoznato: MF.

## FE, Fakulteta za elektrotehniko

Službena stranica: https://fe.uni-lj.si/studij/studentska-pisarna/zakljucno-delo/
Wayback snapshot 20260818141026. Na njoj su Word predloga, LaTeX predloga i
navodilo za oddajo.

Dokumenti:
- `ul-fe-zakljucno-delo-predloga-2026.docx`, službeni URL
  https://fe.uni-lj.si/wp-content/uploads/2026/08/zakljucno-delo-predloga-2026.docx
  Wayback save snapshot 20261225193358, SHA-256
  de2ef16c045cc91128e0fbfdabc7e4d82a4c3d45285f8f68f9cd0a1bfaab195c
- `ul-fe-predloga2018.zip`, https://fe.uni-lj.si/wp-content/uploads/2023/02/Predloga2018_v11.zip
  SHA-256 1ac7d5ebfea9c44e9206fd4192e77b0004fae97a7a3fd83831eddfb1a269729b
- `ul-fe-navodilo-oddaja-2026.pdf`, SHA-256
  421487a7c380ef3b2cea62d2bccb1d020553290ee686d9f300c1129b3625d865
- `ul-fe-overleaf-predloga-2023.pdf`, zrcalo LaTeX navodila, SHA-256
  12710abd1ec1daea995be8d06baae1494f4fcdd1d993158218622cbb5d77d8a7

Pravila:
- Pismo i veličina, iz XML stila Normal Word predloška: Times New Roman,
  `w:sz w:val="24"`, dakle 12 pt. Prored stila Normal je
  `w:line="360"`, dakle 1,5. Poravnanje obostrano.
- Margine, iz XML sekcije Word predloška: gore 1701 twips, desno 1134,
  dolje 1701, lijevo 1701, dakle 30, 20, 30, 30 mm. Format stranice A4.
- Prored i margine, citat iz Word predloška: "Razmik med vrsticami naj bo
  1,5 vrstice, okvirna postavitev besedila pa naj bo 20 mm od zunanjega in
  zgornjega roba ter 30 mm od notranjega in spodnjega roba."
  Napomena: LaTeX navodilo, PDF stranica 25, kaže prored 1,2. Razlika je
  stvarna i zapisana, ne izjednačava se.
- Opseg: "Obseg (dolžina) zaključnega dela se določi v dogovoru z
  mentorjem."
- Povzetek: "Obseg povzetka je za Repozitorij Univerze v Ljubljani omejen
  na 20.000 znakov." i "V povzetku v slovenščini in v enem izmed tujih
  jezikov, ki praviloma obsega največ eno stran, kandidat navede glavne
  rezultate dela".
- Ključne besede: "Za povzetkom se na isti strani navede še ključne
  besede." Broj nije zadan.
- Citiranje: "Sklicevanje na literaturo se v besedilu označi s številko v
  oglatem oklepaju" (LaTeX navodilo, PDF stranica 26). U literaturi
  predloška stoji izvor "Navodila za sklicevanje (citiranje) in navajanje
  uporabljenih virov v IEEE načinu" i datoteka `ieeetrslo.bst`.

## PEF, Pedagoška fakulteta

Službena stranica: https://www.pef.uni-lj.si/studij/informacije-o-studiju/zakljucek-studija/
kaže da pripremu i izradu zaključnog rada uređuje Pravilnik o študiju prve
in druge stopnje.

Dokumenti:
- `ul-pef-pravilnik-studija-2023.pdf`, službeni URL
  https://www.pef.uni-lj.si/wp-content/uploads/2023/04/Pravilnik-o-studiju-prve-in-druge-stopnje-cistopis-velja-od-23-2-2023.pdf
  Wayback snapshot 20231215051257, 18 stranica, skenirano, SHA-256
  c4a06d8f70c4f844532c8860eeb0c7971d6c7fa58a7708f7f1ef22086b6f68ec.
  Noviji snapshot 20250622082037 je oštećen, skraćen na 5.242.880 bajtova,
  datoteka `ul-pef-cdd395d8a6c3.pdf`, ne koristi se za pravila.
- `ul-pef-zagovori-navodila-2023.pdf`, SHA-256
  8c5c666a7620b86cae798cb2f78b10f45a973cd9b8e77a78b64351f772c12b39, postupak
  zagovora, bez pravila oblika.
- `ul-pef-dispozicija-navodila-2025.pdf`, SHA-256
  38a33c6ac4deca56d222080830ce117ac31305697bc6a5da5d2e4b89e397ed11, samo
  dispozicija programa Kognitivna znanost, nije pravilo za zaključni rad.

Pravila, Pravilnik stranica 13, članak 69:
- "Zaključno delo je napisano v formatu A4. Na eni strani je približno
  2.000 znakov. Zaključno delo praviloma obsega od 100.000 do 200.000
  znakov brez presledkov, pisava je praviloma Times New Roman ali Arial,
  velikost črk praviloma 12, razmik med vrsticami 1,15."
- "Poleg običajnih poglavij mora zaključno delo obsegati še povzetek in
  ključne besede v slovenskem in angleškem jeziku."
- Citiranje, stranica 13, članak 68: "Literatura mora biti citirana in
  navedena natančno, enotno in na način, ki je uveljavljen na
  disciplinarnem področju, v katerega se vključuje tema zaključnega dela."
- Margine, duljina povzetka i broj ključnih beseda: u pravilniku nisu
  zadani, nepoznato.

## FF, Filozofska fakulteta

Službena stranica: https://www.ff.uni-lj.si/fakulteta/pravilniki-akti

Dokumenti:
- `ul-ff-pravilnik-zakljucek-2-stopnja-2025.pdf`, službeni URL
  https://www.ff.uni-lj.si/sites/default/files/documents/Pravilnik-o-zakljucku-studija-na-studijskih-programih-druge-stopnje_24.9.2025.pdf
  SHA-256 00470b5178534d08c15e149facba0aae86c9e4481d900fb390c6d472d82eb18b
- `ul-ff-pravilnik-zakljucek-1-stopnja-2025.pdf`, SHA-256
  040bb51fd506be0cb8078979f242ac7c5923e7a9833811dcd64aa80f4d52f87b
- `ul-ff-tehnicna-priporocila-magistrsko.docx`, službeni URL
  https://www.ff.uni-lj.si/sites/default/files/documents/Tehni%C4%8Dna%20priporo%C4%8Dila%20za%20izdelavo%20magistrskega%20dela_0.docx
  SHA-256 1fec1e012ee14d7931fc00fb23d33fdee051e6d016466b828773de4dd06b05d0
- `ul-ff-tehnicna-priporocila-diplomsko.docx`, SHA-256
  1c946cfeb031967152e78261483c866a1bfbf32c8378b893d9b13f0e9596b19e

Pravila:
- Pravilnik 2. stopnje, PDF stranica 4, članak 13: "Magistrsko delo mora
  biti oblikovno in jezikovno ustrezno ter v skladu s tehničnimi
  priporočili." i "Oddelki lahko izdelajo tudi natančnejša tehnična
  navodila (npr. o obveznih poglavjih in njihovem obsegu ali o zahtevanem
  standardu citiranja), ki morajo biti objavljena na spletnih straneh
  oddelka."
- Tehnična priporočila, DOCX bez paginacije: "Besedilo magistrskega dela
  naj bo: dvostransko natisnjeno na papirju formata A4; obojestransko
  poravnano; s standardnimi robovi (25 mm); v dobro čitljivem standardnem
  črkovnem naboru, velikost črk 12, razmik 1 ali 1,5 vrstice."
- "Izvleček – v slovenskem in angleškem jeziku."
- "Ključne besede – do pet ključnih besed v slovenskem in angleškem
  jeziku."
- "Literatura in viri – dosledno po enotnem sistemu navajanja virov, ki ga
  oddelek objavi na svoji spletni strani."
- Ime pisma, opseg i duljina izvlečka: nisu zadani na razini fakulteta,
  nepoznato. Isto vrijedi za diplomsko delo, priporočila su jednaka.

## MF, Medicinska fakulteta

Status nepoznato. Službeni dokument je pronađen i skinut, ali pravila
oblika zaključnog rada u njemu nema, a drugo službeno navodilo nije
pronađeno.

Dokument:
- `ul-mf-pravila-studija-2024.pdf`, Pravila študija za enovita magistrska
  programa Medicina i Dentalna medicina, čistopis 29. 1. 2024, službeni URL
  https://www.mf.uni-lj.si/application/files/2217/0783/6537/PRAVILA_STUDIJA_29.1.2024_cistopis.pdf
  preko https://www.mf.uni-lj.si/download_file/view/17432/488, 25 stranica,
  SHA-256 313aae563006266bd8fea324ed9f2403ffb720dae37d9adf684ea5c1d2054acf.
  Pretraga teksta za diplomsko, magistrsko delo i zaključno ne daje pravilo
  oblika.

Dokaz pretrage: crawler --only ul-mf nije našao dokument kandidata.
site:mf.uni-lj.si upiti bez rezultata. Službene stranice pravilniki-obrazci,
magistrski-programi i doktorski biomedicina navodila-obrazci pregledane
preko Waybacka, na njima nema navodila za oblikovanje zaključnog rada.
Magistrski programi vode na Laboratorijsku biomedicinu, bez navodila
oblika. Šire slovenske pretrage daju radove studenata i druge fakultete,
ne službeno MF navodilo. Zaključak: javno službeno pravilo oblika za MF
nije pronađeno, profil ostaje nepoznato, ništa se ne izmišlja.

## BF, Biotehniška fakulteta

Službena stranica: https://www.bf.uni-lj.si/sl/studij/pravilniki-in-obrazci/pravilniki/

Dokumenti:
- `ul-bf-navodila-zakljucni-pisni-izdelki-2026.pdf`, službeni URL
  https://www.bf.uni-lj.si/mma/Navodila_za_pripravo_zakljucnih_pisnih_izdelkov_na_BF_2026.pdf/2026022013314333/?m=1771590703
  26 stranica, SHA-256
  d3331780686c6c57dcf8f318ea276e1f70b08ad78fd71ffc8c9fcbe07ed85aef
- `ul-bf-pravila-diplomsko-magistrsko-2026.pdf`, SHA-256
  0943832a54554fdf9634254951c7b0ce87d86d5f0e00a63cccac8b6e09ddb4d6
- `ul-bf-pravila-diplomsko-magistrsko-2023.pdf`, SHA-256
  af2042152d9d1f7dbe49c74b5ec24e204b1a15bd8e8e2e27c2efb6b9860dfde0

Pravila, Navodila:
- Margine, PDF stranica 8: "Zaključno delo naj ima vse robove enake:
  približno 25 mm."
- Prored i pismo, PDF stranica 8: "Priporočamo tak razmik med vrsticami,
  da na stran zajamemo okoli 40 vrstic besedila (npr. 1,15 pik)." i
  "črke so črne barve in velikosti 12 pik pisave Times New Roman,
  poravnava je obojestranska."
- Izvleček, PDF stranica 13: "Izvleček naj vsebuje približno 200 besed,
  pišemo pa ga vedno brez odstavkov."
- Ključne besede, PDF stranica 13: "klasifikacijska gesla – vpišemo gesla
  oz. ključne besede, ki jih ločimo z vejicami". Broj nije zadan.
- Povzetek, PDF stranica 16: "delo v slovenščini: slovenski povzetek
  (priporočen obseg sta dve strani)".
- Citiranje, PDF stranica 17: "V besedilu pri citiranju uporabljamo načelo
  navajanja priimkov z letnico."
- Opseg rada: u navodilima nije zadan, nepoznato.

## FA, Fakulteta za arhitekturo

Status partial. Pravila postoje za enoviti magistrski program Arhitektura,
EMŠA. Pismo, veličina, prored, margine i opseg nisu propisani jer je rad
projektni, u A3 mapi.

Službene stranice: https://www.fa.uni-lj.si/studij/zakljucek-studija/ i
https://www.fa.uni-lj.si/studij/zakljucek-studija/magistrsko-delo-emsa/

Dokumenti:
- `ul-fa-pravilnik-zakljucno-delo-emsa-2024.pdf`, službeni URL
  https://www.fa.uni-lj.si/wp-content/uploads/2024/02/Pravilnik-o-zakljucnem-delu-EMSA_priloge-cistopis-2.2.2024.pdf
  17 stranica, skenirano, SHA-256
  07790165d1e10d03e42f531e8ac4461fbbe8411bd12f1abcbfda2c090f3f1c02
- `ul-fa-navodila-izdelava-emsa-2022.pdf`, službeni URL
  https://www.fa.uni-lj.si/wp-content/uploads/emsa-navodila_o_magistrskem_delu-APRIL-2022-2.pdf
  Wayback snapshot 20220623062236, 10 stranica, SHA-256
  f1991383c33aad5086d65fb78375fa73a5afacc6f78172014677f6e00eff9dbd

Pravila:
- Pravilnik, stranica 6, članak 14: "Zaključno delo mora biti izdelano
  skladno z Navodili za izdelavo zaključnega dela EMŠA. Navodila so
  priloga in sestavni del tega Pravilnika."
- Pravilnik, stranica 5, članak 13: "Povzetek se izdela v slovenskem in
  angleškem jeziku."
- Navodila, PDF stranica 6: "Zaključno delo je vezana mapa v ležečem ali
  pokončnem formatu A3 (420 × 297 mm)."
- Navodila, PDF stranica 6: "druga notranja stran vsebuje povzetek v
  obsegu do 250 besed in ključne besede v slovenščini in angleščini".
- Navodila, PDF stranica 7: "Izvleček lahko vsebuje največ 250 besed." i
  "Izvlečku sledijo ključne besede (do šest), ki označujejo vsebino dela."
- Citiranje, PDF stranica 8: "Pri citiranju oziroma pisanju referenc
  upoštevamo harvardski sistem, to je sistem Ameriškega psihološkega
  združenja (APA)".
- Pismo, veličina, prored, margine, opseg: u pravilniku i navodilima nisu
  zadani, nepoznato. Zato partial, ne verified.

## Kako je rađeno

Crawler pokrenut: `crawler.py --only ul-fe,ul-pef,ul-ff,ul-mf,ul-bf,ul-fa
--out out4`, rezultat 1 od 6 s dokumentima. Zatim browser.search slovenskim
upitima i site:domena, službene stranice fakulteta preko Wayback
snapshota, praćenje linkova pravilnici, zaključak študija, magistrsko
delo, skidanje dokumenata kodom, Wayback save za FE predloške, FA navodila
i MF pravila. Skenirani PEF i FA pravilnici čitani kao slike stranica.
PF nije diran.
