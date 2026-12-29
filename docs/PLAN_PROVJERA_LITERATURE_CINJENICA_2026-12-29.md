# Plan stroge provjere literature i činjeničnih tvrdnji za Lekta i Ducturu

Datum: 29.12.2026.
Temelj: provjere šest radova istog dana, Danielov diplomski i završni rad, diplomski rad Nine Mikulandre, doktorski rad Višeslava Raosa, završni radovi Vida Odaka i Damira Lelasa po FPZG pravilima. Izvještaji su u `~/workspace/user/provjera-*.md`.

## 1. Kratak odgovor, treba li AI

Treba djelomično, ne za sve i ne kao prvi korak.

Od onoga što je stroga provjera 29.12.2026. našla, otprilike:

- oko 60 posto nalaza je determinističko, oblik citatnice, slaganje citatnice i literature, redoslijed, godine, stranice, zbrajanje tablica, postoci, indeksi. Za to AI ne treba i AI bi tu bio lošiji, jer mora biti točan svaki put, a ne uvjerljiv.
- oko 25 posto je dohvat izvora, postoji li referenca, jesu li autor, naslov, godina, volumen i stranice točni, što piše u službenoj bazi. Za to trebaju baze i dohvat, ne generativni model.
- oko 15 posto je semantičko, podupire li izvor tvrdnju, je li nalaz prikazan suprotno, je li zaključak prejak za metodu. Samo tu treba model, i to kao pomoć s obaveznim suzdržavanjem kad dokaz nije jasan.

Zaključak: gradimo prvo deterministički motor i dohvat izvora. Model dolazi zadnji, iza prekidača, samo za tvrdnje koje se ne mogu riješiti pravilima i bazama. Tako funkcija radi i bez AI-ja, što je važno za Ductura Copilot načelo, deterministički, bez LLM-a, isti ulaz isti izlaz, i za cijenu i privatnost.

## 2. Što su provjere pokazale, vrste grešaka

### 2.1 Formalne greške citiranja, determinističke

Primjeri iz provjera:

- citatnica u krivom obliku, Odak oko 52 citiranja, 0 sa stranicom izvora i 0 u FPZG obliku
- sva tri autora u citatnici umjesto prvog i i dr, Danielov diplomski 9 puta, završni 7 puta
- ibid 6 puta, dva oblika citatnice u istom radu, Danielov završni
- citirano, a nema jedinice u literaturi, Odak najmanje 9, Danielov završni Norris 2024, Difford, International IDEA, Rori 2023
- jedinica u literaturi, a nije citirana, Nina Radioslatina.hr, Raos 9 unosa bez citata
- prazna stranica u citatnici uz doslovan citat, Lelas 2 puta
- premalo klasičnih izvora, Odak 8 umjesto najmanje 15, Lelas 14 umjesto 15
- literatura numerirana i razdvojena protiv pravila, nekronološki redoslijed, ista godina bez slova a i b
- internetski izvor samo goli URL bez autora, naslova i datuma pristupa
- bibliografske fusnote uz tekstnote, Odak 4
- doslovan citat duži od tri retka u tekućem tekstu, Nina najmanje 5
- sažetak bez ključnih riječi ili ga nema, popis ilustracija bez stranica

Sve ovo rješavaju pravila fakulteta i raščlamba dokumenta. Nema modela.

### 2.2 Bibliografske greške, dohvat izvora

- krivo ime autora, Freire Alessandro, ne André
- kriv naslov, godina, volumen, stranice, Nina 18 od 88 jedinica pogrešno ili nepotpuno, Raos citati s krivim godinama
- stranice rukopisa umjesto časopisnih stranica, Nina najmanje 6 radova
- URL koji ne vodi na navedeni naslov, Brajković Dika i dr, datum 2026. uz godinu 2025.
- izmišljena ili nepostojeća referenca, Papanikos 2023. pod navedenim naslovom nije pronađen
- prenošenje citata bez cit. prema, Mudde kod Nine, Bourdieu preko Lalića kod Lelasa, Brohm preko Lalića kod Odaka

