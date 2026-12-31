# Lekta Slovenija verified, samostojni zavodi dio 1 (2026-12-25)

Ustanove: sam-ava, sam-arema, sam-b2, sam-doba, sam-erudio, sam-fd, sam-fkpv, sam-fpe, sam-sfu, sam-fvo.
Config: `lekta-crawler/verified-sam1.json` (vlastiti, seedovi iz web pretrage site:domena i Wayback CDX popisa).
Pokretanje: `python3 crawler.py --config verified-sam1.json --out out-verified-sam1 --max-docs 8 --max-pages 40 --jobs 5`, plus ponovljena pokretanja za nestabilan Wayback dohvat u `out-verified-sam1b` (ava, b2, doba, erudio, fpe) i `out-verified-sam1c` (ava, doba, fpe). Daniel ništa ne skida.
Verified-oblik = kritična polja (pismo/veličina, prored, margine, citiranje) citatom, stranicom i hashom iz službenog dokumenta. Što izvor ne kaže = nepoznato. Status u tablici je ručno provjeren; crawler status je naveden odvojeno jer ima lažne verified (vidi napomene).

## Tablica statusa

| id | ustanova | status (ručno) | crawler | kritična polja | razlog ako nije verified |
|---|---|---|---|---|---|
| sam-ava | Akademija za vizualne umetnosti | partial | verified-oblik (lažno) | veličina 12, prored 1,5, margine, citiranje Harvard; pismo nepoznato | Pravilnik ne imenuje pismo. Crawler je pismo Calibri uzeo iz nepovezanog LA docx dokumenta, to ne vrijedi. |
| sam-arema | AREMA Visoka šola Rogaška Slatina | verified-oblik | verified-oblik | Arial 12, prored 1,5, margine, APA 7 | |
| sam-b2 | B2 Visoka šola za poslovne vede | nepoznato | verified-oblik (lažno za zaključno delo) | sva nepoznata za zaključno delo | Jedini dokument s oblikovanjem je navodilo za autore revije IPR i predloga prispevka, ne pravilo za diplomsko/magistrsko delo. Službeni dokument za zaključno delo nije nađen (web, Wayback CDX vspv.si). |
| sam-doba | DOBA Fakulteta | verified-oblik | partial | Times New Roman 12, prored 1, margine, APA | Crawler regex ne hvata prored zapisan kao "Razmik med vrsticami je 1." Ručno potvrđeno u dokumentu. |
| sam-erudio | ERUDIO Visokošolsko središče | nepoznato | partial (0 pravila) | sva nepoznata | Službeni dokument o oblikovanju zaključne naloge nije nađen (web site:erudio.si, Wayback CDX erudio.si i cookiefree.erudio.si, dLib). Nađen je samo Pravilnik o preverjanju in ocenjevanju znanja, bez oblikovanja. Blog spominje tehnični pregled i diplomski red, ali dokument nije javno dostupan u pretrazi. |
| sam-fd | Fakulteta za dizajn | verified-oblik | partial | Times New Roman 12, prored 1,2, margine, APA 7 | Crawler nije izvukao prored; ručno potvrđen na str. 5 navodila. |
| sam-fkpv | Fakulteta za komercialne in poslovne vede | verified-oblik | verified-oblik | Times New Roman ili Arial 12, prored 1,5, margine, APA | |
| sam-fpe | Fakulteta za pravo in ekonomijo | verified-oblik | partial | Times New Roman 12, prored 1,5, margine, citiranje autor-godina u zagradi | Crawler u završnom pokretanju nije dohvatio ključni pravilnik (Wayback nestabilan); dokument je dohvaćen u out-verified-sam1b i ručno provjeren. Citiranje nema imenovani stil (nije APA/Harvard), pravilo je opisano u pravilniku. |
| sam-sfu | SFU Ljubljana | partial | verified-oblik | veličina 12, prored 1,5, margine, APA; pismo samo primjer | Jedini dokument s oblikovanjem je Navodila diplome FPZ SFU iz 2015. (Wayback snapshot 2015.), a pismo je navedeno samo kao primjer "npr. Times New Roman", nije propisano. Noviji službeni dokument o oblikovanju nije nađen; Navodila za zaključek specialističnega študija (2020.) daju samo citiranje za esej (APA 6 ili Harvard), bez pisma, proreda i margina. |
| sam-fvo | Fakulteta za varstvo okolja | verified-oblik | partial | Arial 11, prored enojen, margine, citiranje autor-godina | Crawler nije izvukao prored i citiranje; ručno potvrđeno u Diplomskom redu. Napomena: Diplomski red je iz 2014., a Navodila za izdelavo seminarske naloge (2023.) imaju drugačije vrijednosti (Arial 10, margine 30/25 mm, razmik 1 vrstica), pa za pilot treba potvrditi koji dokument danas vrijedi za zaključno delo. |

