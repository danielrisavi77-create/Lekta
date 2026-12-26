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
- Crawler još nije uspoređen i točnost nalaza još nije mjerena: čeka se njegov krug.

## Pokretanje

```bash
node discovery/svijet-provjera/uzorak.mjs fakulteti si                 # isti uzorak svaki put
node discovery/svijet-provjera/usporedi.mjs <mapa-kruga> <sjeme.jsonl> --propusti
node discovery/svijet-provjera/uzorak.mjs nalazi <mapa-kruga>/upute.jsonl   # do 40 po zemlji za ručnu provjeru
NODE_USE_ENV_PROXY=1 node discovery/svijet-provjera/dohvat.mjs <url>   # pristojan dohvat (NODE_USE_ENV_PROXY samo iza posrednika)
node --test discovery/svijet-provjera/usporedi.test.mjs
```

## Ograničenja

- Uzorak je malen (15 fakulteta po zemlji), pa postoci po zemlji imaju veliku nesigurnost.
- Mjerilo nije potpun popis uputa fakulteta (do 4 dokumenta) i nije ga pregledao čovjek.
- Bez `stranice.jsonl` (prvi krug u CI-ju) dio razloga ostaje „nije poznato”.
- Razlog propusta čita se iz izlaza kruga; poveznice uklonjene zbog niske ocjene ne vide se i broje se kao neviđene.