Ovo rješava usporedba s bazama, Crossref, OpenAlex, Hrčak, Dabar, COBISS, WorldCat, izdavač, časopis. Model tu ne smije izmišljati, smije samo predložiti upit.

### 2.3 Računske i metodološke greške, determinističke uz podatke

- zbrajanje dvaju glasova istog birača, Danielov završni, mađarske tablice
- postotak koji ne slijedi iz brojeva, 91 od 106 je 85,85 posto, ne 79,13
- indeksi krivo izračunati, Gallagher i Loosemore-Hanby u završnom radu
- H i p koji ne mogu zajedno, Danielov diplomski, H = 4,32 i p = 0,229 za dvije skupine
- miješanje nazivnika izlaznosti u istom grafikonu
- tablica koja ne zbraja u ukupno, dvostruko brojanje nevažećih glasova

Ovo rješava ponovno računanje iz tablica u radu i, kad postoje, sirovih podataka. Bez sirovih podataka sustav označava neprovjerljivo, ne pogađa.

### 2.4 Činjenične i interpretacijske greške, dohvat plus model

- izvor prikazan suprotno nalazu, Sheppard 2015 kod Daniela, Albarello, Hayes i Takens kod Nine
- zastarjela činjenica, turski prag 7 posto od 2022., ne 10, Flandrija ukidanje obveze od 2024.
- kriv datum, ime, broj mandata, Raos više primjera, Plenković još nije najdugovječniji predsjednik HDZ-a u rujnu 2026.
- zaključak prejak za dokaz, hipoteze potvrđene na prigodnom uzorku, ishod unaprijed determiniran
- tvrdnja bez izvora, pad povjerenja i apatija bez ankete

Ovdje treba dohvat izvornog teksta ili službenog podatka, pa usporedba tvrdnje i dokaza. To je jedini dio gdje model pomaže, i to uz citirani dokaz i suzdržavanje.

### 2.5 Neprovjerljivo, obavezna kategorija

Drugi prolaz: 468 nalaza, 358 potvrđeno, 17 povučeno, 93 neprovjerljivo. To je najvažnija pouka za proizvod. Sustav mora imati četiri ishoda, točno, netočno, djelomično, neprovjerljivo, i nikad ne smije neprovjerljivo prikazati kao grešku. Lažni alarm uništava povjerenje brže nego propuštena greška.

## 3. Arhitektura, četiri sloja

### Sloj 0, raščlamba dokumenta, deterministički

- ulaz DOCX, PDF, tekst iz Ductura editora, u Ducturi izravno iz strukture rada, bez OCR-a
- izdvajanje citatnica, literature, fusnota, tablica, grafikona, sažetka, sadržaja, ilustracija
- svaki nalaz veže se na točno mjesto u radu, odlomak i znak, da student klikne i vidi
- u Ducturi nalaz se veže i na verziju rada, pa mentor vidi isti zapis kao student

### Sloj 1, pravila fakulteta, deterministički

- paket pravila po fakultetu i vrsti rada, kao Lekta paketi, FPZG je prvi zlatni primjer
- pravila kao podaci, ne kod, oblik citatnice, i dr, ibid zabranjen, stranica obavezna kod citata, minimum izvora i knjiga, redoslijed literature, internetski izvor, ilustracije, sažetak
- svako pravilo ima izvor, poveznicu na službene upute i datum provjere, kao u FPZG provjeri 29.12.2026.
- nejasnoća u samim uputama, primjer FPZG svi autori naspram prvi i i dr, označava se kao za mentora, ne kao sigurna greška
- doktorski rad po uputama Sveučilišta, ne fakulteta, pravilo mora znati razinu rada i godinu uputa, Raos 2014. prije izmjena 2015.

### Sloj 2, bibliografska provjera, dohvat izvora

