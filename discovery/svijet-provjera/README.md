# Neovisna provjera svjetskog crawlera uputa

Za zemlje u mapi `mjerilo/` mjeri koliko poznatih uputa pronalazi `scripts/svijet-crawler/` i koliko su mu nalazi točni.
Ništa odavde ne ulazi u profile ni u bodovana pravila.

## Mjerilo

- `okvir/<cc>.json`: popis ustanova ili njihovih sastavnica, složen neovisno o crawleru i o `discovery/svijet/` (HR iz kataloga Lekte).
- `mjerilo/<cc>.json`: 15 ustanova ili sastavnica po zemlji (`uzorak.mjs`, sjeme `svijet-provjera-1`), svaka istražena pretragom i
  službenim webom. `ishod` `nema` znači da upute nisu nađene, ne da ne postoje.
- U mjeru ulaze samo dokumenti s `oblikovanje: true` (propisuju barem dvije stavke oblikovanja). Postupovnici bez toga ne.

Rezultati opisuju odabrani okvir. DE, AT i CH uzorkuju sastavnice triju sveučilišta po zemlji.
IN, JP i PT uzorkuju ustanove s popisa IIT, JANU i CRUP. Ista sveučilišna uputa može vrijediti
za više sastavnica. Takvi se pogoci broje po sastavnici. Uzorci ne predstavljaju cijelu zemlju.

## Mjerilo, stanje 26. 12. 2026.

Broj fakulteta od 15 po zemlji. „S oblikovanjem” je nazivnik za fakultetsku mjeru.

| | okvir | nađeno | od toga s oblikovanjem | nema | nedostupno | dokumenata s oblikovanjem |
| --- | --- | --- | --- | --- | --- | --- |
| HR | 140 | 15 | 15 | 0 | 0 | 24 |
| SI | 99 | 11 | 9 | 1 | 3 | 10 |
| BA | 171 | 11 | 11 | 4 | 0 | 18 |
| RS | 147 | 7 | 7 | 6 | 2 | 9 |
| ME | 46 | 9 | 7 | 2 | 4 | 9 |
| HU | 163 | 10 | 10 | 5 | 0 | 18 |

Što nije provjereno:

- Okviri izvan HR djelomično su iz sekundarnih popisa i znanja modela; potpunost nije potvrđena.
- `oblikovanje` je procijenjeno iz isječaka i signala, ne čitanjem cijelih dokumenata; skenovi i ZIP uglavnom nisu čitani.
- HR je vjerojatno optimističan: velik dio izvora već je bio poznat iz `data/`.
- Oba kruga (niže) su od prije popravka crawlera nakon HR nalaza.

## Rezultat: Hrvatska (run 52022912331)

Krug: 154 ustanove, 450 redaka u `upute.jsonl` (354 `upute`, 96 `mozda`), 341 različit dokument po `sha`.

**Pronalazak:** 13 od 24 poznata dokumenta (54 %), barem jedan po fakultetu 9 od 15 (60 %). Svih 13 nosi presudu `upute`.

| uzrok 11 propusta | broj | pouzdanost uzroka |
| --- | --- | --- |
| nađena druga, novija verzija s istog weba (pravo, unin) | 2 | adresa viđena, sadržaj nije uspoređen |
| ZIP arhiva (fesb) | 2 | pretpostavka |
| dokument na drugoj domeni (ttf: api.ttf.hr, fhs: fhs.hr) | 2 | pretpostavka |
| web traži preglednik (fbf) | 1 | iz `webovi.jsonl` |
| nije poznato (pravo, kbf, kif, unin) | 4 | bez `stranice.jsonl` se ne vidi |

**Točnost**, ponovljivi uzorak od 40 nalaza (`tocnost/hr.json`): presuda `upute` točna u 20 od 27 (74 %),
`mozda` u 1 od 13, ukupno 21 od 40.

Pogreške (19): web stranica s popisom ili obavijestima 5, obrazac 4, disertacija 4, upute autorima za časopis ili skup 4,
licencijatski rad 2 (uz njih bi `upute` bilo 22 od 27). Presudio je model po signalima i početku teksta, ne čovjek.

Crawler sprema doktorske disertacije kao `mozda`: to su studentski radovi s imenima autora.

