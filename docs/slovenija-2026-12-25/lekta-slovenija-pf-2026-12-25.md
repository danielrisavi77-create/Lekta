# UL PF (Pravna fakulteta Ljubljana), profil za Lekta Sloveniju

Datum: 2026-12-25. Status: **partial**. Opseg, povzetek, ključne besede, jezik, sastav i citiranje u opombama pokriveni su citatima iz službenih PF dokumenata. Pismo, veličina pisma, prored i margine nisu u javno dostupnim dokumentima, pravilnik ih prepušta navodilima komisije, a detaljna navodila postupka su u zatvorenom ŠIS-u. Ništa nije izmišljeno.

## Kako je riješen OCR

Skinuti pravilnik je sken bez tekstualnog sloja (9 stranica, A4, skener KONICA MINOLTA bizhub C250i, 27. 5. 2025., pdftotext daje samo prijelome stranica). Tesseract nije instaliran. Rješenje: stranice renderirane s pdftoppm na 300 dpi, OCR s rapidocr-onnxruntime u venv-u `lekta-crawler/.venv-ocr` (instaliran samo za ovaj posao), svih 9 stranica pročitano. RapidOCR gubi slovenske dijakritike (č, š, ž), pa su ključne stranice 5 i 9 dodatno provjerene vizualno na renderiranim slikama i citati dolje su doslovni, s dijakriticima, kako piše u dokumentu.

## Izvori, kanali, hash

1. **Pravilnik o zaključku študija in magistrskem delu**, potpisan 22. 5. 2025., vrijedi od 1. 10. 2025.
   - URL: https://www.pf.uni-lj.si/assets/Dokumenti/2-stopnja/Pravilnik-o-zakljucku-studija-in-magistrskem-delu-14.pdf
   - Kanal: wayback:20260415010412 (manifest crawlera), datoteka `lekta-crawler/out/dokumenti/ul-pf-f192027a6b77.pdf`
   - SHA-256: f192027a6b7776495543e73eff73037a386e1b1fa62c720da1130672269103d0
   - Kanal čitanja: OCR kako je opisano gore, vizualna provjera stranica 5 i 9.
2. **Priprava magistrskega diplomskega dela**, 1 stranica, izrađena 10. 2. 2020.
   - URL: https://www.pf.uni-lj.si/media/priprava.magistrskega.diplomskega.dela.002.pdf
   - Kanal: Wayback snapshot 20210307025839, pdftotext (ima tekstualni sloj)
   - SHA-256: bd4834d5d82e719f1acfbf0bc189681b96d57243dedbb03348308ebd98012776
3. **Oddaja magistrskega diplomskega dela**, 1 stranica, izrađena 10. 2. 2020.
   - URL: https://www.pf.uni-lj.si/media/oddaja.magistrskega.diplomskega.dela.002.pdf
   - Kanal: Wayback snapshot 20210307032918, pdftotext
   - SHA-256: 931261fd3248fe5950362d987b6ef1f4e15f87abc59b213d5f4bc5cfa429125c
4. **Sklep Komisije za kakovost z dne 15. 6. 2016 o ustreznem navajanju virov v opombah pri oddaji pisnega izdelka**, 1 stranica.
   - URL: https://www.pf.uni-lj.si/media/sklep.komisije.za.kakovost.o.ustreznem.navajanju.virov.v.opombah.pdf
   - Kanal: Wayback snapshot 20170715231206, pdftotext
   - SHA-256: babccbf6896fd3ee071c46bcae467e075902881e4d3dd94b2002b5456bbf7f33