- normalizacija reference, autor, godina, naslov, časopis, volumen, stranice, DOI, URL
- upiti na Crossref, OpenAlex, Semantic Scholar, Hrčak, Dabar, COBISS, izdavačke stranice, službene baze DIP, International IDEA, Eurostat, DZS
- bodovanje podudaranja, točno podudaranje, blisko podudaranje s razlikom, nema podudaranja
- razlika se prikazuje polje po polje, u radu piše, u izvoru piše, poveznica na izvor
- URL provjera, vodi li na naslov, je li datum pristupa prije događaja, Lelas i Daniel primjeri, arhiva ako stranica nestane
- predmemorija rezultata po referenci, ista referenca ne dohvaća se dvaput, trošak i brzina
- bez punog teksta iza paywalla sustav kaže neprovjerljivo, ne zaključuje iz sažetka više nego što sažetak nosi

### Sloj 3, tvrdnje i dokazi, model iza prekidača

- izdvajanje provjerljivih tvrdnji, broj, datum, ime, usporedba, uzročna tvrdnja, nalaz istraživanja
- svaka tvrdnja veže se na citatnicu uz nju, bez citatnice nalaz je tvrdnja bez izvora, deterministički
- dohvat dokaza iz citiranog izvora, odlomak, stranica, tablica, službeni podatak
- usporedba tvrdnje i dokaza malim modelom za zaključivanje teksta, podupire, proturječi, ne govori o tome, uz obavezan citat dokaza
- računski dio uvijek deterministički, model ne računa postotke ni indekse
- ispod praga pouzdanosti ishod je neprovjerljivo ili za provjeru, nikad netočno
- drugi prolaz kao u provjeri 29.12.2026., neovisan prolaz koji pokušava opovrgnuti nalaz prije prikaza, povukao je 17 od 468 nalaza, to je mjera zašto treba

## 4. Privatnost i pravo

- Lekta besplatna analiza lokalno u pregledniku ostaje pravilo, sloj 0 i 1 rade lokalno, rad ne napušta računalo
- sloj 2 šalje samo referencu, autor, naslov, godina, ne cijeli rad, to je bitno manji podatak
- sloj 3 šalje odlomak tvrdnje i dokaz, samo uz jasnu najavu i pristanak, kao Lekta popravak na poslužitelju
- u Ducturi provjera je unutar institucije, ugovor, DPIA, podaci u EU, mentor vidi isti nalaz kao student, nema skrivenog bodovanja
- nalaz nije ocjena ni presuda o plagijatu, razlog je za ispravak i razgovor, isto načelo kao Replay
- tuđi radovi za učenje sustava samo uz pristanak i ugovor, inače GDPR problem, zlatni skup gradimo od radova s dopuštenjem i javnih radova
- dohvat izvora poštuje uvjete, Hrčak prema odgovoru Srca 29.12.2026., najmanje 2 sekunde između preuzimanja, NC radovi izvan komercijalne uporabe, navođenje izvora i poveznice

## 5. Trošak

- sloj 0 i 1, gotovo nula po radu, lokalno ili na postojećem poslužitelju
- sloj 2, baze su uglavnom besplatne uz ograničenja, trošak je predmemorija i održavanje konektora, po radu centi
- sloj 3, jedini pravi trošak, model po tvrdnji, zato se šalju samo tvrdnje s citatnicom i dohvaćenim dokazom, ne cijeli rad
- procjena za planiranje, rad od 30 stranica ima oko 100 citatnica i 30 referenci, deterministički dio besplatan, dohvat 30 upita, model najviše 50 tvrdnji, trošak reda nekoliko centi do nekoliko desetaka centi po radu ovisno o modelu, točno mjerenje u pilotu, ne obećavati cijenu prije mjerenja
- u cijeni fakultetu ovo je dio paketa, ne zasebna stavka po provjeri, student ne plaća po kliku

## 6. Faze

### Faza A, formalna provjera, pilot jezgra

- FPZG paket pravila kao zlatni primjer, pa ostali fakulteti iz Lekta paketa
- sloj 0 i 1, citatnice, literatura, slaganje, minimumi, oblik, redoslijed
- izlaz u Lekti lokalno i u Ductura editoru uz rad
- dokaz, na šest radova od 29.12.2026. sustav nalazi formalne greške koje je našla ručna provjera, bez lažnih alarma na ispravnim oblicima

