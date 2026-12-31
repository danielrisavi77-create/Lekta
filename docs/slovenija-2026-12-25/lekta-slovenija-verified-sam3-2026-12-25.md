# Lekta Slovenija verified, samostojni zavodi dio 3

Datum: 2026-12-25. Ustanove: sam-arthouse, sam-vsom, sam-ptuj, sam-vsgi, sam-vspi, sam-vsr, sam-bb, sam-fizioterapija, sam-vist, emuni, ung.
Config: lekta-crawler/verified-sam3.json (seedovi iz web pretrage site:domena pravilnik/navodila zaključno delo predloga).
Crawler: `python3 crawler.py --config verified-sam3.json --out out-verified-sam3 --jobs 4`, izlaz lekta-crawler/out-verified-sam3/ (profili.json, manifest.json, izvjestaj.md, dokumenti/). 10/11 ustanova s dokumentima, emuni bez dokumenata.
Ručna provjera: tekst skinutih službenih dokumenata (pdftotext), dodatne pretrage, Wayback CDX za vsr/vist/emuni, dLib/COBISS tragovi. Što izvor ne kaže = nepoznato, ništa izmišljeno. Daniel ništa nije skidao.

## Tablica statusa

| id | prije | crawler | konačno | kritična polja (pismo/veličina, prored, margine, citiranje) | razlog ako nije verified |
|---|---|---|---|---|---|
| ung | partial | verified-oblik, 52 pravila | **verified-oblik** (po članici, ne jedinstveno) | FZO magistrsko: Arial CE 11, prored enojen (1), margine 30 mm sve, navajanje virov propisano; AU 2024: veličina 12, prored 1,5, Chicago, margine nepoznato; FH 2016: Times 12, prored 1,5, robovi vsaj 2,5 cm | - |
| sam-vspi | partial | partial, 15 pravila | **verified-oblik** (ručno, regex promašio Tahomu i prored 1) | Tahoma 12, prored 1, lijeva margina 3 cm ostale 2,5 cm, brojčano citiranje [1] po redoslijedu citiranja | - |
| sam-vsgi | partial | partial, 7 pravila | partial | Arial ili Times New Roman 11, prored 1,5; margine i citiranje nepoznato | Pravilnik 2026 čl.10 upućuje na zasebna "Navodila za izdelavo in oblikovanje zaključnih del na VŠGI Kranj", javno nisu pronađena (pretraga + samoevalvacija ih samo spominje) |
| sam-fizioterapija | nepoznato | partial, 0 pravila | partial | sva nepoznato | Pravilnik o zaključnom delu 2022 postoji, ali oblik i stil su u prilogu 1 "Navodila za pripravo zaključnega dela" i predložak u prilogu 3; prilozi nisu u javnom PDF-u ni pronađeni pretragom, pravilnik se objavljuje u VIS-u |
| sam-vist | nepoznato | partial, 2 pravila (lažna, iz samoevalvacije) | partial | sva nepoznato | Samoevalvacija 2024/25 potvrđuje da postoji Pravilnik o diplomskem delu i da je sustav citiranja mijenjan, ali dokument nije javno pronađen (site:vist.si, Wayback CDX bez pravilnika); radovi u ReVIS-u nisu pravila |
| sam-arthouse | partial | partial, 9 pravila (lažna) | nepoznato | sva nepoznato | Crawlerova "predloga" pravila su iz predstavitvenih zbornika (DOCX XML), ne iz predloška zaključnog rada, pa ne vrijede. Pravilnik o izpitih 2022 nema oblikovanje ni citiranje |
| sam-vsom | nepoznato | partial, 0 pravila | nepoznato | sva nepoznato | Novi zavod, akreditacija 2024, prvi program Oblikovanje materialov; Pravilnik o preverjanju 2024 nema oblikovanje. Vjerojatno još nema diplomiranih ni javnih navodila |
| sam-ptuj | partial | partial, 0 pravila | nepoznato | sva nepoznato | Višja strokovna šola ŠC Ptuj. Seed navodila06.doc (Wayback 2007) je krivi dokument (imenovanje predavateljev). Službena "Navodila za izdelavo diplomske naloge" 2008 nađena samo kao kopija na oblikovanje-diplom.eu, ne na službenoj domeni, pa nije verified izvor |
| sam-vsr | nepoznato | partial, 0 pravila (učni načrti) | nepoznato | sva nepoznato | Nikakav javni pravilnik/navodila o zaključnom delu na vsr.si (pretrage, Wayback CDX prazan); COBISS ima samo radove u čitaonici |
| sam-bb | partial | partial, 2 pravila (lažna, iz studentskih radova) | nepoznato | sva nepoznato | Akcijski načrt 2023/24 kaže da navodila za pisanje diplomskih postoje ali nisu jedinstvena i da se dopunjuju do 30.5.2024; javno nisu pronađena. Konferencijska navodila i studentski radovi nisu pravila za diplomsko delo |
| emuni | nepoznato | nepoznato, 0 dokumenata | nepoznato | sva nepoznato | Nijedan javni pravilnik/navodila na emuni.si (pretrage bez rezultata, CDX nedostupan/offline u vrijeme provjere); NAKVIS izvješća spominju institucionalne pravilnike, ne objavljuju ih |