Rezultat: 6 verified-oblik (arema, doba, fd, fkpv, fpe, fvo), 2 partial (ava, sfu), 2 nepoznato (b2, erudio).

## Dokazi po ustanovi

### sam-ava, partial
Dokument: Pravilnik in navodila za pisanje magistrskega dela, https://www.ava.si/wp-content/uploads/2024/04/Pravilnik_in_navodila_za_pisanje_magistrskega_dela.pdf, hash b09e2389708a1c17 (Wayback). Isti sadržaj i u diplomskom pravilniku 2018., hash 82edc64d57b844b3.
- Veličina i prored, str. 9: "V glavnem tekstu se uporablja dvojni razmik (nastavitev 1,5) z velikostjo pisave 12, medtem ko se pri citiranju in referencah uporablja enojni razmik."
- Margine, str. 9: "Zaradi vezave mora biti razmik od notranjega roba strani vsaj 40 mm, medtem ko ostali razmiki ne smejo biti manjši od 15 mm."
- Citiranje, str. 12: "Za navajanje virov pri pisanju seminarskih nalog, diplomskih in magistrskih del na Akademiji za vizualne umetnosti je v uporabi Harvardski sistem navajanja virov"
- Pismo: nepoznato, dokument ga ne imenuje.

### sam-arema, verified-oblik
Dokument: Pravilnik o diplomiranju (sprejet 13. 9. 2025.), https://www.arema.si/Files/pdf/3943.pdf, hash 4fe073da08be4a2c.
- Margine, str. 7: "Dela morajo biti napisana v formatu A4, postavitev strani: notranji rob 30 mm, zunanji rob 20 mm, spodnji in zgornji rob 20 mm."
- Pismo, veličina, prored, str. 8: "Besedila morajo biti napisana z obojestransko poravnavo, velikost črk naj bo 12, pisava ARIAL, razmik med vrsticami pa 1,5."
- Citiranje, str. 9: "V vseh diplomskih nalogah se uporablja enoten sistem citiranja in navajanja virov po standardu APA, 7. izdaja"

### sam-b2, nepoznato
Nađeno samo: Navodila za oddajo prispevka revije IPR, https://www.vspv.si/uploads/1-ipr_navodila_za_avtorje_1.pdf, hash d87075505128f6ac (Times New Roman, prored 1,2, APA 7, str. 2) i predloga prispevka docx, hash 893c38b23c1320a7. To je pravilo za članak u reviji, ne za zaključno delo, pa se ne upisuje kao profil zaključnog dela. Pretrage site:vspv.si i Wayback CDX (1436 URL-ova) nisu dale pravilnik/navodila za diplomsko ili magistrsko delo; samoevalvacijsko poročilo kaže da su navodila za izdelavo seminarskih, diplomskih in magistrskih nalog na internom portalu šole.

