# Lekta Slovenija verified, samostojni zavodi dio 2

Datum provjere: 25. 12. 2026.
Ustanove: sam-fzsv, sam-fzvce, sam-gea, sam-iam, sam-ibs, sam-iedc, sam-mfdps, sam-mps, sam-noa, sam-zrc.
Config: `lekta-crawler/verified-sam2.json`. Crawler: `python3 crawler.py --config verified-sam2.json --out out-verified-sam2 --max-docs 14 --max-pages 40 --jobs 5`, pokrenut dvaput, drugi put s dodanim MFDPŠ seedovima s issbs.si. Izlaz: `lekta-crawler/out-verified-sam2/` (profili.json, manifest.json, izvjestaj.md, dokumenti/, 43 datoteke).
Verified-oblik znači da su pismo/veličina, prored, margine i citiranje potkrijepljeni doslovnim citatom, stranicom i hashom iz službenog dokumenta ustanove. Što izvor ne kaže ostaje nepoznato.

## Sažetak

| ID | Ustanova | Status | Kritična polja iz službenog izvora | Razlog za ne-verified |
|---|---|---|---|---|
| sam-fzsv | Fakulteta za zdravstvene in socialne vede Slovenj Gradec | nepoznato | nijedno | Javni službeni pravilnik, navodila ili predloga za oblikovanje zaključnega dela nisu pronađeni pretragom domene fzsv.si, crawlerom ni Waybackom. Na domeni su statut, poslovnik kakovosti, cjenici i izvještaji. |
| sam-fzvce | Fakulteta za zdravstvene vede v Celju | partial | nijedno kritično | Službeni pravilnici o diplomiranju i magistrskem delu iz 2024. uređuju postupak, ne oblikovanje. Navodila za pripravo pisnih izdelkov postoje prema študijskom vodniku 2023/24, ali javno je nađena samo kopija na FlipHTML5, bez službenog PDF-a i bez Wayback kopije službenog URL-a na fzvce.si ili vzsce.si. |
| sam-gea | Gea College Fakulteta za podjetništvo | nepoznato | nijedno | Javni službeni dokument na gea-college.si nije pronađen. Akreditacijski trag kaže da su pravilnici na intranetu, e-GEA portalu i Moodleu. Stara forum kopija navodila iz 2010./2011. nije služben izvor i nije korištena. |
| sam-iam | IAM Visoka šola za multimedije | nepoznato | nijedno | Javni službeni dokument na iam.si nije pronađen. Samoevalvacijski trag kaže da studenti pravilnike i obrasce dobivaju u referatu, a priročnik preko Moodlea. Neslužbena kopija navodila iz 2007. nije korištena. |
| sam-ibs | IBS Mednarodna poslovna šola Ljubljana | partial | nijedno kritično | Wayback kopije službenih dokumenata s ibs.si postoje, ali među njima nema pravilnika o oblikovanju magistrske naloge. NOK trag spominje Pravilnik o magistrskem delu, sam dokument javno nije pronađen. |
| sam-iedc | IEDC Poslovna šola Bled | nepoznato | nijedno | Javni službeni dokument o oblikovanju thesis ili dissertation rada, citiranju ili predlogi na iedc.si nije pronađen. Pravila su vjerojatno samo za upisane studente, to nije dokazano i ostaje nepoznato. |
| sam-mfdps | Mednarodna fakulteta za družbene in poslovne študije Celje | partial | citiranje samo kao uputa na dokument, bez vrijednosti | Pravilnici o zaključku študija I. i II. stopnje iz 2025. upućuju na Osnovne napotke za rabo znanstvenega aparata (SOP_ONRZA) i priročnik Pisna dela v visokem šolstvu. SOP_ONRZA javno nije pronađen, a javni PDF priročnika na issbs.si je samo izvadak s kazalom, bez poglavlja o pisavi, razmacima i robovima. |
| sam-mps | Mednarodna podiplomska šola Jožefa Stefana | partial | nijedno kritično | Službena Kratka navodila kažu da se delo priprema prema predpisanim predlogama u e-Študentu, odjeljak Dokumenti. Same predloge i dokument Navajanje virov.doc javno izvan e-Študenta nisu pronađeni, pa pismo, prored, margine i citiranje ostaju nepoznati. |
| sam-noa | NOA visoka šola | partial | nijedno kritično | Službeni Pravilnik o študiju na NOA ne sadrži pravila oblikovanja zaključnega dela. FAQ trag kaže da su gradiva i navodila u e-učilnici nakon vpisa. Javna navodila ili predloga nisu pronađeni. |
| sam-zrc | Podiplomska šola ZRC SAZU | partial | citiranje općenito, bez imenovanog stila | Pravilnik o študiju na programih 2. in 3. stopnje traži enoten, z vedo usklajen način citiranja, bez imenovanog stila i bez pisma, proreda i margina. Telbanova skripta iz 2014. je nastavno gradivo i ne zatvara verified. Posebna predloga nije pronađena. |

Ukupno: 0 verified-oblik, 6 partial, 4 nepoznato.

## Dokazi po ustanovi

### sam-fzvce, partial

Službeni dokumenti, izravno s fzvce.si:

