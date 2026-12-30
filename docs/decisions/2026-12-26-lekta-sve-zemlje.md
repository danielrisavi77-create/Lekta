# Lekta za fakultete svih zemalja

Odluka vlasnika, 26. 12. 2026.: Lekta se gradi tako da u njoj moze biti bilo koji fakultet na svijetu. Prva je proba cijela Bosna i Hercegovina, zatim Slovenija, Srbija, Crna Gora i Sjeverna Makedonija. Pravilnike nalazi program, ne AI agent; pokretanje mora biti prakticki besplatno i redovito.

## Kako radi

1. `discovery/svijet/ustanove.mjs <zemlja> <jezik>` uzima ustanove iz ROR-a (otvoreni svjetski registar, CC0, bez kljuca), a njihove sastavnice sa stranica samih ustanova.
2. `discovery/svijet/pretrazi.mjs <zemlja>` u svakoj sastavnici trazi dokumente s pravilima pisanja: izbornik, karta weba, trazilica stranice i knjiznica datoteka. Stranicu koju slaze JavaScript otvara preglednikom.
3. Brzi crawler (`scripts/svijet-crawler`) obidje iste sastavnice u jednom krugu, a `discovery/svijet/spoji.mjs <krug> <zemlja>` ponovno cita njegove kandidate i u nalaze prenosi samo one koji propisuju oblikovanje. Nova zemlja ide samo tim putem.
4. `discovery/svijet/pravila.mjs <zemlja>` cita nadjene dokumente (sken cita `tesseract` rjecnikom jezika ustanove) i izvlaci font, velicinu, prored i margine glavnog teksta, svaku vrijednost s doslovnim citatom i stranicom.
5. `discovery/svijet/usporedi.mjs <mapa>` usporedjuje novi krug s prethodnim. Posao `svijet.yml` svake srijede provjerava poznate dokumente, a prvi tjedan u mjesecu pretrazuje i cijele stranice. Nacrt PR-a otvara samo kad se pravilnik promijenio, pojavio ili nestao.
6. `discovery/svijet/izmjeri.mjs <zemlja>` usporedjuje nalaz s dokumentima koji su nadjeni neovisno, pa se vidi koliko pretrazivac propusta.

Nema poziva modela ni placene usluge. Nova zemlja trazi popis ustanova i, ako jezik jos nije podrzan, rijeci u `scripts/svijet-crawler/rjecnik.json` i `oblik.json`, koje citaju oba crawlera. Dohvat je isti kao u tjednom pregledu izvora: postuje `robots.txt`, razmak i granice.

## Usporedba crawlera, 26. 12. 2026.

Iste sastavnice, prije povezivanja. "S pravilima" je broj sastavnica za koje crawler ima dokument s pravilima.

| | Sporiji | Brzi | Oba | Zajedno |
| --- | --- | --- | --- | --- |
| BiH (191) | 48 | 41 | 21 | 68 |
| Slovenija (122) | 20 | 39 | 12 | 47 |

Na neovisnom mjerilu (`discovery/svijet-provjera`) isti dokument nadje sporiji 8 od 18 u BiH i 0 od 10 u Sloveniji, a brzi 7 i 2. Nijedan nije dovoljan sam, a zajedno pokrivaju znatno vise; zato rade nad istim popisom i istim rjecnikom.

## Ceska, Poljska, Brazil i Turska, 27. 12. 2026.

Prve zemlje obradene samo brzim putem: popis, brzi krug, spajanje, izvlacenje.

| | Ustanove | Sastavnice | S pravilima | Dokumenti | Barem jedna vrijednost | Barem tri | Nedostupno |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ceska | 79 | 233 | 40 | 82 | 34 | 20 | 20 |
| Poljska | 314 | 1002 | 102 | 183 | 96 | 62 | 260 |
| Brazil | 602 | 1170 | 136 | 289 | 118 | 87 | 403 |
| Turska | 235 | 1933 | 156 | 368 | 145 | 106 | 331 |

Uz sastavnice stoji i sama ustanova, jer pravila cesto izda sveuciliste ili zajednicki doktorski ured. "Nedostupno" je najcesce posluzitelj koji ne odgovara iz inozemstva; takva se sastavnica ne vodi kao da nema pravila. Neovisno mjerilo za ove cetiri zemlje jos ne postoji, pa se ne zna koliko pravilnika nedostaje.

Neki posluzitelji pod opterecenjem umjesto PDF-a posalju stranicu za provjeru posjetitelja. Takav se odgovor vodi kao zapreka i ne brise vec poznate vrijednosti.