### Faza B, bibliografska provjera

- Crossref, OpenAlex, Hrčak, Dabar konektori, predmemorija
- razlike polje po polje, nepostojeća referenca, kriv URL
- dokaz, Nina 18 pogrešnih jedinica, Daniel Freire i naslovi, Lelas krive godine

### Faza C, računska provjera

- tablice, zbrojevi, postoci, indeksi, H i p, nazivnici
- dokaz, mađarske tablice, Gallagher, test prema spolu

### Faza D, tvrdnje i dokazi, model iza prekidača

- izdvajanje tvrdnji, dohvat dokaza, usporedba, suzdržavanje, drugi prolaz
- prvo samo brojke, datumi i imena prema službenim bazama, zatim nalazi istraživanja
- dokaz, Sheppard suprotno nalazu, turski prag, Plenković datum, uz izmjeren lažni alarm

### Faza E, mentor i institucija

- isti nalaz studentu i mentoru, povijest ispravaka po verzijama, izvoz za obranu
- pravila fakulteta kao ugovorna stavka, fakultet odobrava paket pravila
- tek tada prodajna tvrdnja, provjera literature i činjenica, ne prije mjerenja

Redoslijed je važan. Faza A i B daju prodajnu vrijednost bez AI-ja i bez troška modela. Faza D je dodatak, ne temelj.

## 7. Mjerenje točnosti i lažni alarmi

- zlatni skup, šest radova od 29.12.2026. s ručnim nalazima i drugim prolazom, 468 nalaza, 358 potvrđeno, 17 povučeno, 93 neprovjerljivo, plus novi radovi s dopuštenjem
- svaki sloj mjeri se zasebno, formalni, bibliografski, računski, semantički
- glavna mjera je lažni alarm, nalaz netočno na ispravnom mjestu, cilj ispod 2 posto za deterministički dio, ispod 5 posto za semantički, inače nalaz ide u za provjeru
- druga mjera je propuštena greška, treća je udio neprovjerljivog, neprovjerljivo nije neuspjeh ako je pošteno označeno
- svaka promjena pravila ili modela prolazi zlatni skup prije izlaza, kao Lekta zlatni testovi
- nalaz bez dokaza ne prikazuje se kao netočno, dokaz je poveznica, odlomak ili račun
- student može označiti nalaz kao pogrešan, to ulazi u mjerenje, ne u automatsko učenje bez pregleda

## 8. Pravila fakulteta, kako se održavaju

- izvor je službena uputa fakulteta, poveznica i datum, ne blog ni tuđi sažetak
- paket pravila ima verziju i godinu, rad se provjerava po pravilima godine predaje
- nejasnoća u uputama ide u za mentora, sustav ne izmišlja pravilo
- fakultet u pilotu odobrava svoj paket, to je i prodajni razgovor i pravna zaštita
- Lekta paketi za sve fakultete temelj su, provjera literature koristi isti paket, ne drugi popis

## 9. Što ne radimo

- ne dajemo postotak točnosti rada ni ocjenu
- ne tvrdimo da je rad plagijat ili da ga je pisao AI
- ne ispravljamo tiho, student vidi nalaz, dokaz i prijedlog, sam odlučuje
- ne šaljemo cijeli rad modelu bez najave i pristanka
- ne obećavamo provjeru svih činjenica, obećavamo provjeru literature, računa i tvrdnji s izvorom, uz neprovjerljivo gdje dokaza nema

## 10. Prodajna rečenica, kad bude dokazano

Lekta i Ductura provjeravaju citiranje po pravilima vašeg fakulteta, svaku referencu prema izvoru, račune u tablicama i tvrdnje prema citiranom dokazu, a gdje dokaza nema, kažu neprovjerljivo umjesto da pogađaju.

Do faze B to je već više od oblikovanja. Do faze D to je ono što je ručna provjera 29.12.2026. radila, samo brže i svaki put isto.