- Pravilnik magistrsko delo 2. stopnja, 26. 11. 2024. URL: https://www.fzvce.si/wp-content/uploads/2024/12/Pravilnik-magistrsko-delo-2.-stopnja_26.11.24_final.pdf, hash 9f6ee4bed344f9b5b4bcc45c456cc155114640d52e5042abcafddfffc0f6647a. Jedino izvučeno pravilo je opseg dispozicije, str. 4: "Kratek opis raziskovalnega problema (do 5 strani)."
- Pravilnik o diplomiranju FZVCE, 26. 11. 2024. URL: https://www.fzvce.si/wp-content/uploads/2024/12/Pravilnik-o-diplomiranju-FZVCE_26.11.24_final.pdf, hash d88a32a3cb7ecb51c9e0183530049d4578ee20a9ef3ed2a6ff7e57173a5fa113.
- Ručna provjera teksta svih 13 skinutih FZVCE dokumenata: nema pisma, veličine, proreda, margina ni citiranja za zaključno delo. Crawlerovi nalazi velicina_pisma_pt su lažni, radi se o točkama za izvolitve v nazive u Navodilima za izvajanje meril, npr. "izdana pri mednarodni založbi do 10 točk", str. 8. Odbačeno.
- Trag: Študijski vodnik FZVCE 2023/24 u kazalu ima poglavlje VII. Navodila za pripravo pisnih izdelkov, str. 68, ali kopija je na fliphtml5.com, nije službena domena. Wayback CDX za vzsce.si s filterom vodnik, navodil, pisnih nije dao relevantan dokument.

Nepoznato: pismo/veličina, prored, margine, citiranje.

### sam-ibs, partial

Wayback kopije službenih URL-ova s ibs.si, skinute u prvom prolazu crawlera. U drugom prolazu CDX nije bio dostupan zbog timeouta, pa profili.json drugog prolaza za IBS pokazuje 0 dokumenata, datoteke iz prvog prolaza ostaju u dokumenti/.

- Učni načrt predmeta Magistrska naloga. URL: http://ibs.si/docs/Magisterij/magistrska_naloga.pdf, kanal wayback:20211128084500, hash ee293a477a33db2ac1d247f148e0e47e091e8259203d5b8a76c21c5736c941a1. Opisuje sadržaj i ciljeve, bez oblikovanja.
- Ostali dokumenti: predlog naslova in teme, prijava k zagovoru, pravilnici o ocenjevanju, priznavanju, tutorstvu, mednarodni izmenjavi, študiju za invalide. Nijedan ne daje kritična polja.
- NOK zapis spominje da se magistrsko delo izrađuje u skladu s Pravilnikom o magistrskem delu koji sprejme Senat IBS. Sam pravilnik javno nije pronađen.

Nepoznato: pismo/veličina, prored, margine, citiranje.

### sam-mfdps, partial

- Pravilnik o zaključku študija I. stopnja, 2025. URL: https://mfdps.si/wp-content/uploads/2026/02/22_2025-Pravilnik-o-zakljucku-studija-I.stopnja.pdf, kanal wayback:20260715050844, hash bd31aea0b284b025060f99565d42958f7ef71caf584aa52d81dd27b3e14db912. Str. 3: "Pri pripravi in izdelavi diplomskega dela mora študent ustrezno upoštevati znanstveni aparat v skladu z Osnovnimi napotki za rabo znanstvenega aparata na MFDPŠ (SOP_ONRZA), priročnikom Pisna dela v visokem šolstvu..."
- Pravilnik o zaključku študija II. stopnje, 2025. URL: https://mfdps.si/wp-content/uploads/2026/02/23_2025-Pravilnik-o-zakljucku-studija-II.stopnja.pdf, kanal wayback:20260712030925, hash 22ad8e9d0c29798af8ed9af58909376a5288be0e18578349d200587aa5aa90fe. Ista uputa, str. 3.
- Priročnik Pisna dela v visokem šolstvu in osnove raziskovanja, Celje 2012, stara službena domena issbs.si. URL: https://www.issbs.si/press/ISBN/978-961-6813-12-9.pdf, izravno, hash 2250e4ec7b5cf31c844c212167957e42488de33a36e0c325c927259b8e33ed05. Javni PDF ima samo uvod i kazalo. Kazalo najavljuje poglavlje 4 Oblikovno-tehnična podoba pisnih del, 4.3 Pisava, str. 12, i 4.5 Odstavki in razmiki, str. 14, ali sam tekst poglavlja u javnom PDF-u ne postoji. Crawlerovi nalazi APA i MLA u ovom dokumentu su iz popisa kratica, str. 7, nisu pravilo citiranja. Odbačeno kao dokaz vrijednosti.
- Študijski vodnik 2011/2012, issbs.si, hash 67f16ac514490fe2b3550bbc08a2afbc191a616f9816d75229c7e0b1171c0ce3. Pravilnika o diplomiranju u njemu upućuju na Osnovne napotke za oblikovanje strokovnih del in Osnovne napotke za rabo znanstvenega aparata, bez vrijednosti. Nalaz pismo Times je iz bibliografije, "New York: Financial Times/", odbačeno.

