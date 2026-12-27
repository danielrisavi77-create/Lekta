# Lekta Training Pipeline

Siguran batch pipeline za inventarizaciju PDF/DOCX radova, ekstrakciju, privremenu
PDF u DOCX konverziju, postojeću Lekta analizu, anonimizaciju i izradu preglednog
skupa primjera grešaka.

## Što pipeline stvarno radi

1. klonira samo repozitorije navedene u `source-repositories.json`;
2. u inventory modu zapisuje samo metapodatke i hash datoteka;
3. u build modu prihvaća samo izvore s pravima `owned`, `licensed`, `consented`
   ili `public-domain`;
4. izvlači tekst iz PDF/DOCX datoteka;
5. po želji izrađuje privremenu DOCX radnu kopiju tekstualnog PDF-a;
6. pokreće postojeći Lekta DOCX analizator;
7. rekurzivno anonimizira tekstualne rezultate;
8. stvara `error-dataset.pending.jsonl` za ljudsku provjeru;
9. gradi lokalnu FTS bazu samo iz zapisa označenih s `reviewStatus: approved`.

Pipeline ne proglašava studentske radove izvorom fakultetskih pravila i ne trenira
model automatski na neprovjerenim primjerima.

`data/sources/**` i `tests/fixtures/**` uvijek su isključeni iz training corpusa.
Prvi sadrži službene izvore pravila, a drugi sintetičke i regresijske testne
dokumente. Nijedna od tih skupina nije zamjena za rights-odobrene akademske radove.

## Prvo lokalno pokretanje

```bash
python -m pip install -r training-pipeline/requirements.txt
npm ci
python -m unittest discover -s training-pipeline/tests -p 'test_*.py'
python training-pipeline/run_pipeline.py \
  --roots ../repozitorij-1 ../repozitorij-2 \
  --mode inventory
```

Rezultat inventara je `training-pipeline/output/sanitized/summary.json` i
`documents.jsonl`. Lokalni putovi i sirove datoteke nisu dio sanitiziranog izlaza.

## Prijelaz u build način

Nakon pregleda inventara u `source-repositories.json` promijeni `rights` samo za
repozitorije za koje postoji stvarna osnova korištenja. Dopuštene vrijednosti su:

- `owned`
- `licensed`
- `consented`
- `public-domain`
- `lawful-access-tdm` (zakonit javni pristup bez pronađenog pridržaja prava za TDM)

Za `lawful-access-tdm` konfiguracija mora sadržavati `rightsBasis` s potvrdom javnog
pristupa, rezultatom provjere pridržaja TDM prava, potvrditeljem i datumom. Taj status
ne tvrdi da je djelo licencirano niti prenosi autorsko pravo.

Ako je radna kopija u privatnom repozitoriju, a izvorni dokumenti su zakonito javno
dostupni, postavi `rightsBasis.accessScope` na `source-documents`. Vidljivost radne
kopije tada nije dokaz ni javnog pristupa izvorniku ni vlasništva nad dokumentom.

Zatim pokreni:

```bash
python training-pipeline/run_pipeline.py \
  --roots ../odobreni-repozitorij \
  --mode build \
  --profile fpzg-politologija-diplomski \
  --max-documents 10 \
  --convert-pdf
```

Build ima tvrdi limit od najviše 50 dokumenata po pokretanju. Za prvo prošireno
probno pokretanje koristi 25 dokumenata. Inventory uvijek obuhvaća sve pronađene
dokumente, ali ne izvlači njihov sadržaj prije potvrde prava.

PDF u DOCX konverzija služi kao radni ulaz parseru. Izvorni PDF ostaje mjerodavan za
vizualni raspored jer konverzija može promijeniti prijelome, fusnote i tablice.

## Ljudski pregled i baza znanja

Pregledaj `error-dataset.pending.jsonl`. Ispravi kategoriju, objašnjenje i korekciju,
pa potvrđene zapise označi s `reviewStatus: approved`. Nakon toga:

```bash
python training-pipeline/scripts/build_knowledge_base.py \
  --input training-pipeline/output/sanitized/error-dataset.reviewed.jsonl \
  --output training-pipeline/output/private/lekta-errors.sqlite
```

## GitHub Actions

Workflow `Lekta training pipeline` pokreće se ručno iz kartice Actions. Za privatne
repozitorije dodaj repository secret `LEKTA_REPOS_TOKEN` s read-only pristupom samo
odabranim repozitorijima. Prvo koristi `inventory`. Upload sanitiziranog artefakta je
isključen po zadanim postavkama i retencija je sedam dana kada ga uključiš.

## Sigurnosne granice

- `training-pipeline/output/` i klonirani izvori nikad se ne commitaju;
- raw analiza postoji samo u `.private/` tijekom lokalnog ili ephemeral CI rada;
- anonimizacija je prvi filtar, ne jamstvo;
- prije modela je obvezna ljudska provjera;
- službena pravila dolaze isključivo iz verificiranih izvora u `data/**`;
- korisnički uploadovi se ne uključuju bez zasebne, izričite privole.

