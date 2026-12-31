# Lekta algoritam za svaku državu: kako naći sva sveučilišta, fakultete i pravila

Datum: 2026-12-25. Status: plan i algoritam, ništa nije pokrenuto. Redoslijed ostaje Hrvatska i prvi plaćeni pilot prvo. Širenje ide zemlju po zemlju, kao Formatigo, ali s dubinom hrvatske Lekte: gotov profil konkretnog fakulteta, službeni izvor svakog pravila, besplatna lokalna analiza.

## Kratki odgovor

Algoritam ima pet koraka i isti je za svaku državu: službeni registar ustanova, crawler po domeni svake ustanove, izvlačenje pravila u istu shemu profila, ogledni rad za zlatni test, tjedna provjera izvora. Mijenja se samo jezik upita, registar i hijerarhija pravila. Slovenija je primjer u zadnjem poglavlju.

## 1. Korak 1: popis ustanova iz službenog registra

Nikad se ne kreće od Googlea naslijepo. Svaka država ima tijelo koje akreditira visoke škole i vodi javnu evidencu. To je izvor istine tko postoji.

Gdje se traži registar, po vrsti države:

- Agencija za kvalitetu visokog obrazovanja: Hrvatska AZVO, Slovenija NAKVIS, Srbija NAT, Bosna i Hercegovina HEA, Crna Gora AKOKVO, Sjeverna Makedonija Odbor za akreditaciju, Njemačka Akkreditierungsrat, Francuska HCERES, Španjolska ANECA, Italija ANVUR, Poljska PKA.
- Ministarstvo obrazovanja i godišnji upisni natječaj: daje aktivne programe po ustanovi i stupnju za tekuću godinu.
- Nacionalna stranica za strane studente: Study in Slovenia, Study in Croatia, Study in Germany i slične. Dobra za domene, nikad potpuna, uvijek se križa s registrom.
- Međunarodni popisi kao rezerva i provjera: WHED, UNESCO, ETER, ROR za domene i identifikatore.

Iz registra se pravi tablica: država, ustanova, članica ili fakultet, grad, domena, programi, stupnjevi, broj studenata ako je javan, status akreditacije. Duplikati se spajaju po domeni i identifikatoru, zatvorene ustanove se označavaju, ne brišu.

Prioritet po broju studenata, ne po abecedi. Prvi val uvijek pokriva većinu studenata zemlje s najmanje ustanova.

## 2. Korak 2: crawler po domeni ustanove

Za svaku ustanovu crawler ide samo na njezinu službenu domenu i poddomene fakulteta. Poštuje robots.txt, ne zaobilazi zaštite, ne skida radove studenata u masi.

Što crawler traži, četiri vrste dokumenata:

1. Pravilnik o završnom, diplomskom i doktorskom radu.
2. Tehničke upute za oblikovanje rada.
3. Word predložak rada. Najjači dokaz, stilovi se čitaju izravno iz datoteke.
4. Obrasci: izjava o autorstvu, prijava teme, suglasnost za repozitorij.

Upiti se pišu na jeziku države, po domeni. Obrazac upita, prevodi se za svaku državu:

- upute za pisanje završnog rada
- pravilnik o diplomskom radu
- tehničke upute oblikovanje
- predložak diplomski rad docx
- izjava o autorstvu
- citiranje i navođenje literature
- seminarski rad upute

Svaki dohvaćeni dokument sprema se s adresom, datumom dohvaćanja i hashom. Promjena hasha diže zastavicu, profil se ne mijenja tiho.

## 3. Korak 3: hijerarhija pravila

Pravila rijetko žive na jednoj razini. Algoritam ih slaže od općeg prema posebnom, iznimka pobjeđuje:

1. Nacionalna norma, ako postoji. Brazil ABNT, Njemačka DIN, međunarodni stilovi APA, Chicago, Vancouver, IEEE, ISO 690.
2. Sveučilišna krovna uputa, ako postoji. Maribor je ima za svih 17 fakulteta, Ljubljana nema.
3. Fakultetske upute.
4. Programske ili katedarske iznimke.
5. Upute mentora, samo ako su javne i zapisane.

Svako pravilo u profilu nosi izvor, razinu i datum provjere. Gdje se izvori sukobljavaju, profil kaže koji izvor pobjeđuje i zašto, ne skriva sukob.

## 4. Korak 4: izvlačenje u istu shemu profila

Motor se ne mijenja po državi. Svaki profil puni istu shemu kao hrvatski:

- naslovnica i unutarnja naslovnica, što smije i ne smije
- izjava o autorstvu, mjesto i obrazac
- sažetak na jeziku rada i na engleskom, ključne riječi, duljina
- sadržaj, popisi tablica i slika
- margine, pismo, veličina, prored, poravnanje, numeracija stranica
- naslovi, stilovi, numeracija poglavlja
- tablice i slike, naslovi, izvor ispod slike
- citiranje: stil, usklađenost citata u tekstu s popisom literature
- opseg po stupnju, jezik rada, predaja, format datoteke, repozitorij