Nepoznato: pismo/veličina, prored, margine, konkretan stil citiranja. Poznata je samo obveza poštivanja SOP_ONRZA i priročnika.

### sam-mps, partial

- Kratka navodila za pripravo magistrskega/doktorskega dela. URL: https://www.mps.si/dokumenti/splet/obrazci/Kratka_navodila_za_pripravo_dela_SLO.pdf, izravno, hash 694a61acd8ec87595c8ac26f1d3ac98c39ef9cd66cde218bc15dd5b7b555078a. Str. 1: "Delo je potrebno strukturno in oblikovno pripraviti v predpisani obliki, ki je določena z ustreznimi predlogami (na voljo na spletni strani MPŠ v e-Študentu / Dokumenti..." Predlogu čine hrbtišče, zunanja naslovna stran, notranja naslovna stran i besedilni del.
- Pravilnik o magistrskem in doktorskem študiju, 2018. URL: https://www.mps.si/documents/4/Pravilnik_o_magistrskem_in_doktorskem_studiju_10072018.pdf, izravno, hash 40d229f3ab4a1dddb33a745eb17a80beb102d5277f5584d5144623b7bab61dde. Str. 11: "Kandidat pri pripravi magistrskega dela oz. doktorske disertacije upošteva tehnična navodila, ki so..." objavljena na spletni strani MPŠ.
- Stare disertacije na mps.si označene kao predloga spominju dokument Navajanje virov.doc, odnosno Citation style.doc. To su studentski radovi i nisu korišteni kao dokaz. Javni URL tog dokumenta i javne predloge izvan e-Študenta nisu pronađeni.

Nepoznato: pismo/veličina, prored, margine, citiranje. Poznata je samo obveza korištenja predloge iz e-Študenta.

### sam-noa, partial

- Pravilnik o študiju na NOA. URL: https://www.mynoa.com/_files/ugd/c0d275_3974967423084838acf2bd3824848590.pdf, izravno, hash 9b14fe1cce23080d1a40b05b4092752861ed30b6298358f82cdd26b1d6a3e1b8. Ručna provjera: uređuje vpis, napredovanje i organizaciju, bez pravila oblikovanja zaključnega dela.
- Pravilnik o sadržaju i obliku diplome odnosi se na diplomu kao listinu i nije korišten.

Nepoznato: pismo/veličina, prored, margine, citiranje.

### sam-zrc, partial

- Pravilnik o študiju na programih 2. in 3. stopnje, 2026. URL: https://ps-zrc-sazu.org/wp-content/uploads/2026/03/PRAVILNIK-O-STUDIJU-2-3-STOPNJE-2026.pdf, izravno, hash 303f024a7a1831f546bf5a52217f24f777ee02575df2fb2accec01e3a27d57cf.
  - Str. 12: "uporablja enoten, z vedo usklajen način citiranja in navajanja literature." Isto str. 17 za disertaciju.
  - Str. 12: dispozicija 8 do 15 strani, približno 1.800 znakov s presledki na strani. Str. 17: disertacija praviloma 160 do 350 strani brez prilog.
  - Imenovan stil citiranja ne postoji u dokumentu. Pismo, prored i margine ne postoje.
- Telban, Metode raziskovanja, argumentiranja in pisanja v humanistiki in družboslovju, skripta 2014 na službenoj domeni, hash a0fb48b0997bdd58495ac0914c79e7910f766caf5e8dc023c29546dbf65ecf99. Nastavno gradivo, pregled sustava citiranja na str. 52 i 53, bez obvezujuće primjene na magistrsko ili doktorsko delo. Nije korištena za verified.

Nepoznato: pismo/veličina, prored, margine, imenovan stil citiranja.

### Nepoznato: sam-fzsv, sam-gea, sam-iam, sam-iedc

Za sve četiri crawler nije našao nijedan relevantan dokument, a ručna pretraga po domeni i imenu, Wayback CDX tragovi i dLib tragovi nisu dali službeni dokument o oblikovanju zaključnega dela. Neslužbene kopije koje postoje za GEA i IAM nisu korištene. Sva kritična polja ostaju nepoznata.

## Napomene o metodi

- Zajedničke datoteke i ustanove drugog agenta nisu dirane.
- Regex nalazi crawlera ručno su provjereni. Lažni nalazi odbačeni: FZVCE točke za nazive kao veličina pisma, MFDPŠ Financial Times kao pismo, popisi kratica APA i MLA kao pravilo citiranja, IEEE poveznice u samoevalvaciji ZRC kao citiranje.
- Wayback CDX je u dijelu prolaza bio nedostupan, HTTPError i TimeoutError. Zato se status IBS temelji na prvom prolazu, a ostali na oba prolaza i ručnoj pretrazi.
- Sljedeći korak za zatvaranje ovih ustanova nije nova pretraga, nego pristup internim dokumentima: FZVCE navodila iz študijskog vodnika, MFDPŠ SOP_ONRZA i puno poglavlje 4 priročnika, MPŠ predloge iz e-Študenta, GEA, IAM, NOA i IEDC navodila iz e-učilnice ili referata.