## Javni katalog i automatski odabir profila

Za pregled do tri stranice javnih zapisa o ocjenskim radovima na Figshareu pokreni

```bash
python training-pipeline/scripts/figshare_inventory.py --pages 3 --output training-pipeline/output/.private/figshare.json
```

Skripta čita samo metapodatke i broji dostupne PDF i DOCX datoteke. Izdvaja
DOCX kandidate za pregled i izostavlja neke česte priloge. Zapis može imati više
datoteka ili skriven popis. Ručno provjeri glavni dokument, licencu i dopuštenje
prije lokalne obrade. Lokalni CLI pretpostavlja da su prava za ulaznu mapu već
provjerena. Figshare popis ne ulazi automatski u obradu.

```bash
python training-pipeline/run_pipeline.py --mode build --roots ../odobreni-radovi --profile auto
```

Zadani način `auto` obrađuje izvorni DOCX. U prvih 25 nepraznih redaka
(do 1500 znakova) traži ustanovu, zaseban redak s vrstom rada i zaseban
redak s nazivom programa iz kataloga. Prihvaća jedinstven verificiran
profil. Npr. naziv programa „Diplomski studij Politologija” uz „Diplomski rad”
i FPZG vodi do profila politologije. Nepotpune i drugačije napisane naslovnice
mogu biti preskočene. Oznake predložaka i uputa služe kao dodatni filtar.
Broj obrađenih radova po profilu i razlozi preskakanja su u `summary.json`
pod `profileOutcomes`. Ograničenje broja datoteka vrijedi prije čitanja naslovnice.
Za konverziju PDF-a treba zadati konkretan profil.

Za poboljšanje analizatora pregledaj primjere po `profileId` i izvoru pravila.
Ponovljene lažne nalaze reproduciraj na sintetičkom dokumentu i dodaj
regresijski test prije promjene pravila. Prvi prolaz anonimizacije ne jamči
uklanjanje svih osobnih podataka iz nalaza.

Za oznake poput „ZAVRŠNI RAD br. 1234” prihvaća se i broj rada. Ako ustanova i
vrsta upućuju na samo jedan profil, ali nedostaje potvrđen program ili je profil
djelomičan, zapis u `analysis.jsonl` može sadržavati `reviewProfileId` i
`reviewProfileStatus`. To je prijedlog za ručni pregled uz oznaku `skip`.
Prije ručnog odabira provjeri program, godinu rada i područje primjene uputa.

Usporedba datuma koristi datum naslovnice te datum izvora ili primjene uputa.
Ako je rad stariji, rezultat je orijentacijski. Za FERIT je prijelaz na upute
iz 2024. bio u lipnju. Za stariji završni rad s pouzdanim datumom u rasponu
2011. – svibanj 2024. koristi se izdvojena provjera oblikovanja prema izvoru
iz 2010. Za imenovane tehničke stručne studije OSS-a koristi se izdanje iz
studenoga 2018. Te se izvedbe označavaju s `layoutSourceId`. Takve usporedbe
i radovi koji prethode izvoru isključeni su iz skupa primjera grešaka.
Za odabir izdanja pri izravnom pozivu analizatora manifest mora imati
`extractedText`, koji redovni postupak ekstrakcije već isporučuje.

Ako naslovnica izričito imenuje studij i postoji samo jedan odgovarajući
djelomični profil za FER, FOI, FERIT, FESB ili OSS, obrada je dijagnostička
(`diagnosticOnly`), bez dodavanja u skup za učenje. Proturječni programi
zaustavljaju odabir. Datumi u `archive.ts` opisuju izdanje izvora. Za FOI i
Pulu povijesna se pravila oblikovanja biraju samo između poznatih izdanja.

### Provjera prijeloma stranica

Za javno objavljene radove otvori izvornu poveznicu u Microsoft Word Online,
odaberi **Download as PDF** i spremi izvoz u zasebnu mapu pod imenom
`<sha256 izvornog DOCX-a>.pdf` (puni sažetak iz privatnog manifesta).
Provjeri podudaranje izvora i ukupnog broja stranica s preglednikom. Dodaj
`--pagination word-online --word-online-dir /putanja/do/izvoza` u način
`build`. Lekta čita lokalni izvoz pomoću programa pdftotext bez slanja
dokumenata na internet. Naziv veže datoteku uz verziju rada, ali sam po
sebi ne potvrđuje podrijetlo PDF-a. Nedostupan izvoz ne zamjenjuje se procjenom.

Druge mogućnosti su `--pagination word` (Windows, Word i pywin32) i
`--pagination libreoffice` (soffice i pdftotext). Prijelomi se mogu razlikovati.
Rezultat `analysis.details.academicContext.rendered` broji fizičke stranice
uključivo. Dvosmisleni naslovi i prazni zaključci ostaju bez potvrđenog raspona.