## Verified dokazi (citat + stranica + hash)

### ung, Univerza v Novi Gorici
- FZO navodila za pisanje magistrske: https://ung.si/documents/361/navodila_za_pisanje_magistrske.pdf hash 844ac7f4de97772e
  - margine, str. 9: "Zgornji rob (nad besedilom) je 30 mm, spodnji 30 mm, levi oz. notranji in desni oz. zunanji rob pa sta 30 mm."
  - prored, str. 9: "Razmak med vrsticami naj bo enojen."
  - pismo/veličina, str. 9: "Pisava samega besedila je vedno v običajnem slogu (normal), vrsta pa Arial CE. Pisava je črne barve in velikosti 11 pik."
  - citiranje, str. 15-17: propisano navajanje virov po vrstama (članci, knjige, standardi), crawler pravila citiranje str. 15 i 17.
- AU pojasnila/navodila velja od 1.3.2024 (stranica https://ung.si/sl/fakultete/akademija-umetnosti/studij/diplomska-magistrska-dela/): https://ung.si/documents/2730/Diplomski_postopek_pojasnila_navodila_SLO_februar_2024.pdf hash 11117aac32ad4c1c
  - prored/veličina, str. 4: "razmik med vrsticami 1,5, velikost besedila 12"
  - citiranje, str. 5: "uporablja Čikaški slogovni vodnik (Chicago Manual of Style...)"
  - margine i vrsta pisma: nepoznato iz ovog dokumenta.
- FH pravila 20.4.2016: https://www.ung.si/documents/416/Pravila_prijava_zagovor_dipl_mag_FH_apr.2016_final_7dQtm9C.pdf hash 9ca934b79b2bbcc2, str. 5: "formata A4 z robovi vsaj 2,5 cm", "Razmik med vrsticami naj bo 1,5", "Velikost črk je 12 pt, pisava Times".
- Napomena: UNG nema jedan oblik za cijelo sveučilište u ovim dokumentima; verified vrijedi po članici/programu, ne kao jedinstven UNG profil.

### sam-vspi, Visoka šola za proizvodno inženirstvo Celje
- Navodila za pripravo diplomskega dela: https://vspi.si/wp-content/uploads/2026/12/NAVODILA-ZA-PRIPRAVO-DIPLOMSKEGA-DELA.pdf hash 840c8437590b22fc (ista pravila i u starijoj kopiji hash 8870d4b2390d43be)
  - margine + pismo/veličina + prored, str. 5: "Levi rob mora biti širok 3 cm, ostali robovi pa 2,5 cm. Velikost črk naj bo 12 (naslov velikost 14). Uporabljena naj bo pisava Tahoma." i "Razmik med vrsticami je 1."
  - citiranje, str. 6: "V besedilu navajamo številko vira v oglatem oklepaju; npr. [1]. Več virov ločimo z vejicami [1,3,7] ali zaporedna citirana dela zapišemo [2-5]." i "V seznamu literature so po zaporedju citiranja navedena vsi v besedilu citirani viri".

## Partial dokazi

- sam-vsgi: http://vsgi.si/wp-content/uploads/2026/02/Pravilnik-o-izdelavi-diplomske-naloge-in-poteku-diplomskega-izpita-2026.pdf hash 7e704323d5ee65dd, čl. 10, str. 5: "pisava – Arial ali Times New Roman, velikost črk – enajst (11), razmik med vrsticami – 1,5" i "pri oblikovanju se uporablja Navodila za izdelavo in oblikovanje zaključnih del na VŠGI Kranj". Margine i citiranje u tim navodilima, javno nepoznato.
- sam-fizioterapija: https://www.fizioterapevtika.si/wp-content/uploads/2026/10/Pravilnik-o-postopku-priprave-in-zagovora-zakljucnega-dela-na-VZF-22.-7.-2022.pdf hash a6d64f30578b4787, str. 7-8 popis priloga: priloga 1 Navodila, priloga 3 Predloga. Oblik u prilozima, javno nepoznato.
- sam-vist: https://vist.si/images/datoteke/Samoevalvacija_24-25_kozmetika_260327_potrjeno.pdf hash c8552cd019678772, str. 4 i 11: "dopolnitve Pravilnika o diplomskem delu, spremembo sistema citiranja". Sadržaj pravilnika javno nepoznato.

## Upozorenja za spajanje u profili-slovenija-sve.json

- sam-arthouse i sam-bb: crawlerova pravila u ovom i prijašnjem prolazu su lažna (zbornici, studentski radovi), ne prenositi kao pravila oblikovanja.
- sam-vspi: crawler status partial je podcjenjivanje zbog regexa (Tahoma, "Razmik med vrsticami je 1", brojčano citiranje); ručno verified-oblik s dokazima gore.
- ung: ne spajati u jedan profil bez oznake članice, FZO/AU/FH se razlikuju.
- Nije dirano: UL/UM/UP/UNM ni zajedničke datoteke (profili-slovenija-sve.json nije mijenjan).
