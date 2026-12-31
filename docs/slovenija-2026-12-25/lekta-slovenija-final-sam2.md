# Lekta Slovenija, finalni pokušaj verified, samostojni zavodi 2

Datum provjere: 25. 12. 2026.
Ustanove: sam-noa, sam-arthouse, sam-vsom, sam-ptuj, sam-vsr, sam-fizioterapija, sam-vist.
Metoda: javni web, službene domene ustanova, ručna provjera teksta skinutih službenih dokumenata iz lekta-crawler/out-verified-sam5 i out-verified-sam3, OCR nalazi iz lekta-crawler/out-verified-sam5/ocr-pravila.json, dodatne pretrage točnim nazivima dokumenata. Verified-oblik znači da su pismo i veličina, prored, margine i citiranje potkrijepljeni doslovnim citatom, stranicom i hashom iz službenog dokumenta ustanove. Što izvor ne kaže ostaje nepoznato. Neslužbene kopije, studentski radovi, zbornici i dokumenti druge ustanove nisu korišteni kao dokaz.

## Sažetak

| ID | Ustanova | Konačni status | Kritična polja iz službenog izvora | Razlog za ne-verified |
|---|---|---|---|---|
| sam-noa | NOA visoka šola | partial | nijedno | Javni su statut i stranice za studente. Pravilnik, navodila ili predloga za zaključno delo javno nisu pronađeni. Platforme su e-učilnica i studentski informacijski sustav. |
| sam-arthouse | Šola za risanje in slikanje Arthouse | nepoznato | nijedno | Javni Pravilnik o izpitih uređuje ispite, ne oblikovanje ni citiranje. Crawlerova pravila iz DOCX zbornika su lažna i odbačena. |
| sam-vsom | Visoka strokovna šola za oblikovanje materialov Sežana | partial | nijedno | Pravilnik o diplomiranju upućuje na Navodila za izdelavo teoretičnega dela diplomskega dela, ali ta Navodila nisu na javnom popisu akata VSOM-a. Javna Navodila istog naziva pripadaju drugoj ustanovi, Višjoj strokovnoj šoli ŠC Srečka Kosovela Sežana, i ne smiju se prenijeti na VSOM. |
| sam-ptuj | Visoka šola na Ptuju | partial | nijedno | Pravilnik o postopku priprave in zagovora zaključnega dela upućuje na Navodila za pisanje zaključnih del. Ta Navodila javno nisu pronađena. Crawlerova pravila iz točkovalnika za izvolitve su lažna i odbačena. |
| sam-vsr | Visoka šola za računovodstvo in finance | nepoznato | nijedno | Javni su predmeti i učni načrti. Pravilnik ili navodila za diplomsko ili magistrsko delo javno nisu pronađeni. |
| sam-fizioterapija | Visokošolski zavod Fizioterapevtika | partial | nijedno | Pravilnik iz 2022. kaže da su oblik i stil u Navodilima za pripravo zaključnega dela, prilog 1, a predloga je prilog 3. Prilozi nisu u javnom PDF-u i javno nisu pronađeni. |
| sam-vist | VIST Fakulteta za aplikativne vede | partial | nijedno | Samoevalvacija potvrđuje da Pravilnik o diplomskem delu postoji i da je sustav citiranja mijenjan, ali sam pravilnik i imenovani sustav citiranja javno nisu pronađeni. |

Ukupno: 0 verified-oblik, 5 partial, 2 nepoznato.

## Dokazi po ustanovi

### sam-noa, partial

- Stranica za studente navodi platforme, bez pravila oblikovanja. Citat: "E-classroom (LMS)" i "Student Information System". URL: https://www.mynoa.com/en/student
- Službeni PDF s domene mynoa.com, hash d7b26ff9fa05c43816871131c41c4377ed4038c07419fc344d46cee172958c2f, URL: https://www.mynoa.com/_files/ugd/c0d275_ad897d4892a440dcbe1f692ba8d6cb49.pdf. Ručna provjera teksta: nema pisma, veličine, proreda, margina ni citiranja za zaključno delo.
- Dodatna pretraga točnim nazivom ustanove i pojmovima zaključno delo, navodila, oblikovanje, citiranje, predloga nije dala službeni dokument NOA-e.