### sam-doba, verified-oblik
Dokument: Navodila za pripravo pisnih nalog na dodiplomskem in magistrskem študiju, https://www.fakulteta.doba.si/upload/akti_df/navodila_za_pripravo_pisnih_nalog_na_dodiplomskem_in_magistrskem_studiju.pdf, hash cf5ee91239645581 (Wayback snapshot 2025-08-05, u out-verified-sam1b i out-verified-sam1c).
- Pismo, str. 20: "Besedilo je pisano s pisavo Times New Roman."
- Veličina, str. 20: "Oblika in velikost črk v samem besedilu je mala tiskana in 12 pt."
- Prored, str. 20: "Razmik med vrsticami je 1."
- Margine, str. 20: "Širina robov: levi 2,5 cm, desni 2,5 cm, zgornji 2 cm, spodnji 2 cm"
- Citiranje, str. 25: "je na DOBA Fakulteti predpisana uporaba APA (American Psychological Association) sloga" (poglavlje 5.3.1 Neposredno navajanje virov po APA slogu).

### sam-erudio, nepoznato
Jedini dohvaćeni dokument: Pravilnik o preverjanju in ocenjevanju znanja študenta, hash 3dff96230b3ef54b, bez pravila oblikovanja. Web pretraga, Wayback CDX i dLib nisu dali službeni dokument o oblikovanju zaključne naloge.

### sam-fd, verified-oblik
Dokument: Navodila za oblikovanje pisnih izdelkov na FD (sprejeto 25. 9. 2025.), https://fd.si/wp-content/uploads/2026/05/NAVODILA-ZA-OBLIKOVANJE-PISNIH-IZDELKOV-sprejeto-25.-9.-2025-.pdf, hash 6646c0f9dea308ca.
- Margine, str. 4: "Robove besedila nastavimo: zgornji rob - 35 mm, spodnji rob - 25 mm, notranji rob - 30 mm, zunanji rob - 25 mm."
- Pismo, veličina, prored, str. 5: "Pisava besedila je skozi celotno nalogo Times New Roman v navadnem slogu (normal/reguar), črke so črne barve, velikosti 12 pik, z razmikom med vrsticami 1,2 in obojestransko poravnavo."
- Citiranje, str. 16: "Fakulteta za dizajn je prevzela način navajanja virov po APA 7"

### sam-fkpv, verified-oblik
Dokument: Priročnik za pisanje znanstvenih in strokovnih del na FKPV (Celje, julij 2018), https://www.fkpv.si/wp-content/uploads/2021/06/prirocnik-za-pisanje-znanstvenih-in-strokovnih-del-na-fkpv.pdf, hash 9ebba6d158f90ced.
- Margine, str. 19: "Širina robov strani je: levi 3 cm, desni 2 cm, zgornji in spodnji 2,5 cm."
- Pismo i veličina, str. 20: "Primerna tipa pisave sta »Times New Roman« ali »Arial«" i "V tekstu naloge uporabimo slog Navaden v velikosti 12 pik."
- Prored, str. 21: "Razmik med vrsticami (razen na naslovni strani) pri slogu Navaden naj bo 1,5"
- Citiranje, str. 32: "Vire uredimo skladno z navodili za citiranje Ameriškega psihološkega društva Publication manual of the American Psychological Association (APA)." i str. 96: "upoštevati pravila APA, ki so obrazložena v tem priročniku."