## Rezultat: SI, BA, RS, ME, HU (run 52024324403, master ec0abb05)

**Pronalazak:** 15 od 64 poznata dokumenta (23 %), barem jedan po fakultetu 11 od 44 (25 %).

| zemlja | dokumenti | fakulteti | nije pročitano | web nedostupan | fakultet nije u popisu | sken |
| --- | --- | --- | --- | --- | --- | --- |
| BA | 10/18 (56 %) | 6/11 | 6 | 1 | 1 | 0 |
| SI | 2/10 | 2/9 | 7 | 0 | 1 | 0 |
| RS | 2/9 | 2/7 | 4 | 1 | 1 | 1 |
| HU | 1/18 | 1/10 | 12 | 4 | 1 | 0 |
| ME | 0/9 | 0/7 | 9 | 0 | 0 | 0 |

Zasebni, neslučajni skup za BA (`discovery/svijet/mjerilo/ba.json`): 6 od 24.

Najčešći uzrok je da crawler do dokumenta nije došao (38 od 49 propusta): sveučilišni web potroši
ograničenje od oko 200 zahtjeva, a poddomene fakulteta ostanu slabo ili nimalo pročitane.

**Točnost**, ponovljivi uzorak do 40 nalaza po zemlji (`tocnost/<cc>.json`):

| zemlja | `upute` | `mozda` | ukupno | nije otvoreno (zaštita od robota) |
| --- | --- | --- | --- | --- |
| BA | 27/29 | 5/8 | 32/37 (86 %) | 3 |
| SI | 26/30 | 3/7 | 29/37 (78 %) | 3 |
| RS | 25/28 | 0/11 | 25/39 (64 %) | 1 |
| ME | 4/4 | 0/3 | 4/7 | 1 |
| HU | 20/22 | 2/18 | 22/40 (55 %) | 0 |
| zbroj | 102/113 (90 %) | 10/47 (21 %) | 112/160 (70 %) | 8 |

- Najčešće pogreške (48): obrasci, prijave, obavijesti i dispozicije 15; studentski radovi 11; opći pravilnici
  i priručnici 7; nevezane ili procesne stranice 9; časopisi, seminarski rad, specijalistički studij i mjerila za izbor 6.
- Granični slučajevi brojani su kao netočni (3 pravilnika doktorskog studija u SI; obrazac i 2 upute za učitavanje
  u HU). Da su točni, SI bi bio 32/37, HU 25/40.
- Uzorak je nad recima `upute.jsonl`, pa sadrži i isti dokument dvaput: različitih je točnih 100 od 148 provjerenih.
- Studentski radovi nose imena autora u izlazu crawlera; ovdje im adresa i naziv nisu zapisani.

## Hrvatska nakon popravka (run 52028548314, master b0b38bbd)

- **Pronalazak:** 14 od 24 (prije 13), fakulteti 9 od 15 (bez promjene). Svih 10 propusta je `nije procitano`.
- **Točnost** (`tocnost/hr-2.json`): `upute` 15/16 (prije 20/27), `mozda` 5/12 (prije 1/13), ukupno 20/33.
- 7 od 40 nalaza nije provjereno (5 skenova bez teksta, 2 zaštita od robota), pa zbroj nije izravno usporediv s 21/40.
- Od 13 netočnih: obrasci i prijave 4, nevezani dokumenti 3, web stranice 3, disertacije 2, upute za skup 1.

## Pokretanje

```bash
node discovery/svijet-provjera/uzorak.mjs fakulteti si                 # isti uzorak svaki put
node discovery/svijet-provjera/usporedi.mjs <mapa-kruga> <sjeme.jsonl> --propusti
node discovery/svijet-provjera/uzorak.mjs nalazi <mapa-kruga>/upute.jsonl   # do 40 po zemlji za ručnu provjeru
NODE_USE_ENV_PROXY=1 node discovery/svijet-provjera/dohvat.mjs <url>   # pristojan dohvat (NODE_USE_ENV_PROXY samo iza posrednika)
npx vitest run discovery/svijet-provjera
```

U oba načina usporedbe vrijede presude `upute` i `mozda`. Vanjska poveznica nije pogodak.
Sken se računa samo ako ga potvrdi OCR istog sadržaja. Za jedan krug bez `ocr.jsonl`
skenovi se ne računaju. Usporedba dvaju krugova traži tu datoteku u oba kruga.