5. **Navodila za citiranje** (https://www.pf.uni-lj.si/media/navodila.za.citiranje.pdf): postoji jedan Wayback snapshot 20240620060758, ali raw dohvat vraća "ERROR - NO DATA", dokument se iz arhive ne može pročitati. Zabilježeno kao nedostupno, sadržaj nepoznat.

## Pravila s doslovnim citatima

### Opseg (verified, pravilnik čl. 18, str. 5)

65.000 do 90.000 znakova bez razmaka, s opombama, bez povzetaka, ključnih beseda, seznama literature, kazala i priloga.

> "Vsebinski del magistrskega dela ne sme obsegati manj kot 65.000 in ne več kot 90.000 znakov brez presledkov, skupaj z opombami (brez povzetkov, ključnih besed, seznama literature, kazala in prilog)."

Isto ponavlja Priprava (str. 1), tamo bez kazala u nabrajanju: "(brez povzetkov, ključnih besed, seznama literature in prilog)". Mjerodavan je noviji pravilnik.

Posljedica nepoštivanja (čl. 18, str. 5): rad ne može biti predložen za nagrade.

> "Magistrske naloge, ki ne upoštevajo omejitev iz tega člena, ne morejo biti predlagane za univerzitetne, fakultetne in druge nagrade, kar preveri komisija za študijske zadeve."

### Povzetek i ključne besede (verified, pravilnik čl. 18, str. 5)

Povzetek na slovenskom i engleskom, najviše 20 redaka, s naslovom rada i najviše 10 ključnih beseda.

> "Magistrsko delo mora obsegati tudi povzetek v slovenščini in angleščini, v katerem so v največ 20 vrsticah predstavljene poglavitne ugotovitve magistrskega dela. Povzetek vsebuje tudi naslov dela in največ 10 ključnih besed."

### Jezik i znanstveni instrumentarij (verified, pravilnik čl. 17, str. 5)

> "Magistrsko delo je praviloma napisano v slovenskem jeziku. O izjemah odloča Komisija za študijske zadeve."
>
> "Magistrsko delo mora biti izdelano z uporabo znanstvenega instrumentarija."

### Oblika i navajanje, tko propisuje (verified da postoji, sadržaj nepoznat, čl. 17, str. 5)

Pravilnik ne navodi pismo, veličinu, prored ni margine. Obliku i navodila o navajanju određuje komisija za študijske zadeve, i to vrijedi i za sve pisane radove tijekom studija.

> "Pri izdelavi magistrskega dela mora študent upoštevati predpisano obliko ter navodila o navajanju, ki jih določi komisija za študijske zadeve."
>
> "Določbe tretjega odstavka tega člena se smiselno uporabljajo za vse pisne izdelke, ki jih študent izdela v okviru študijskega procesa."

Gdje su detaljna navodila (Oddaja, str. 1): u ŠIS-u, zatvorenom studentskom sustavu.

> "Vsa podrobna navodila celotnega postopka se nahajajo v Študentskem informacijskem sistemu (ŠIS)."
>
> "Forma: »ZAKLJUČEK ŠTUDIJA/NAVODILA IN PRAVILA«."

### Citiranje (verified okvir, sklep 15. 6. 2016., str. 1)

Izvori se navode u opombama (bilješkama), po bilo kojem uveljavljenom pristupu koji omogućuje praćenje do izvora u cijelosti navedenog u seznamu literature na kraju rada. Nema propisanog jednog stila (nije APA ni Chicago po imenu).

> "Pri prvi oddaji katerega koli pisnega izdelka mentorju/mentorici, mora študent/študentka poskrbeti za ustrezno navajanje virov v opombah, pri čemer lahko sledi kateremu koli uveljavljenemu pristopu, ki omogoča sledenje viru, ki je v celoti naveden v seznamu literature na koncu pisnega izdelka."

Mentor vraća rad bez sadržajnog pregleda ako navajanje nedostaje ili je tehnički nepotpuno, a nakon ponovne predaje s istim nedostatkom može odbiti rad bez prava ponovne predaje (isti sklep, str. 1). Senat PF upoznat sa sklepom na 9. sjednici 16. 6. 2016.

### Sastav rada (partial, Priprava 2020., str. 1, stariji dokument)

Oblik: naslovnica, prva unutarnja naslovna stran identična naslovnici, povzetek SL i EN, sadržaj, vlastoručno potpisana izjava o avtorskem delu. Sadržajno: kazalo, uvod, jedro, sklep oziroma zaključek, navedba literature in virov, izjava o avtorstvu.

> "Diplomsko delo mora oblikovno zajemati naslednje sestavine: naslovnica, prva notranja naslovna stran, ki mora biti identična naslovnici; magistrsko delo mora obsegati tudi povzetek v slovenščini in angleščini... vsebina diplomskega dela; lastnoročno podpisana izjava o avtorskem delu"
>
> "Diplomsko delo mora vsebinsko zajemati naslednje sestavine: kazalo, uvod, jedro, sklep oziroma zaključek, navedba literature in virov, izjava o avtorstvu"

Napomena: dokument je iz 2020., prije pravilnika iz 2025., pa je sastav označen partial dok se ne potvrdi novijim izvorom. Osnutak mentoru također mora poštivati oblikovne zahtjeve i ograničenje duljine (pravilnik čl. 19, str. 6, OCR).

### Važenje pravilnika (verified, čl. 29, str. 9)

> "Z dnem uveljavitve tega Pravilnika preneha veljati Pravilnik o zaključku študija in magistrskem diplomskem delu z dne 16. 2. 2023."
>
> "Ta pravilnik velja od 1. 10. 2025 in se uporablja za vse postopke, v katerih do 30. 9. 2025 še ni bil opravljen zagovor."

Potpis: dekan prof. dr. Miroslav Cerar, Ljubljana, 22. maj 2025.

## Što fali, nepoznato

- Pismo (font), veličina pisma, prored, margine, poravnanje, numeriranje stranica, izgled naslovnice: **nepoznato**. Nisu u pravilniku 2025., nisu u Pripravi ni Oddaji 2020., nisu u sklepu 2016. Pretraženi kanali: Wayback CDX za pf.uni-lj.si/assets i /media (navodila, navajanje, oblikovanje, citiranje, predloga), web pretraga na slovenskom. Jedini dokument koji po naslovu odgovara, navodila.za.citiranje.pdf, ima pokvaren jedini snapshot (NO DATA). Detaljna navodila su po Oddaji u ŠIS-u iza prijave.
- Točan format opombi i seznama literature po vrstama izvora (knjiga, članak, zakon, sodna praksa, splet): nepoznato, vjerojatno u navodilima za citiranje i ŠIS-u.
- Predložak (docx) za PF: nije pronađen u arhivi domene.

## Sljedeći korak za verified-oblik

Jedan od ovih kanala, bez Daniela: ponovni pokušaj navodila.za.citiranje.pdf kad Wayback snapshot proradi ili izravno s pf.uni-lj.si izvan proxyja, ogledni magistrski rad iz Repozitorija UL (mjerenje pisma, proreda i margina iz PDF-a kao dokaz prakse, označeno kao praksa, ne pravilo), ili ŠIS navodila ako postanu javna. Do tada PF ostaje partial s verified opsegom, povzetkom, ključnim besedama, jezikom i okvirom citiranja u opombama.