Izvlačenje radi AI sesija po fakultetu uz dokument, druga sesija ili čovjek provjerava svako pravilo uz izvor. Pravilo bez izvora ne ulazi u profil.

## 5. Korak 5: ogledni rad i zlatni test

Profil nije gotov dok ne prođe ogledni rad. Izvor oglednih radova je repozitorij ustanove ili nacionalna mreža repozitorija: Hrvatska Dabar, Slovenija openscience.si, svaka država ima svoju mrežu, a u pozadini su OpenAIRE i BASE.

Ogledni rad služi samo za provjeru da profil prepoznaje ispravan rad bez lažnih nalaza. Bez pravne osnove radovi se ne zadržavaju, ne kopiraju u korpus i ne koriste za treniranje modela. Korpus za podudaranje i plagijat gradi se samo uz ugovor s ustanovom ili privolu studenta, u svakoj državi po njezinom zakonu i GDPR-u gdje vrijedi.

Profil bez oglednog rada ostaje djelomičan, ne proglašava se verified. Ista lekcija kao FPZG matrica u Hrvatskoj, 21 prolaz i 25 djelomično zbog dva profila bez oglednog rada.

## 6. Jezik svake države

Jezik je poseban posao, ne prijevod sučelja:

- pravopis, gramatika, interpunkcija, navodnici, velika slova
- rječnik i korpus jezika, provjera licence prije ugradnje, samo dopuštene licence
- citatni stilovi struke na tom jeziku
- besplatna analiza lokalno u pregledniku studenta, plaćeni popravak na poslužitelju uz jasnu najavu prije slanja

## 7. Valovi i redoslijed država

Unutar države: val 1 najveća sveučilišta, val 2 ostala sveučilišta, val 3 samostojni zavodi po broju studenata, val 4 više škole i srednje škole tek uz potražnju.

Između država, redoslijed po blizini jezika i pravila: Hrvatska, Bosna i Hercegovina, Srbija, Crna Gora, Slovenija, Sjeverna Makedonija, pa dalje po veličini tržišta i postojanju nacionalne norme, jer norma ubrzava cijelu državu.

Svaki val: popis iz registra, dohvat dokumenata, izvlačenje, profil, ogledni rad, zlatni test, tjedna provjera izvora. Ništa se ne objavljuje kao gotovo prije zlatnog testa.

## 8. Automatizacija

- Skripta za registar: evidencija agencije i upisni natječaj u tablicu ustanova.
- Crawler za domene: upiti na jeziku države, spremanje PDF i DOCX s datumom i hashom.
- Izvlačenje pravila: AI sesija po fakultetu, provjera uz izvor.
- Tjedna provjera službenih izvora kao u hrvatskoj Lekti, promjena diže zastavicu.
- Matrica verified po državi: prolaz, djelomično, pad, po profilu i vrsti rada.

## 9. Primjer: Slovenija

Detaljan plan je u lekta-slovenija-plan-2026-12-25.md. Sažetak algoritma na Sloveniji:

- Registar: NAKVIS evidenca akreditiranih zavoda i programa, eVŠ razpis za aktivne programe, Study in Slovenia za domene.
- Veličina: Ljubljana 23 fakulteta i 3 akademije, oko 39.000 studenata; Maribor 17 fakulteta, oko 14.000; Primorska oko 5.800; plus manja sveučilišta i oko 36 samostojnih zavoda. Procjena 250 do 400 profila.
- Hijerarhija: Maribor krovne Skupne usmeritve za 17 fakulteta, Ljubljana svaka članica svoja pravila. Zato val 1 Ljubljana i Maribor, Maribor brži.
- Dokumenti po fakultetu: pravilnik o zaključnem delu, navodila za pripravo, predloga docx, izjava o avtorstvu. Upiti na slovenskom po domeni.
- Ogledni radovi: RUL, DKUM, RUP, RUNG i ReVIS preko openscience.si, samo zlatni testovi.
- Jezik: č š ž, dvojina, Fran i SSKJ, provjera licence rječnika.

## Granice

Algoritam ne dokazuje potražnju ni cijenu u novoj državi, to se provjerava prije vala 1. Brojevi ustanova i studenata potvrđuju se u registru pri pokretanju. Zadržavanje studentskih radova za korpus uvijek traži ugovor ili privolu, besplatna analiza sama po sebi nije pravna osnova za treniranje.

## Rupe i poboljšanja, 2026-12-25

