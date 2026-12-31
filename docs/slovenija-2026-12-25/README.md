# Lekta Slovenija, rad 2026-12-25

Sve sto je napravljeno za Sloveniju 2026-12-25, da cloud preuzme i nastavi.

Sadrzaj:
- algoritam za svaku drzavu i plan za Sloveniju
- val 1 popis i pravila Maribor i Ljubljana
- crawler u lekta-crawler/ (crawler.py, testovi, configi slovenija*.json, verified*.json)
- profili i manifesti svih pokretanja (out*/profili.json, manifest.json, izvjestaj.md)
- izvjestaji verified valova

Skinuti PDF/DOCX dokumenti nisu u repou (817 MB, duplikati po pokretanjima).
Svaki manifest.json ima izvorni URL, hash, datum i kanal, pa crawler dokument
skine ponovno. Pravila u profilima imaju citat, stranicu i hash dokumenta.

Stanje: 101 ustanova, verified-oblik raste po valovima, ostatak partial ili
nepoznato jer su pravila u e-ucilnicama. Verified-oblik nije zlatni test s
oglednim radom. Sljedece: crawler na serveru izvan proxyja, tjedna hash
provjera, OCR skeniranih pravilnika, ogledni rad i zlatni test po profilu.
