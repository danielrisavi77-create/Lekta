# Svjetski crawler uputa za akademske radove

Pronalazi javne upute za oblikovanje zavrsnih, diplomskih i doktorskih radova na webovima visokih ucilista.
Pisan je u Rustu na biblioteci [Spider](https://crates.io/crates/spider) (mreza, ETag, prilagodba brzine, DNS), a
izbor stranica, robots.txt i presuda o sadrzaju su nasi. Ne koristi nijedan model i ne trosi tokene.

Rezultat je **popis kandidata**, ne pravila: `upute.jsonl` nikad ne ide izravno u profile. Pravilo i dalje nastaje samo
iz sluzbenog izvora s citatom koji je skripta nasla u snimci. Hrvatske izvore prati `source-watch`, ovaj alat ga ne zamjenjuje.

## Pokretanje

Treba Rust, Node 24 i `pdftotext` (paket `poppler-utils`).

```bash
cd scripts/svijet-crawler
node sjeme.mjs 25 sjeme.jsonl               # 25 ustanova iz svake od 20 drzava; `sve` umjesto 25 uzima sve
cargo run --release -- --sjeme sjeme.jsonl --izlaz krug1 --zahtjeva 100 --po-hostu 40
cargo run --release -- --sjeme sjeme.jsonl --izlaz krug2 --stanje krug1 --zahtjeva 100 --po-hostu 40
cargo test --release
```

Uz `sve` se za Hrvatsku i Bosnu i Hercegovinu uzimaju i nasi popisi fakulteta (`data/source-watch/faculty-pages.json`,
`discovery/svijet/ustanove/`), pa je `ustanova` id fakulteta; ostale drzave zasad idu iz ROR-a, po ucilistima.

Na GitHubu: Actions, `svijet-crawler`, Run workflow, oznake drzava. Pokrece ga samo vlasnik, rucno, besplatno na javnom
repozitoriju. Svaka drzava obilazi se u svom poslu: rezultat je artefakt `svijet-krug-<drzava>` (30 dana;
`pregledano.jsonl` popisuje sve procitano, a odbijene stranice samo kao otisak adrese jer znaju nositi ime studenta), a stanje za iduci krug cuva se u kesu po drzavi. Zato svaki krug
nastavlja gdje je prosli stao, bez obzira na to koje se drzave pokrecu zajedno; prvi krug drzave uvijek nadje manje.

Izlaz: `upute.jsonl` (kandidati), `webovi.jsonl` (stanje svake ustanove i `propusteno`: vrijedne adrese koje se nisu dale
procitati), `stranice.jsonl` (stanje za iduci krug), `sazetak.json`. Izlaz se ne commita; `discovery/svijet/spoji.mjs` ga
ponovno cita i prenosi u nalaze po fakultetu. Dokumenti se citaju u memoriji
i ne spremaju.

Prije zapisa `src/nalazi.rs` sredi popis: naziv i adresa imaju zadnju rijec (stranica bez rijeci o uputi najvise je
`mozda`, a prijave teme, izvjesca i upute autorima casopisa otpadaju), uputa s poddomene pripisuje se fakultetu ciji je
to web, a ne sveucilistu koje ju je pronaslo, i ustanove iste drzave na istoj pocetnoj adresi vode se kao jedna (`isto`
u `webovi.jsonl`, `uz` u sjemenu). `uputa` i `mozda` u sazetku broje razlicite dokumente.

## Pravila ponasanja

- robots.txt po RFC 9309: najdulje pravilo pobjeduje, 4xx znaci bez ogranicenja, 5xx ili mrezni kvar potpunu zabranu.
- Jedan zahtjev odjednom po domacinu, najmanje sekunda razmaka; `Crawl-delay` i `Retry-After` se postuju, a stanka
  dulja od `--rok` znaci kraj obilaska toga weba (jedan blog trazi 12 sati), nikad cekanje. Vrijedi za cijeli
  crawler, i kad isti host cita vise ustanova (do 27. 12. 2026. vrijedilo je samo unutar jedne).
- Prijava, zastita od robota i zabrana (401, 403) biljeze se i **ne zaobilaze**. Privatne adrese se odbijaju.
- Predstavlja se kao `uputnik/0.1`. Prije stalnog rada treba mu javna stranica s kontaktom.
- Brzina dolazi od mnogo ustanova odjednom, nikad od pritiska na jednu.

## Kako bira

`rjecnik.json` ima rijeci na 18 jezika (isti cita i `discovery/svijet`); vrijede samo jezici ustanove i engleski (bosanski i crnogorski citaju se hrvatskim i
srpskim rijecima). Naziv poveznice daje ocjenu 0 do 10 i
time redoslijed. `presudi` zatim cita sadrzaj: kandidat mora govoriti o radu i o vise vrsta oblikovanja iz `oblik.json`,
medju kojima su font, prored ili margine. Stranica se trazi na jeziku ustanove. Sken s jasnim nazivom (`sken`)
izdvaja se za rucno citanje i ne broji se kao uputa. Upute autorima casopisa, zapisnici, prijavnice, objave o obrani i predani radovi se
odbijaju. Poveznice bez poznate rijeci dolaze na red zadnje, unutar istog ogranicenja broja zahtjeva. Stranice s dokumentima i aktima citaju se prije opcih, a prijevodi zadnji.
U iducem krugu pita se uvjetno (ETag), a stranice koje miruju posjecuju se rjede.

Crawler pamti gdje su upute bile (`src/iskustvo.rs`): dijelovi weba koji su ih vec dali citaju se prvi i dublje, a oni u
kojima ni nakon 12 stranica (24 za cijelu granu, npr. arhivu vijesti) nije bilo nicega samo uzorkom. Poveznica koja se
sama zove uputom ili pravilnikom cita se uvijek. Na prijasnjim krugovima u takvim je dijelovima bilo 25 % (HR) i 16 %
(HU) novih citanja i nijedna od 75 novih uputa.

Velik web ne stane u jedan krug, pa svaki nastavlja gdje je prosli stao: poznata stranica odmah daje svoje poveznice, a
promjena na njoj trazi se tek kad je sve novo procitano, najkasnije svaki cetvrti krug. Upute i popisi dokumenata
provjeravaju se svaki krug.

Objava rezultata ispita ("rezultati zavrsnog ispita i predlog ocjena") nije uputa ni na jednom jeziku: na `ucg.ac.me` takvih je
bilo 387 od 456 najbolje ocijenjenih stranica, pa prave upute nisu dosle na red.

Fakulteti na istom hostu (`ucg.ac.me/ff`, `ucg.ac.me/ef`; `src/jedinice.rs`) citaju se jednim obilaskom s vise vremena i
zahtjeva. Uputa pripada fakultetu pod cijom putanjom stoji ili s cijih stranica poveznica vodi, a zajednicka ostaje
sveucilistu. Poddomenu koja ima svoj redak u sjemenu sveuciliste ne cita ponovno. Kad ustanova u sjemenu promijeni
oznaku, pamcenje prelazi onome na cijem je webu.

Zapamcena stranica cuva samo poveznice koje je tadasnji rjecnik priznao. Kad se `rjecnik.json` promijeni (`rjecnik` u
`sazetak.json`), prvi iduci krug cita stranice iznova, pa nova rijec vrijedi i na webu koji se nije mijenjao.

Raspored (`src/raspored.rs`, `odmor.jsonl`): web procitan do kraja opet je na redu za 6 dana, a onaj koji robota odbije
(403, 429, provjera posjetitelja) nakon 3, pa 6, 12 i 24 dana. Dok odmara ne dobiva nijedan zahtjev, a prijasnji nalazi
ostaju. Web koji se ne javi zbog kvara mreze obilazi se jos jednom nakon pet minuta.
`--odmah` (u workflowu `odmah`) preskace odmor procitanih webova, nikad onih koji su odbili.

Poslije kruga:

- `ocr.mjs <izlaz> <sjeme> [--zapamceno <ocr.jsonl>]`: skenove bez teksta cita `tesseract`. U `ocr.jsonl` ide samo adresa,
  otisak i presuda, nikad tekst; isti sadrzaj cita se jednom. Presudu `upute` potvrduje drugo citanje, agent sa slike stranice.
- `inacice.mjs <izlaz>`: `inacice.jsonl` povezuje godisnje inacice istog dokumenta i kaze koja je najnovija. Nista ne
  brise, a kad nije sigurno pise `nejasno`.
  `vazece.jsonl` je `upute.jsonl` bez izdanja za koja je sigurno da su starija; nejasna ostaju.
- Na jednom racunalu radi jedan obilazak: drugi ceka da prvi zavrsi, jer bi si inace oteli procesor i webovi bi istjecali.
- `rezerva.mjs <izlaz> <sjeme> <izlaz/rezerva.jsonl>`: za ustanove bez ijedne upute trazi adrese u javnom popisu Common
  Crawla. Uzima samo adrese; crawler ih iduci krug (iz `--stanje`) cita s pravog weba po istim pravilima. Adrese weba
  koji se brani od robota (`rucno`) ne dohvaca nitko osim covjeka.
- `nejasno.mjs izdvoji <izlaz> <pregled.jsonl>`: za presudu `mozda` izdvaja pocetak i do 8000 znakova odlomaka o izgledu
  rada sa susjedima, bez odlomaka s imenom i prezimenom osobe ili kontaktom, pa ih model razvrsta u `da`, `ne` ili `nejasno`; `nejasno.mjs upisi`
  sprema odgovore kao prijedloge bez teksta (`potvrdjeno: false`). Pokrece se rucno, ne u krugu; `pregled.jsonl` ne ide
  u repo. Skenove ne izdvaja, njih cita agent sa slike i OCR (`scripts/svijet/prijepis.mts`).
- `potvrdi.mjs <nalazi.json> <potvrda.json>`: potvrda bez covjeka. Agent uz svaku uputu da doslovan navod pravila, a skripta
  dokument ponovno dohvati i trazi navod u njemu. Prazan, skracen ili nenaden navod nije potvrda. Potvrdeni popisi su u
  `discovery/svijet/upute/`; pravilo se iz njih boduje tek kad ima snimku i citat.

Ustanova na poddomeni (`grf.unizg.hr`) dobiva samo nalaze sa svog weba, a sveuciliste (`unizg.hr`) sa svih svojih poddomena.
Isti dokument zato moze stajati i uz fakultet i uz njegovo sveuciliste. Odsjeci koji dijele isti host ne razlikuju se.

Kad fakultet poveznicom s jasnim nazivom upute vodi na stranicu sveucilista na istoj domeni, cita se i ta stranica te
dokumenti s nje. Poveznica na pohranu u oblaku (SharePoint, Google Drive) zapisuje se kao `vanjsko` i ne otvara: `robots.txt`
ondje uglavnom ne dopusta preuzimanje programima, pa je provjerava covjek.

Zbirka dokumenata na drugoj domeni istog imena (`foi.unizg.hr` prema `dokumenti.foi.hr`) pripada ustanovi. `--zahtjeva` i
`--po-hostu` vrijede za svaki host, a `--ukupno` za cijelu ustanovu, pa fakulteti na poddomenama ne dijele jedan broj (`--po-hostu` tek kad je na hostu uputa vec nadjena);
njihove naslovnice idu rano na red.

Web slozen u pregledniku (Vue i slicno) nema sve poveznice u HTML-u: izbornik se tada cita iz podataka stranice (`id`,
`slug`), ali samo u obliku adrese koji ista stranica vec koristi. ZIP se otvara samo kad mu naziv jasno kaze da je
uputa za rad, i cita se najvise 12 dokumenata iz njega.

Stranicu koja bez JavaScripta nema poveznica otvara pravi preglednik (`--preglednik scripts/svijet-crawler/preglednik.mjs`,
Chromium iz Playwrighta, ili putanja iz `PREGLEDNIK_PUT`), a poveznice dalje idu istim redom i ritmom. Preglednik samo cita: `robots.txt` vrijedi i za
podatke koje stranica sama ucita, a slike, obrasci i tudja mjerenja se ne salju. Provjera posjetitelja ("Just a moment")
prepozna se prije otvaranja i biljezi kao `zastita od robota`. Bez opcije takva ustanova ostaje `trazi preglednik`.
Stranica koja samo upucuje dalje (`meta refresh`) ne treba preglednik.

Predlozak rada u Wordu oblik propisuje postavkama, a ne recenicama. Kad naziv kaze da je predlozak (`predlozak` u
`rjecnik.json`, svih 18 jezika) i dokument ima sadrzaj (`TOC`), font, prored i margine citaju se iz njegovih stilova.
Prazan odgovor s kodom 200 biljezi se kao `prazan odgovor`: ustanova je vjerojatno na novoj adresi. Stranice koje se
ponavljaju za svaku godinu (`?ak=2023`) citaju se zadnje.

Kad poveznica na uputu vodi na stranicu, cita se i dokument umetnut u nju te gumb za preuzimanje bez nastavka datoteke.

## Proba 26. 12. 2026.

500 ustanova iz registra ROR, 20 drzava po 25, na 4 jezgre.

| | Izmjereno |
| --- | --- |
| Vrijeme | 90 % ustanova gotovo za oko 80 s, zadnja spora za 219 s |
| Brzina | oko 330 zahtjeva u sekundi u punom radu, ukupno 16.422 zahtjeva i 2,1 GB |
| Dostupne ustanove | 355 od 500 |
| Ustanove s uputama | 62 (17 % dostupnih), 140 razlicitih uputa i jos 67 mogucih |
| Tocnost prvog kruga | u nasumicnom uzorku od 40 procitano je 36, a oko 31 su stvarne upute za rad (provjera izvatka, ne cijelog teksta) |
| Drugi krug | svaka se adresa provjeri ponovno: isto trajanje, 41 % manje prometa |
| Treci krug | mirne stranice se preskacu pa alat stigne dublje: 76 ustanova i 239 uputa u 127 s, uz 21 % manje zahtjeva |

Sto ne radi dobro:

- Uzorak za probu slozen je dok je `sjeme.mjs` jos listao ROR, sto preskace dio ustanova (HR: 54 od 61). To je ispravljeno i
  sada se broj provjerava, ali proba nije ponovljena na potpunom popisu.
- Najbolje pokriva Hrvatsku, Cesku, Tursku, Brazil i Poljsku. Ni nakon treceg kruga nema nijedne upute iz Indije, Japana i
  Portugala, a iz SAD-a, Velike Britanije i Kine su po 2 do 4. Dio uzorka su ucilista bez zavrsnog rada, a dio uputa je iza prijave ili dublje na webu.
- 33 weba crtaju sadrzaj tek u pregledniku, a 26 odbija robote. Njih alat ne cita.
- Oko 60 ustanova palo je na mreznim prekidima. Proba je isla kroz posrednika razvojne okoline, pa na obicnom posluzitelju
  taj broj i brzina mogu biti drukciji.
- Rijeci za kineski, japanski, indonezijski, ukrajinski, srpski i madjarski nije pregledao izvorni govornik.

## Cijeli svijet i trosak (procjena)

ROR ima oko 31.600 aktivnih obrazovnih ustanova. Uz 33 zahtjeva po ustanovi to je oko milijun zahtjeva i 130 GB prometa,
dakle oko sat vremena pri izmjerenoj brzini. Standardni GitHub runner za javni repozitorij (4 jezgre, 16 GB, do 6 h po poslu)
je besplatan i po tim brojkama dovoljan, pa zaseban posluzitelj zasad ne treba. To nije isprobano, a `sjeme.mjs` ima jezike
za 24 drzave; za ostale treba dopuniti `JEZIK` i rjecnik. Redoviti raspored nije ukljucen.

Od jednog odjeljka weba odmah se cita ogranicen broj stranica, a visak ide na kraj reda. Web koji je vec odgovarao pa zapne
dobiva sest pokusaja s rastucom stankom; ako ni tada ne odgovori, u `propusteno` pise `obilazak prekinut`.