Rupe u prvom planu:
1. Registar ne daje domene fakulteta ni programe po stupnju uvijek, treba drugi izvor i ručna provjera spajanja.
2. Pravila često nisu javna, iza prijave ili u Merlinu, tada profil ostaje djelomičan i traži se od fakulteta.
3. Predložak i pravilnik mogu se sukobiti, pobjeđuje noviji službeni dokument, sukob se zapisuje.
4. Ogledni rad u repozitoriju može biti stariji od pravila, test vrijedi samo uz datum pravila.
5. Jezik: rječnik bez licence ne ide u proizvod, provjera licence prije gradnje.
6. Trošak po državi: izvlačenje i provjera po fakultetu, val 1 mora pokriti većinu studenata inače ne isplati.
7. Potražnja i cijena po državi provjeravaju se prije vala, ne poslije.
8. Korpus: privola studenta mora biti slobodna, bez uvjetovanja besplatne analize, inače nije valjana.

Poboljšani algoritam dodaje: ocjenu pouzdanosti profila, datum pravila, sukobe izvora, trošak po profilu, prag odustajanja od države.

## Brže, jeftinije, preciznije, 2026-12-25

Načelo: deterministički kod prvo, AI zadnji i samo za nejasno. Nula grešaka ne postoji, cilj je da nijedno pravilo ne uđe bez dokaza i da nepoznato ostane nepoznato, ne izmišljeno.

### Manje tokena

1. Ne čitati cijele stranice ni cijele pravilnike. Crawler prvo sitemap i poznati obrasci adresa, pa ciljana pretraga po domeni. Dokument se rangira bodovima: predložak docx najviše, tehničke upute, pravilnik, obrazac. Samo najbolja 3 dokumenta po fakultetu idu dalje.
2. Iz DOCX predloška stilovi, margine, pismo, prored i numeracija čitaju se kodom iz XML-a, bez AI i bez tokena. To je najprecizniji izvor i besplatan.
3. Iz PDF-a kod izvlači tekst i rečenice s brojevima, jedinicama i ključnim riječima pravila. AI dobiva samo te rečenice s kontekstom, ne cijeli dokument. OCR samo za skenirane dokumente bez teksta.
4. Nasljeđivanje i razlika: krovna pravila sveučilišta izvlače se jednom, fakultet dobiva samo svoje iznimke. Isti dokument po hashu nikad se ne obrađuje dvaput, u cijelom svijetu.
5. Klasteriranje profila: fakulteti s istim pravilima dijele jedan profil, razlika se zapisuje kao iznimka. Maribor 17 fakulteta tako postaje 1 profil i iznimke, ne 17 obrada.
6. Mali model razvrstava dokumente i rečenice, veliki model samo sukobe i nejasne rečenice. Svaki poziv ima proračun tokena po profilu, prekoračenje diže zastavicu.
7. Nepromijenjen hash izvora znači nula tokena u tjednoj provjeri. Mijenja se samo promijenjeni odlomak.

### Maksimalna preciznost

1. Svako pravilo nosi doslovan citat izvora, stranicu ili odlomak, adresu, datum i hash. Provjeravač kodom potvrđuje da citat stvarno sadrži vrijednost pravila, na primjer broj margine i jedinicu.
2. Jedinice se normaliziraju kodom: cm, mm, inch, pt, prored. Sukob predloška i pravilnika ne rješava AI nego pravilo: noviji službeni dokument pobjeđuje, sukob ostaje zapisan.
3. Dva izvora za kritična pravila gdje postoje, predložak i upute. Jedan izvor znači niža pouzdanost, ne verified.
4. Suzdržavanje: što izvor ne kaže, profil ne tvrdi. Polje ostaje prazno s oznakom nepoznato, studentu se ne prijavljuje lažna greška.
5. Zlatni test u dva smjera: ispravan ogledni rad prolazi bez nalaza, a namjerno pokvaren rad, jedna greška po pravilu, mora pasti točno na tom pravilu. Time se mjere lažni nalazi i propuštene greške po profilu.
6. Matrica pokrivenosti po profilu: koliko polja sheme ima izvor, koliko je nepoznato, datum pravila. Verified tek kad su kritična polja pokrivena i oba zlatna testa prolaze.
7. Ljudska provjera samo uzorak i sukobi, ne sve. Uzorak raste ako stopa grešaka raste.

### Brzina

1. Valovi paralelno po fakultetima, ali jedan posao po fakultetu i zajednički cache dokumenata.
2. Prioritet po broju studenata: prvih 20 posto ustanova obično pokriva većinu studenata, ostatak tek uz potražnju.
3. Država s nacionalnom normom ide brže, norma se izvlači jednom. Jezični paket dijeli se među državama istog jezika.
4. Zaustavno pravilo: kad novi fakulteti daju samo klastere koji već postoje, država je zasićena, ostatak ide u djelomično.

### Preostale rupe

- Pravila iza prijave ne mogu se dohvatiti, profil ostaje djelomičan dok fakultet ne da dokument.
- Ogledni rad stariji od pravila može lažno pasti, test vrijedi uz datum pravila.
- Mentorove usmene upute ne postoje u izvorima, profil ih ne može znati.
- Licenca rječnika i korpusa po jeziku i dalje je uvjet prije gradnje.
- Trošak je uglavnom provjera sukoba i oglednih radova, ne tokeni, kad se radi ovako.