Upute autorima casopisa i gotovi radovi studenata ne ulaze u nalaze. Osobna imena i e-posta uklanjaju se iz naziva i citata (`discovery/svijet/osobe.mjs`); popis imena nije potpun, pa se nova zemlja prije spajanja i pregleda.

## Postupak za novu zemlju, 27. 12. 2026.

Nauceno na BiH, Srbiji, Crnoj Gori, Sloveniji i Sjevernoj Makedoniji. Redom, a vise zemalja ide istodobno:

1. **Sluzbeni registar je mjerilo potpunosti** (`sluzbeni.mjs`): agencija za kvalitetu ili ministarstvo. ROR sam nije dovoljan: ne poznaje dio privatnih skola ni fakultete unutar sveucilista. Zemlja dobiva samo citac svog registra; usporedba je zajednicka. Bez registra popis slazu ROR i stranice sveucilista, i to pise u podacima.
2. **Izvan registra** (`izvan-registra.json`): privatna ustanova koje u registru nema ostaje na popisu s oznakom, ne brise se.
3. **Ciscenje popisa prije pretrage.** Studijski program, projekt, repozitorij i engleska inacica istog fakulteta nisu fakulteti; ista ustanova pod dva naziva spaja se.
4. **Prvi krug** (`pretrazi.mjs` i brzi crawler), zatim **`--siroko`** samo za sastavnice bez pravila: 90 stranica i 40 dokumenata umjesto 24 i 12.
5. **Nepotpun lanac certifikata** (`lanac.mjs <domena>`): posluzitelj koji ne salje meducertifikat izgleda ugaseno, a u pregledniku radi. Karika se dodaje samo ako vodi do pouzdanog korijena. Provjera certifikata nikad se ne iskljucuje.
6. **Cita se i ono sto nije obican PDF:** Word predlozak (vrijednosti iz stilova), stari .doc, stranica bez datoteke, ugradeni preglednik dokumenta, sken i cirilica.
7. **Sveucilisno pravilo vrijedi za fakultete bez vlastitoga**, a pravilo predmeta ili odsjeka samo za taj predmet ili odsjek.
8. **Potvrda** (`provjeri-potvrdu.mjs`): svaki se citat ponovno trazi u svjeze preuzetom dokumentu. Raspon, naslovnica, sazetak, biljeska i tablica nisu pravilo glavnog teksta.
9. **Neovisna provjera trazilicom** na uzorku sastavnica bez pravila pokazuje sto alat propusta; uzrok se popravlja u alatu, ne rucnim dopisivanjem.

10. **Imena za prikaz** (`sluzbeni/nazivi.json`): registar vodi odrezana imena, pravni status i skole bez mjesta. Zemlja koja pise i latinicom prikazuje se latinicom, a sluzbeno ime ostaje kao drugo ime za prepoznavanje naslovnice.

Zapreka se vodi kao zapreka: `robots.txt`, zastita od robota i server koji ne odgovara daju stanje `nedostupno`, nikad "nema pravila".

## Granice

- Nalaz je kandidat. Boduje se tek pravilo ciji citat stoji u registriranoj snimci sluzbenog dokumenta. Citanje i potvrdu radi agent po nalogu vlasnika od 27. 12. 2026. i to pise uz svako pravilo; sken se boduje kad se sloze agentovo citanje slike i OCR (`2026-12-27-potvrda-bez-covjeka.md`).
- Pretrazivac ne moze jamciti da je nasao sve. Zato svaku sastavnicu vodi pod jednim stanjem: `pravila`, `sken`, `dokument bez pravila oblikovanja`, `ništa` ili `nedostupno`. Nepoznato se ne prikazuje kao "fakultet nema pravila".
- Bolje bez vrijednosti nego s krivom: razlicite vrijednosti za glavni tekst ostaju `sporno` s oba citata, raspon ("20 do 30 mm") se ne pretvara u broj, a `nejasno` znaci da iz recenice nije vidljivo vrijedi li za glavni tekst.
- Dokument koji pretraga jedan tjedan ne nadje ne smatra se nestalim; nestao je tek kad posluzitelj vrati 404 ili 410.
- Zabrana (HTTP 403, `robots.txt`) i istekla potvrda se ne zaobilaze.
- Granica proizvoda ostaje: Lekta provjerava i popravlja formu, ne pise sadrzaj.

## Sto jos treba

- Opca provjera i nazivi odjeljaka po jeziku izvan hrvatskog i srpskog, valuta.
