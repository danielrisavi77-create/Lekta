# Neovisna provjera svjetskog crawlera uputa

Mjeri `scripts/svijet-crawler/` za HR, SI, BA, RS, ME i HU: koliko poznatih uputa nalazi i koliko su mu nalazi točni.
Ništa odavde ne ulazi u profile ni u bodovana pravila.

## Mjerilo

- `okvir/<cc>.json`: popis fakulteta zemlje, složen neovisno o crawleru i o `discovery/svijet/` (HR iz kataloga Lekte).
- `mjerilo/<cc>.json`: 15 fakulteta po zemlji (`uzorak.mjs`, sjeme `svijet-provjera-1`), svaki istražen pretragom i
  službenim webom. `ishod` `nema` znači da upute nisu nađene, ne da ne postoje.
- U mjeru ulaze samo dokumenti s `oblikovanje: true` (propisuju barem dvije stavke oblikovanja). Postupovnici bez toga ne.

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
- Crawler je uspoređen samo za HR (niže); za SI, BA, RS, ME i HU čeka se njegov krug.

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

## Pokretanje

```bash
node discovery/svijet-provjera/uzorak.mjs fakulteti si                 # isti uzorak svaki put
node discovery/svijet-provjera/usporedi.mjs <mapa-kruga> <sjeme.jsonl> --propusti
node discovery/svijet-provjera/uzorak.mjs nalazi <mapa-kruga>/upute.jsonl   # do 40 po zemlji za ručnu provjeru
NODE_USE_ENV_PROXY=1 node discovery/svijet-provjera/dohvat.mjs <url>   # pristojan dohvat (NODE_USE_ENV_PROXY samo iza posrednika)
npx vitest run discovery/svijet-provjera
```

## Ograničenja

- Uzorak je malen (15 fakulteta po zemlji), pa postoci po zemlji imaju veliku nesigurnost.
- Mjerilo nije potpun popis uputa fakulteta (do 4 dokumenta) i nije ga pregledao čovjek.
- Bez `stranice.jsonl` (prvi krug u CI-ju) dio razloga ostaje „nije poznato”.
- Razlog propusta čita se iz izlaza kruga; poveznice uklonjene zbog niske ocjene ne vide se i broje se kao neviđene.
