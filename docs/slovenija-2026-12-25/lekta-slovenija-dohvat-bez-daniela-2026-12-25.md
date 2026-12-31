# Slovenija, dohvat PDF-ova bez Daniela

Datum: 2026-12-25. Daniel ne skida ništa. Ovo je posao asistenta i crawlera.

## Zašto je zapelo ovdje, a ne na stranicama fakulteta

Službeni PDF-ovi su javni. Blokada je ovo okruženje: proxy vraća 403 za slovenske domene, živi preglednik odbija izravne PDF adrese, Desktop Commander računari su offline, SSH ključ s ove mašine nije onaj upisan na DESKTOP-4ESPOSP. Ništa od toga nije razlog da Daniel skida datoteke.

## Način koji radi ovdje, odmah

1. Indeks pretrage ima pun tekst indeksiranih službenih PDF-ova. Tako je pročitan FDV Pravilnik o zaključnem delu 2025 cijeli, s člancima: opseg 45 do 80 stranica, 15.000 do 20.000 riječi, povzetek 150 do 250 riječi, ključne 3 do 5, struktura, PDF/A predaja. Oblik upućuje na Navodila FDV.
2. dLib zapis potvrđuje aktualna Navodila FDV 2023, URN:NBN:SI:DOC-SJGSEM91, autori i izdavač. Sam tekst u dLib zapisu nije otvoren.
3. Kopije pravilnika u javnim bazama: FF Pravilnik i Tehnična priporočila pročitani u kopiji, struktura i naslovnica, citiranje po odjelu.
4. Sekundarni izvor s doslovnim citatima iz službenih dokumenata, označen kao sekundarni, ne verified: FE prored 1,5 i margine 20/30 mm, FRI margine 20/30/30/20, Times 12, prored 1,3, IEEE, povzetek 100 do 200, PEF Times ili Arial 12, prored 1,15, opseg 100.000 do 200.000 znakova, PF opseg 65.000 do 90.000 znakova, FDV APA, PF Chicago opombe, MF Vancouver.
5. UM i EF već verified iz datoteka.

Status pošteno: UM, EF verified oblik. FDV pravilnik pročitan iz indeksa, Navodila oblik partial. FF kopija, partial. FE, FRI, PEF, PF vrijednosti s citatom sekundarno, partial dok crawler ne dohvati izvornik s hashom i stranicom. MF samo sekundarno.

## Crawler za produkciju, bez Daniela i bez ovog okruženja

Crawler ne živi u ovom chatu. Radi na serveru ili računalu izvan ovog proxyja, gdje slovenske domene nisu blokirane, kao što radi za Hrvatsku.

Redoslijed po dokumentu:
1. Službeni URL iz registra fakulteta.
2. Dohvat s poštovanjem robots pravila, spremi datoteku, hash, datum, HTTP status.
3. Ako domena blokira, drugi kanal istog dokumenta: dLib, repozitorij sveučilišta, COBISS, arhiva stranice, kopija u javnoj bazi. Svaki kanal zabilježen.
4. Tekst iz PDF-a kodom, pravila s citatom i stranicom, provjeravač potvrdi vrijednost u citatu.
5. Nema kanala, profil ostaje partial s razlogom. Nikad se ne traži korisnika da skida.

Tako algoritam radi za svaku državu: blokada jednog okruženja nije blokada sustava, kanal se mijenja, Daniel se ne uključuje.
