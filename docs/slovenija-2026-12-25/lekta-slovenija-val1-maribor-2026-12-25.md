# Lekta Slovenija val 1: Maribor, popis i krovna pravila

Datum provjere: 2026-12-25. Status: popis potvrđen službenim Statutom i službenim popisom domena. Krovni dokument postoji, ali njegov službeni PDF nije dohvaćen u ovoj provjeri, razlog je niže. Pravila iz njega zato nisu verified i ne ulaze u profil dok se PDF ne pročita izravno.

## 1. Članice Univerze v Mariboru: 17 fakulteta

Službeni izvor popisa: Statut Univerze v Mariboru, uradno prečiščeno besedilo UPB 14, 7. člen, Senat 4. 7. 2023. i Upravni odbor 13. 7. 2023. U njemu piše da su u univerzi sljedeće fakultete kao članice, nabrojene od 1 do 17, plus druga dva zavoda, Univerzitetna knjižnica Maribor i Študentski domovi, koji nisu fakulteti.
Izvor: https://www.uradni-list.si/glasilo-uradni-list-rs/vsebina/2023-01-2807/statut-univerze-v-mariboru-uradno-precisceno-besedilo-upb-14

Domene su s popisa Study in Slovenia, stranice Universities and Institutions, dio University of Maribor, gdje je navedeno točno 17 fakulteta s linkovima. Nazivi u tablici su slovenski nazivi iz Statuta, domena je kako piše na tom popisu.
Izvor domena: http://studyinslovenia.si/study/universities-and-institutions/

| # | Članica, slovenski naziv iz Statuta | Kratica | Domena s popisa Study in Slovenia |
|---|---|---|---|
| 1 | Ekonomsko-poslovna fakulteta | UM EPF | www.epf.um.si |
| 2 | Fakulteta za elektrotehniko, računalništvo in informatiko | UM FERI | feri.um.si |
| 3 | Fakulteta za energetiko | UM FE | www.fe.um.si |
| 4 | Fakulteta za gradbeništvo, prometno inženirstvo in arhitekturo | UM FGPA | www.fgpa.um.si |
| 5 | Fakulteta za kemijo in kemijsko tehnologijo | UM FKKT | www.fkkt.um.si |
| 6 | Fakulteta za kmetijstvo in biosistemske vede | UM FKBV | fkbv.um.si |
| 7 | Fakulteta za logistiko | UM FL | fl.um.si |
| 8 | Fakulteta za naravoslovje in matematiko | UM FNM | www.fnm.um.si |
| 9 | Fakulteta za organizacijske vede | UM FOV | fov.um.si |
| 10 | Fakulteta za strojništvo | UM FS | www.fs.um.si |
| 11 | Fakulteta za turizem | UM FT | www.ft.um.si |
| 12 | Fakulteta za varnostne vede | UM FVV | www.fvv.um.si |
| 13 | Fakulteta za zdravstvene vede | UM FZV | www.fzv.um.si |
| 14 | Filozofska fakulteta | UM FF | www.ff.um.si |
| 15 | Medicinska fakulteta | UM MF | www.mf.um.si |
| 16 | Pedagoška fakulteta | UM PEF | pef.um.si |
| 17 | Pravna fakulteta | UM PF | www.pf.um.si |

Napomena za crawler: sve domene su poddomene um.si. Na popisu Study in Slovenia link na stranicu univerze vodi na moja.um.si, što nije javna početna stranica za pravila, pa se za krovne akte mora naći javna stranica univerze ili stranice fakulteta. EPF je po sekundarnom izvoru preselio staru stranicu na old.epf.um.si, provjeriti pri dohvaćanju.
Izvor za EPF napomenu: https://mojadiploma.com/blog/diplomska-epf-um/

## 2. Krovni dokument

