# Lekta crawler napravljen i pokrenut, Slovenija

Datum: 2026-12-25. Daniel ništa ne skida. Crawler sam pretražuje, skida i izvlači pravila.

## Gdje je

Mapa lekta-crawler u ovoj mapi funkcije:
- crawler.py, motor, samo standardna biblioteka, bez AI i tokena
- slovenija.json, 44 ustanove: UM krovno, 26 članica Ljubljane, 17 fakulteta Maribora, domene i upiti na slovenskom
- test_crawler.py, 6 testova, svi prolaze
- README.md, kako pokrenuti i kako dodati drugu državu
- out/, out3/, skinuti dokumenti, profili.json, manifest.json, izvjestaj.md

Pokretanje: python3 crawler.py za cijelu Sloveniju, --only za pojedine fakultete, --jobs 4 paralelno po ustanovama.

## Kako sam pretražuje

1. Otkrivanje po domeni fakulteta: seed URL-ovi, sitemap, pretraživač upitima site:domena na slovenskom (pravilnik zaključno delo, navodila izdelavo, predloga docx), Wayback CDX popis arhiviranih dokumenata domene, BFS po službenoj domeni. Linkovi bodovani ključnim riječima, predložak docx najviše bodova, urnik i novice negativno.
2. Dohvat lancem kanala: izravno uz robots.txt i rate limit po domeni, pa Wayback Machine snapshot izvornog URL-a. U ovom okruženju proxy blokira .si domene izravno, pa je Wayback nosio dohvat. Na serveru izvan proxyja izravan kanal radi. Svaki dokument spremljen s hashom, datumom, kanalom i statusom, dedupe po hashu i putanji.
3. Izvlačenje kodom: PDF pdftotext po stranicama, DOCX stilovi, margine, pismo i prored iz XML-a. Pravila determinističkim regexom, svako s doslovnim citatom, stranicom, URL-om i hashom. Što izvor ne kaže, ostaje nepoznato. Skenirani PDF bez teksta označava se za OCR, pravilo se ne izmišlja.

## Rezultat prvog pokretanja, val 1

Skinuto sam, bez Daniela, 5 dokumenata u prvom valu i još FFA i FKKT u drugom, bez seedova, samo otkrivanjem:
- UM krovno: verified-oblik, 18 pravila. Calibri, prored 1,5, margine, povzetek, ključne besede, citiranje.
- UL EF: verified-oblik, 9 pravila. Times 12 pt, prored 1,2, margine 2,5 i 3 cm, APA.
- UL FRI: verified-oblik, 11 pravila. Margine 20/30/30/20 mm, Times New Roman, prored, citiranje.
- UL FDV: partial, 8 pravila. Opseg 45 do 80 strani, 15.000 do 20.000 besed, povzetek 150 do 250. Navodila oblikovanja nema snapshot, kanal zabilježen.
- UL PF: partial, pravilnik skinut ali skeniran bez teksta, treba OCR.
- UL FFA: partial, 9 pravila, navodila pronađena otkrivanjem.
- UL FKKT: partial, 9 pravila, navodila pronađena otkrivanjem.
- UL FE, PEF, FF, MF, BF, FA: još bez dokumenata, razlozi u manifestu, nema snapshota ili kandidata iznad praga. Profil ostaje nepoznato, ne izmišlja se.

## Granice pošteno

Wayback snapshot može biti stariji od danas, datum snapshota piše u kanalu svakog dokumenta. Verified ovdje znači kritična polja oblika pokrivena citatom iz službenog dokumenta, ne još zlatni test s oglednim radom. Za produkciju crawler ide na server izvan ovog proxyja, tjedna hash provjera hvata promjene, OCR za skenirane pravilnike, pa ogledni rad i zlatni test po profilu.

## Dodatak 2026-12-25, nedostajući UL fakulteti riješeni

Nastavak za FE, PEF, FF, MF, BF, FA, detalji u
lekta-slovenija-nedostajuci-2026-12-25.md, dokumenti u lekta-crawler/out4/dokumenti/.
Crawler --only dao je 1 od 6, ostalo riješeno službenim stranicama preko
Waybacka, praćenjem linkova pravilnici i zaključak študija, te Wayback
save za dokumente bez snapshota. Rezultat: FE, PEF, FF i BF verified-oblik,
FA partial jer EMŠA navodila ne propisuju pismo, prored, margine ni opseg,
MF nepoznato jer službeno pravilo oblika nije pronađeno, Pravila študija
skinuta i u njima ga nema. PF nije diran.