### sam-fpe, verified-oblik
Dokument: Pravilnik zaključne naloge FPE, https://www.katoliski-institut.si/public_resources_cache/files/original/original/12/1292/PRAVILNIK%20-%20zaklju%C4%8Dne.pdf, hash 74799de7b95a7105 (Wayback snapshot 2025-05-20, u out-verified-sam1b).
- Margine, str. 8: "Robovi so: levo 3,5 cm, desno 2,5 cm in obratno na hrbtni strani lista, zgoraj 2,5 cm in spodaj 3 cm."
- Pismo, str. 8: "Predpisuje se uporaba standardne oblike pisave Times New Roman."
- Veličina, str. 8: "Velikost črk v besedilu naj bo 12 pt z navadnim odtisom"
- Prored, str. 8: "Predpisan je razmik med vrsticami z velikostjo 1,5."
- Citiranje, str. 12 (poglavlje IX): "Ob dobesednem navajanju mnenj ali ugotovitev drugih avtorjev je potrebno ustrezni del besedila dati v narekovaje in v sprotni referenci, ki se zapisuje znotraj besedila v oklepaju, natančno in dosledno navesti vir oz. avtorja" i "Sprotne reference, ki se zapisujejo znotraj besedila v oklepaju, so oblikovane po sistemu: Avtor" (nastavak na sljedećoj strani). Imenovani stil citiranja u dokumentu nije naveden.

### sam-sfu, partial
Dokument: Navodila diplome FPZ SFU 2015-01-21, http://sfu-ljubljana.si/wp-content/uploads/2015/01/NAVODILA-DIPLOME-FPZ-SFU-2015-01-21.pdf, hash 9166ebde5bc3d418 (Wayback snapshot 2015-06-08).
- Margine, str. 6: "Stranski rob znaša zgoraj in spodaj 3 cm, levi in desni rob 2,5 cm."
- Veličina i prored, str. 6: "je potrebno upoštevati velikost črk 12 in razmik med vrsticami 1,5."
- Pismo, str. 6: "Pisava mora biti dobro berljiva (npr. Times New Roman)." Samo primjer, nije propisano pismo.
- Citiranje, str. 7: "Seznam literature in citiranje se izdela po aktualni izdaji pravil APA ali po navodilu mentorja"
Noviji dokument Navodila za zaključek specialističnega študija (2020.), hash f7a78157222769b9, str. 20: "Esej naj se drži strogih akademskih standardov (apa 6 ali harvard)." Bez pisma, proreda i margina.

### sam-fvo, verified-oblik
Dokument: Diplomski red (VŠVO, Velenje 2014), https://fvo.si/wp-content/uploads/2026/10/diplomski-red.pdf, hash e1f0a16992d63836.
- Prored, pismo, veličina, margine, str. 7: "Razmik med vrsticami je enojen." i "Tip pisave je Arial, velikost črk je 11, besedilo je obojestransko poravnano. Širina robov: notranji 3 cm, zunanji 2 cm, zgornji in spodnji 2,5 cm."
- Citiranje, str. 10-11: "Navodilo za citiranje in povzemanje literature vključuje naslednji način označevanja: (Althusser 1980, str. 29), (Berger in Luckman 1988, str. 17)" Imenovani stil nije naveden.
Upozorenje o starosti i razlici: Navodila za izdelavo seminarske naloge (julij 2023), hash d158f6dd70e1b63b, str. 9: Arial, veličina 10 pik, robovi spodnji in levi 30 mm, desni in zgornji 25 mm, "Razmik med vrsticami naj bo 1 vrstica". To je dokument za seminarsku nalogu, ne za diplomsko delo, pa vrijednosti nisu miješane.

## Napomene za crawler (ne dirati zajedničke datoteke iz ovog zadatka)
- Lažni verified: AVA (pismo iz nepovezanog docx), B2 (revija umjesto zaključnog dela), SFU (pismo samo primjer, dokument iz 2015.).
- Regex ne hvata prored: "Razmik med vrsticami je 1." (DOBA), "z razmikom med vrsticami 1,2" (FD), "Razmik med vrsticami je enojen" (FVO, hvata se enojni razmik, ne je enojen).
- Wayback dohvat je nestabilan: isti seed u jednom pokretanju prođe, u drugom ne (DOBA navodila, FPE pravilnik, AVA magistrsko). Zato postoje out-verified-sam1b i out-verified-sam1c uz glavni out-verified-sam1.
