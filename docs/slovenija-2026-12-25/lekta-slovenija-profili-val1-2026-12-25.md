# Lekta Slovenija, profili val 1

Datum: 2026-12-25. Nastavak nakon UM i EF PDF-ova koje je Daniel poslao.
Ostali službeni PDF-ovi odavde se ne otvaraju (proxy 403, preglednik odbija PDF), pa su profili ispod `partial`, ne `verified`, dok Daniel ne pošalje datoteke ili se ne dohvate izravno s hashom i stranicom.

## Status

| Profil | Status | Što fali za verified |
|---|---|---|
| UM krovni, svih 17 fakulteta | verified oblik | opseg i citatni stil po fakultetu |
| UL EF | verified oblik i citiranje | opseg po stupnju |
| UL FDV | partial | PDF Navodila 2023, aktualni citatni stil, margine |
| UL PF | partial | pisava, margine, prored, citatni stil |
| UL FE | partial | stilovi iz docx predloge 2026 |
| UL FRI | partial | opseg, potvrda u izvorniku |
| UL PEF | partial | margine, potvrda u izvorniku |
| UL FF | partial, po odjelima | službeni URL, pravila po odjelu |
| UL MF | nepoznato | dokument nije nađen, moguće bez klasičnog zaključnog dela na Medicini |

## Profili, vrijednosti

### UM, krovni za 17 fakulteta
Calibri 12 pt, prored 1,5, margine gore/dolje 30 mm, unutarnja 35, vanjska 25, povzetek do 200 riječi i 5 ključnih, citiranje bira fakultet (APA, Chicago, IEEE, Harvard, MLA, Vancouver), opseg određuje fakultet. Izvor: Skupne usmeritve 2021, PDF 6-13, hash u lekta-slovenija-um-ef-pravila-2026-12-25.md.
Fakulteti koji nasljeđuju: EPF, FERI, FE, FGPA, FKKT, FKBV, FL, FNM, FS, FOV, FVV, FT, FZV, FF, MF, PeF, PF. Za svaki još treba samo iznimka: opseg, citatni stil, posebnosti sadržaja.

### UL EF
Times 12 pt, prored 1,2, margine 2,5/2,5/2,5, unutarnja 3 cm, APA dopuna, autor-godina-stranica, popis numeriran i abecedan, naslov slike iznad slike. Izvor: Navodila 27.5.2024, PDF 1-4.

### UL FDV, partial
Magistrsko 45 do 80 stranica, 15.000 do 20.000 riječi bez kazala, virova i priloga. Starija pravila: Times New Roman 12, prored 1,5, Chicago 15. Aktualni stil za provjeru, sekundarno APA 7 neprovjereno.
Linkovi: https://www.fdv.uni-lj.si/docs/default-source/magistrski-studij-2-stopnje/pravilnik-o-zakljucnem-delu-na-programih-druge-stopnje-doc.pdf?sfvrsn=18 i https://www.fdv.uni-lj.si/docs/default-source/dodiplomski-studij-1-stopnje/navodila-za-pisanje-in-oblikovanje-strokovno-znanstvenih-del-fdv_2017.pdf?sfvrsn=24

### UL PF, partial
Magistrsko 65.000 do 90.000 znakova bez razmaka s opombama, bez povzetka, literature, kazala i priloga. Citatni stil neimenovan, oblik određuje komisija.
Link: https://www.pf.uni-lj.si/assets/Dokumenti/2-stopnja/Pravilnik-o-zakljucku-studija-in-magistrskem-delu-14.pdf

### UL FE, partial
Prored 1,5, margine vanjska i gornja 20 mm, unutarnja i donja 30 mm, citiranje broj u uglatoj zagradi po redoslijedu omembe, opseg dogovor s mentorom, povzetek do 20.000 znakova.
Link docx: https://fe.uni-lj.si/wp-content/uploads/2026/08/zakljucno-delo-predloga-2026.docx

### UL FRI, partial
Margine gore 20, dolje 30, unutarnja 30, vanjska 20 mm zrcalno, Times New Roman ili slična 12, prored 1,3, naslovi Arial/Helvetica, citiranje IEEE broj u uglatoj zagradi, povzetek 100 do 200 riječi pasiv, predaja PDF/A. Word predloge nema, samo LaTeX.
Link: https://www.fri.uni-lj.si/upload/Pravilniki,%20prosnje,%20ceniki%20(NEW)/Pravilniki/slovenska/2025_junij_Navodila_za_magistrsk.pdf

### UL PEF, partial
Times New Roman ili Arial 12, prored 1,15, opseg 100.000 do 200.000 znakova bez razmaka, citiranje po stilu struke teme, jedan stil nije propisan, margine nepoznate.
Link: https://www.pef.uni-lj.si/wp-content/uploads/2023/04/Pravilnik-o-studiju-prve-in-druge-stopnje-cistopis-velja-od-23-2-2023.pdf

### UL FF, partial po odjelima
A4 dvostrano, margine 25 mm, pisava 12, prored 1 ili 1,5, citiranje po sustavu koji objavi odjel, odjeli mogu detaljnija navodila. Službeni URL nije nađen, kopija pravilnika: https://www.lawinsider.com:443/sl/contracts/hSRUHOXTqpP
Profil se ne radi jedan za FF, nego po odjelu.

### UL MF, nepoznato
Dokument nije nađen. Medicina je enoviti magistrski 6 godina, 360 ECTS, završetak ispunjenjem obveza programa. Vancouver i IMRAD iz sekundarnih izvora ne upisuju se kao pravilo bez službenog dokumenta.

## Sljedeći korak, bez Daniela
Crawler izvan ovog okruženja dohvaća izvornike s linkova iz slovenija-pdf-linkovi-2026-12-25.md, ili drugi kanal istog dokumenta: dLib, repozitorij, arhiva, javna kopija. Tada svaki profil dobiva citat, stranicu i hash i postaje verified oblik. Detalji: lekta-slovenija-dohvat-bez-daniela-2026-12-25.md. Daniel ništa ne skida.