Točan naslov kako ga navode izvori koji ga citiraju: Skupne usmeritve za pripravo zaključnih del.
Razina: Univerza v Mariboru, krovno za svih 17 fakulteta, fakultet dodaje svoja navodila i u sukobu vrijedi navodilo fakulteta, po sekundarnom izvoru.
Datum: november 2021, po istom izvoru.
Izvor naslova, datuma i razine: https://mojadiploma.com/blog/diplomska-po-fakultetah/
Isti izvor u popisu virova navodi: Univerza v Mariboru: Skupne usmeritve za pripravo zaključnih del, november 2021, s linkom na domenu www.um.si. Točna putanja tog linka nije dohvaćena.

Što fali i zašto: izravan dohvat službenog PDF-a s domene um.si u ovom alatu je blokiran pravilom alata, poruka je bila da je domena um.si blokirana. Zato nemamo službeni URL s putanjom, nemamo hash, nemamo broj stranica i nismo pročitali dokument od početka do kraja. Ne tvrdimo da dokument nije javan, tvrdimo samo da ga u ovoj provjeri nismo mogli dohvatiti. Sljedeći korak je dohvatiti ga drugim dopuštenim putem, na primjer Daniel otvori link s fakultetske stranice ili se PDF nađe na domeni fakulteta, pa se pravila potvrde citat po citat.

Uz krovne usmeritve postoji i postupovni akt: Pravilnik o postopku priprave in zagovora zaključnega dela. Sekundarni izvori navode UPB1 na jednom mjestu i UPB 2 na drugom, pa verzija nije potvrđena.
Izvori: https://mojadiploma.com/blog/diplomska-um/ i https://mojadiploma.com/blog/diplomska-epf-um/

## 3. Tehnička pravila, s izvorom za svako

Oznaka pouzdanosti: citat znači da sekundarni izvor navodi doslovan citat iz krovnog dokumenta. Parafraza znači da sekundarni izvor pravilo prepričava bez citata. Predložak znači da pravilo stoji u javnom LaTeX predlošku za zaključno delo UM PEF, koji se poziva na Skupne usmeritve. Ništa od ovoga nije verified dok se službeni PDF ne pročita.

### Pisava, veličina, prored, poravnanje

- Pisava: Calibri ili pisava koja odgovara području rada, ne smije se mijenjati u radu. Citat: Besedilo naj bo napisano s proporcionalno velikostjo pisave Calibri oz. s pisavo, ki ustreza področju zaključnega dela ne glede na CGP UM. V delu se ne sme spreminjati. Izvor: https://mojadiploma.com/blog/diplomska-um/
- Veličina osnovnog teksta 12 točaka, prored 1,5, obostrano poravnanje. Parafraza istog izvora: https://mojadiploma.com/blog/diplomska-um/
- Tablica pisava u predlošku: sprotne opombe 11 Calibri normalno, povzetek 12 Calibri ležeče, osnovno besedilo i sadržaj tabel, naslovi slik, naslovi tabel, oznake na slikah i kazalo 12 Calibri normalno, naslovi podpoglavij 14 Calibri normalno, naslovi poglavij 18 Calibri krepko, naslov zaključnega dela 26 Calibri krepko. Izvor, predložak: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf

### Margine

- Lijeva 35 mm, desna 25 mm, gornja 30 mm, donja 30 mm. Parafraza, jedan sekundarni izvor, bez doslovnog citata, zato niža pouzdanost: https://mojadiploma.com/blog/diplomska-um/
- Isti portal na drugoj stranici za UM FERI navodi robove 30, 35 in 25 mm, što se slaže s gornjim redoslijedom gornji, lijevi, desni, ali to je fakultetski dokument, ne krovni. Izvor: https://mojadiploma.com/blog/diplomska-po-fakultetah/

### Naslovnica i redoslijed uvodnih dijelova