## Ograničenja

- Uzorak je malen (15 ustanova ili sastavnica po zemlji), pa postoci po zemlji imaju veliku nesigurnost.
- Mjerilo nije potpun popis uputa fakulteta (do 4 dokumenta) i nije ga pregledao čovjek.
- Bez `stranice.jsonl` (prvi krug u CI-ju) dio razloga ostaje „nije poznato”.
- Razlog propusta čita se iz izlaza kruga; poveznice uklonjene zbog niske ocjene ne vide se i broje se kao neviđene.

## Usporedba dvaju krugova (27. 12. 2026.)

Iz oba kruga preuzmi po jedan artefakt za svaku od šest zemalja. U svakoj mapi očekuje se
`svijet-krug-HR/sjeme.jsonl`, `svijet-krug-HR/izlaz/{webovi,upute,pregledano,ocr}.jsonl` i tako za ostale zemlje.
Nedostaje li datoteka, ishod ustanove iz sjemena ili se zemlje pomiješaju, usporedba staje prije ispisa tablice.
Bez odabira uspoređuje se prvih šest zemalja. Za druge skupove dodaj `--zemlje=DE,AT,CH` ili `--zemlje=IN,JP,PT`. Svaka odabrana zemlja mora imati mjerilo i oba kruga.

Obje usporedbe koriste `vazece.jsonl` i kada je prazan. Za krugove bez te datoteke isti se filtar primjenjuje na `upute.jsonl`. Nejasna izdanja ostaju. U oba kruga filtar uklanja po jedan otprije poznati lažni nalaz u Srbiji. Broj pronađenih uputa ostaje isti.

```bash
gh run download 52098267118 -D prije
gh run download 52107988842 -D sad
node discovery/svijet-provjera/krugovi.mjs prije sad --propusti
```

Usporedba krugova [52098267118](https://github.com/danielrisavi77-create/Lekta/actions/runs/52098267118)
i [52107988842](https://github.com/danielrisavi77-create/Lekta/actions/runs/52107988842) na istom mjerilu iz
`e8e81d73`. Hrvatsko mjerilo izmijenjeno je u `fc431da2` i sada broji 25 stavki. Prijašnji rezultat
14/24 ne može se izravno usporediti s novim mjerenjem.

| Zemlja | Upute prije → sad | Fakulteti prije → sad | Ponovljeni lažni nalazi prije → sad |
| --- | --- | --- | --- |
| BA | 14 → 14/18 | 10 → 10/11 | 1 → 1 |
| HR | 22 → 23/25 | 14 → 14/15 | 2 → 2 |
| HU | 7 → 7/18 | 5 → 5/10 | 2 → 2 |
| ME | 1 → 7/9 | 1 → 6/7 | 0 → 0 |
| RS | 6 → 7/9 | 5 → 5/7 | 4 → 4 |
| SI | 7 → 7/10 | 7 → 7/9 | 6 → 7 |
| Ukupno | 57 → 65/89 | 42 → 47/59 | 15 → 16 |

- Svaka stavka u mjerilu vrijedi za jedan fakultet. Ista uputa može vrijediti za više fakulteta.
  Osam novih pogodaka, nijedan izgubljen. Usporedba uključuje i oznaku `mozda` te skenove samo uz potvrdu OCR-om za isti sadržaj. Vanjske poveznice bez presude izostaju.
- Preostala 24 propusta prema izlazu kruga čine 16 nepročitanih, pet nedostupnih webova,
  dvije pogrešne presude (rs-ukg-ekf i si-ung-fps) te jedan fakultet izvan popisa (si-sam-zrc).
  U Mađarskoj četiri nepročitane stavke vode na `uni-eszterhazy.hu/api/media/file/`.
- Zadnji stupac broji različite otiske `sha` po zemlji koji su ranije označeni kao netočni u
  `tocnost/*.json` i ponovo su u nalazima. Protuslovne i neprovjerene ocjene se izostavljaju.
  To nije procjena točnosti svih novih nalaza. Stare ocjene su modelske i traže provjeru.
- Dostupnost webova i stanje iz prethodnih krugova mogu se promijeniti. Razlika ne dokazuje učinak pojedinog popravka.