Nepoznato: pismo i veličina, prored, margine, citiranje. Sljedeći korak je pristup e-učilnici ili studentskom sustavu, ne nova javna pretraga.

### sam-arthouse, nepoznato

- Pravilnik o izpitih in drugih preverjanjih znanja, 1. 6. 2022. URL: https://www.arthouse-si.art/wp-content/uploads/2025/11/Pravilnik-o-izpitih-in-drugih-preverjanjih-znanja-1.pdf, hash e37b6ffdd40f8c9a87f2ed09100fb6d04c1a1896ec3706a52f64d564bb2b183b.
- Citat, 5. člen: "Diplomski izpit je ob zaključku dodiplomskega študija (osmega semestra študija). Magistrski izpit je ob zaključku magistrskega študija (dvanajst mesecev po vpisu v magistrski letnik)."
- Ručna provjera cijelog dokumenta: nema oblikovanja zaključnog rada ni sustava citiranja.
- Odbačeno: crawlerova pismo, margina i prored pravila dolaze iz predstavitvenih zbornika u DOCX obliku, na primjer https://www.arthouse-si.art/wp-content/uploads/2026/04/Predstavitveni-zbornik-magistrskega-studija-26.docx, hash e1f897e602f326b2. Zbornik nije predloga diplomske ili magistrske naloge.
- Magistrsko delo i magistrska naloga postoje kao obveze, ali javni sustav citiranja nije naveden u pronađenim službenim dokumentima.

Nepoznato: pismo i veličina, prored, margine, citiranje.

### sam-vsom, partial

- Pravilnik o diplomiranju, Visoka strokovna šola za oblikovanje materialov Sežana. URL: https://vsom.si/wp-content/uploads/2026/02/Pravilnik-o-diplomiranju-VSOM_LINK.pdf, hash 90335a688fba4f3fcc41ceffc7899224df02bc810335387f412072b13369a1f6.
- Citat, 19. člen, str. 4: "Študent je dolžan pripraviti diplomsko delo oz. pisni del diplomskega dela v skladu s tem pravilnikom in Navodili za izdelavo teoretičnega dela diplomskega dela."
- Citat, 21. člen, str. 5: "Vsebino in obliko besedila na platnicah določajo Navodila."
- Javni popis akata VSOM-a je na https://vsom.si/studenti/akt-pravilnik-in-cenik-vsom/ i na njemu je Pravilnik o diplomiranju, ali Navodila nisu navedena među poveznicama popisa.
- Upozorenje o zamjeni ustanove: pretraga točnog naziva Navodila daje javni PDF na vss-sezana.si, https://www.vss-sezana.si/wp-content/uploads/2026/04/Navodila-za-pisni-del-diplome-2026.pdf, ali taj dokument sam kaže da je usklađen s Pravilnikom o diplomiranju Višje strokovne šole Šolskega centra Srečka Kosovela Sežana. To je druga ustanova, višja strokovna šola, ne VSOM. Njezine vrijednosti nisu prenesene u VSOM profil.

Nepoznato: pismo i veličina, prored, margine, citiranje. Za zatvaranje treba VSOM-ova verzija Navodila, iz VIS-a na vis.vsom.si ili od referata.

### sam-ptuj, partial

- Pravilnik o postopku priprave in zagovora zaključnega dela VŠP, 3. 9. 2013., skeniran, 12 stranica. URL: https://vsptuj.si/wp-content/uploads/2023/03/21-Pravilnik-o-postopku-priprave-in-zagovora-zakljucnega-dela-VSP-3.9.2013-podpisano.pdf, hash 0af1efe55f95d8ac9c549e558b8f563e29e7dece9d1c8d7465a6292b814b6b28.
- OCR citat, str. 6: "Podrobnejši oblikovno tehnični vidiki izdelave zaključnega dela so določeni z Navodili za pisanje zaključnih del."
- Pretraga točnog naziva Navodila za pisanje zaključnih del s Ptuj i Visoka šola nije dala službeni dokument na vsptuj.si.
- Odbačeno: crawlerova pravila pismo Arial, margine i prored dolaze iz https://vsptuj.si/wp-content/uploads/2023/06/Priloga_4_tockovalnik_PREDLOGA.docx, hash 5d18613d1365e11f. To je točkovalnik za izvolitve u nazive, desna margina 119,4 mm, nije predloga zaključnog rada.