- Tri naslovne strane po sekundarnom izvoru: vanjska naslovnica bez mentora, unutarnja s mentorom i naslovom na engleskom, treća s metapodacima. Isti izvor na drugoj stranici upozorava da se broj naslovnih strana među fakultetima UM razlikuje i da se uzorak skida sa stranice fakulteta. Zato ovo nije jedno pravilo za sve bez fakultetske provjere. Izvori: https://mojadiploma.com/blog/naslovnica-diplomske-naloge-predloga-word/ i https://mojadiploma.com/blog/diplomska-po-fakultetah/
- Redoslijed u predlošku: naslovnica na platnicama s imenom, naslovom, vrstom dela i mjestom i godinom, ponovljena naslovnica, zatim strana s podacima, student, študijski program, smer ako postoji, mentor, somentor, lektor i navedba licence CC, zatim zahvala, povzetek, abstract, izjava o avtorstvu, izjava o istovetnosti tiskane in elektronske oblike ako se rad predaje i tiskan, sklep o začasni nedostopnosti samo ako rad nije odmah dostupan, kazalo vsebine, kazalo slik, kazalo grafov, kazalo tabel, uporabljeni simboli in kratice, pa uvod. Izvor, predložak: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf
- Izjava o avtorstvu je sedma sestavina, iza naslovnica, zahvale i povzetaka, prije kazala, po sekundarnom izvoru koji navodi točku 1.1 krovnog dokumenta. Izvor: https://mojadiploma.com/blog/izjava-o-avtorstvu-diplomska-obrazec/
- Tekst izjave o avtorstvu i izjave o istovetnosti preuzima se iz Pravilnika o postopku priprave in zagovora zaključnega dela na študijskih programih prve in druge stopnje Univerze v Mariboru, piše u predlošku. Izvor: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf

### Povzetek, abstract, ključne besede, UDK

- Povzetek se piše ležečom pisavom. Citat: Povzetek zaključnega dela pišemo z ležečo pisavo. Izvor: https://mojadiploma.com/blog/diplomska-um/
- Duljina povzetka najviše 200 besed, isto abstract najviše 200 words, stranice se numeriraju rimskim brojkama. Predložak: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf
- Ključne besede najviše 5, keywords maximum 5, uz UDK odnosno UDC na istoj strani. Predložak, isti izvor kao gore.
- Sukob izvora, zapisati i ne rješavati napamet: sekundarni portal na UM stranici navodi 5 do 7 ključnih beseda, predložak navodi najviše 5, a po fakultetima FERI ima 3 do 5, FZV i PEF do pet. Za profil vrijedi fakultetsko pravilo dok se krovno ne potvrdi. Izvori: https://mojadiploma.com/blog/diplomska-um/ i https://mojadiploma.com/blog/diplomska-po-fakultetah/

### Numeracija stranica, kazala, tabele i slike

- Uvodne stranice rimskim brojkama, od uvoda arapskim od 1, po predlošku i sekundarnom izvoru. Izvori: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf i https://mojadiploma.com/blog/diplomska-um/
- Naslovi tabel nad tabelama, numeracija s dvije brojke odvojene točkom, prva brojka je redni broj poglavlja, primjer tabela 1.4, tekst u tabelama najmanje 11 točaka. Sekundarni izvor navodi točke 1.4.3 in 1.8 krovnog dokumenta i citate Naslovi tabel naj bodo nad tabelami i Prva številka je enaka zaporedni številki poglavja. Izvor: https://mojadiploma.com/blog/tabele-v-diplomski-nalogi/
- Naslov slike pod slikom, numeracija po poglavljima, svaka slika i tabela mora biti spomenuta u tekstu. Parafraza sekundarnog izvora, bez citata iz krovnog dokumenta: https://mojadiploma.com/blog/diplomska-um/

### Citiranje

- Fakultet bira jedan od stilova navajanja virov: APA, Chicago, IEEE, Harvard, MLA, Vancouver ili drugi stil prema području. Citat: Fakultete naj se odločijo za enega od naslednjih slogov navajanja virov. Izvori: https://mojadiploma.com/blog/diplomska-um/ i https://mojadiploma.com/blog/citiranje-virov-diplomska/
- Popis na kraju zove se Viri in literatura, u predlošku i sekundarnom izvoru. Izvori: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf i https://mojadiploma.com/orodja/citatni-generator/
- Konkretan stil po fakultetu nije krovno pravilo. Primjeri iz sekundarnih izvora, za provjeru po fakultetu, ne za profil: EPF APA, FERI številčni u uglatim zagradama, FF Chicago, MLA ili APA 7, PEF APA, FZV Harvard-Anglia 2008, FVV APA 7, FS IEEE, FE IEEE, FL APA, FOV APA 6, FT APA, FGPA po izboru s mentorom, FKKT brojevi u nadpisu ili uglatoj zagradi, PF opombe pod črto bez imenovanog stila. Izvor: https://mojadiploma.com/blog/pravila-oblikovanja-diplome-po-fakultetah/

### Obseg

- Krovno pravilo je da obseg određuje fakultet. Citat: Strukturo vsebine zaključnega dela, obseg in druge posebnosti opredeli vsaka fakulteta posebej. Izvori: https://mojadiploma.com/blog/diplomska-um/ i https://mojadiploma.com/blog/koliko-strani-magistrska-naloga/
- Primjeri fakultetskih obsega iz sekundarnih izvora, samo za planiranje vala: EPF diploma 35 do 45 strani, magistrsko 60 do 70 strani osnovnog besedila, FERI približno 40 VS, 25 UN, 60 magistrsko, FF približno 30 prva stopnja i 60 do 80 magistrsko, FVV 30 do 40 odnosno 50 do 60 strani, FZV sadržaj do 10.000 besed prva stopnja i do 15.000 druga stopnja, FS prva stopnja do 30 strani, s prilogama 50. Izvor: https://mojadiploma.com/blog/diplomska-po-fakultetah/

### Oddaja, DKUM, provjera podobnosti

- Elektronska oddaja u DKUM, Digitalna knjižnica Univerze v Mariboru, rad u PDF formatu, prijava preko Arnes AAI s digitalnim identitetom UM, konačna verzija najkasnije 14 dana nakon zagovora, poslije toga oddaja više nije moguća i student se javlja referatu. Izvor, stranica s uputama za oddajo: https://os2.lhrs.si/info/index.php/eng/upload-document
- Provjera podobnosti vsebine radi se programskom opremom koja je dio procesa oddaje u DKUM, prva oddaja prije zagovora služi toj provjeri, izvještaj detektorja podobnih vsebin dostupan je na stranici DKUM. Izvor je kopija navodila na tuđoj domeni, datum i verzija nisu potvrđeni: https://faithproject.info/files/policies/149.pdf
- Licenca: u predlošku se navodi licenca CC i upućuje na poglavje Opredelitev avtorskih pravic u Skupnih usmeritvah, strana 2 po predlošku. Sekundarni izvor za EPF navodi zadanu licencu CC BY-NC-ND i mogućnost blaže licence po navodilih DKUM. Izvori: https://cn.overleaf.com/latex/templates/pedagoska-fakulteta-univerza-v-mariboru-predloga-zakljucnega-dela/kprgtfvphckm.pdf i https://mojadiploma.com/blog/diplomska-epf-um/

## 4. Što je potvrđeno, što nije, sljedeći korak

Potvrđeno službeno: 17 fakulteta, nazivi i kratice iz Statuta UPB 14, domene s popisa Study in Slovenia, plus 2 druga zavoda koji nisu fakulteti.

Nije potvrđeno iz službenog PDF-a: točan službeni URL i putanja Skupnih usmeritev, datum november 2021 izravno iz dokumenta, margine, prored, poravnanje, numeracija, broj naslovnih strana za svaki fakultet, duljina povzetka i broj ključnih beseda kao krovno pravilo, verzija Pravilnika o postopku, UPB1 ili UPB 2.

Sljedeći korak po algoritmu: dohvatiti službeni PDF Skupnih usmeritev dopuštenim putem i spremiti ga s adresom, datumom i hashom, zatim svako pravilo iz točke 3 potvrditi doslovnim citatom i stranicom. Tek tada Maribor postaje 1 krovni profil plus fakultetske iznimke, prvo citatni stil i obseg po fakultetu, jer krovni dokument to izričito prepušta fakultetima. Bez tog PDF-a profil ostaje djelomičan, ne verified.