Nepoznato: pismo i veličina, prored, margine, citiranje.

### sam-vsr, nepoznato

- Javna stranica predmeta: https://www.vsr.si/predmeti/. Sadrži predmete i učne načrte, bez pravila za zaključno delo.
- Skinuti službeni dokumenti u out-verified-sam5 su učni načrti, na primjer https://vsr.si/ucninacrt/UN-MAG-2-izb-Nacrtovanje-poslovanja-in-oblikovanje-poslovnih-odlocitev.pdf. Ručna provjera: nema kritičnih polja.
- Dodatna pretraga naziva ustanove s diplomsko delo, navodila i pravilnik dala je razpis, smjerove i predmete, ne pravilnik o diplomskom ili magistrskom delu.

Nepoznato: pismo i veličina, prored, margine, citiranje.

### sam-fizioterapija, partial

- Pravilnik o postopku priprave in zagovora zaključnega dela na Visokošolskem zavodu Fizioterapevtika, izmjene do 22. 7. 2022. URL: https://www.fizioterapevtika.si/wp-content/uploads/2026/10/Pravilnik-o-postopku-priprave-in-zagovora-zakljucnega-dela-na-VZF-22.-7.-2022.pdf, hash a6d64f30578b47873a0b7ae0b60abe16b40d8f376a7ee0fcdfd66ba68a271b71.
- Citat, 13. člen, str. 3: "Oblika in stil pisanja zaključnega dela sta določena v »Navodilih za pripravo zaključnega dela«."
- Popis priloga na kraju pravilnika: "Navodila za pripravo zaključnega dela - priloga 1", "Navodila za pripravo dispozicije – priloga 2", "Predloga za pisanje zaključnega dela – priloga 3". Prilozi nisu dio javnog PDF-a.
- Pretraga točnog naziva Navodila za pripravo zaključnega dela s Fizioterapevtika i priloga vraća samo isti pravilnik, ne prilog 1 ni prilog 3.

Nepoznato: pismo i veličina, prored, margine, citiranje. Za zatvaranje trebaju prilog 1 i prilog 3, vjerojatno iz VIS-a.

### sam-vist, partial

- Poročilo o samoevalvaciji študijskih programov Kozmetika 1. in 2. st. VIST, 2024/2025. URL: https://vist.si/images/datoteke/Samoevalvacija_24-25_kozmetika_260327_potrjeno.pdf, hash c8552cd0196787722a193837f0f298df3470a1c6a75ee4fe1dd8bfdca8644a57.
- Citat: "ter dopolnitve Pravilnika o diplomskem delu, spremembo sistema citiranja in študijskega reda glede pogojev za opravljanje izpitov."
- Dokument potvrđuje postojanje pravilnika i promjenu sustava citiranja, ali ne imenuje sustav i ne daje pismo, prored ni margine.
- Pretraga VIST s točnim nazivom Pravilnik o diplomskem delu i citiranje vraća samo tu samoevalvaciju kao službeni trag.
- Odbačeno: crawlerova velicina_pisma_pt pravila iz Pravilnika o izvajanju raziskovalne dejavnosti su točke za mladega raziskovalca, na primjer "ocena razgovora s kandidatom (največ 5 točk)", str. 9, nisu veličina pisma.

Nepoznato: pismo i veličina, prored, margine, imenovani sustav citiranja.

## Zaključak za spajanje

- Nijedna od sedam ustanova ne smije ući kao verified-oblik na temelju javnog weba.
- Lažna crawler pravila ne prenositi: sam-arthouse DOCX zbornici, sam-ptuj točkovalnik, sam-vist točke kao veličina pisma.
- Posebno ne prenositi Navodila Višje strokovne šole ŠC Srečka Kosovela Sežana u sam-vsom profil, iako naziv dokumenta odgovara uputi u VSOM pravilniku.
- Sljedeći korak nije nova javna pretraga, nego pristup internim dokumentima: NOA e-učilnica, VSOM Navodila, Ptuj Navodila za pisanje zaključnih del, Fizioterapevtika prilog 1 i prilog 3 iz VIS-a, VIST Pravilnik o diplomskem delu, Arthouse i VŠR navodila od referata.
