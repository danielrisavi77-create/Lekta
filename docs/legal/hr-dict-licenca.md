# Licenca hrvatskog pravopisnog rjecnika (L5, DAN-1631)

Stanje na dan 2026-12-19. Ovo je tehnicka evidencija porijekla i obveza, ne pravni savjet.
Konacnu potvrdu daje pravnik uz popis pitanja na kraju.

## Sto se isporucuje

| Datoteka | Mjesto | sha256 |
|---|---|---|
| `hr_HR.aff` | `src/audits/hr-dict/` | `230a7f0ca65159ecf8f3eea4afd79f7436415e83129b1d6b2424892074d8194d` |
| `hr_HR.dic` | `src/audits/hr-dict/` | `fb436f3a758cd4faf9ef4cd5c2e6e2a1e3abe535ee183095a2f59fd18dad0731` |
| `DICTIONARY-LICENSE.txt` | `src/audits/hr-dict/` | izvorna obavijest autora |

`src/audits/spellcheck-default-loader.ts` ucitava obje datoteke kao zasebne Vite `?url`
assete i predaje ih Hunspellu (`hunspell-asm`). Rjecnik nije spojen s kodom Lekte u
istu datoteku i nije mijenjan.

## Porijeklo

1. Denis Lacković, OpenOffice hrvatski rjecnik, 2003, licenca "LGPL/SISSL".
2. Odrzavana kopija: https://github.com/krunose/hunspell-hr
3. Pakiranje: https://github.com/wooorm/dictionaries, npm paket `dictionary-hr` 2.0.0,
   SPDX `(LGPL-2.1 OR SISSL)`.

Vendorirane datoteke su bajt po bajt jednake `index.aff` i `index.dic` iz `dictionary-hr`
2.0.0. To cuva `tests/l5-hr-dict-licenca.test.ts`.

## Odabrana licenca

Rjecnik je dvostruko licenciran; Lekta ga koristi pod **LGPL-2.1**. SISSL je povucena
licenca i nema prednosti za nas slucaj.

Obveze iz LGPL-2.1 za nepromijenjenu biblioteku koju koristi zasebno djelo:

| Obveza | Kako je ispunjena |
|---|---|
| Navesti autora i licencu | `public/licence-trecih-strana.txt`, isporucuje se uz aplikaciju |
| Prilozeni tekst LGPL-2.1 | puni tekst u istoj datoteci (izvor: SPDX `LGPL-2.1-only`) |
| Dostupnost izvora biblioteke | datoteke su same po sebi izvor; uz njih su upstream URL-ovi |
| Pravo korisnika da zamijeni biblioteku | rjecnik je zasebna staticka datoteka, a ne dio bundlea |
| Ne mijenjati obavijest autora | `DICTIONARY-LICENSE.txt` je nepromijenjen |

LGPL ne prelazi na kod Lekte jer Lekta rjecnik samo ucitava kao podatke.

## Ostale komponente istog lanca

- **Hunspell** (WebAssembly unutar `hunspell-asm`): MPL-1.1 / GPL-2.0+ / LGPL-2.1+. Koristimo
  MPL-1.1 granu; obveza je navesti izvor, sto obavijest cini.
- **hunspell-asm** 4.0.2: MIT, Copyright (c) 2017 OJ Kwon. Puni MIT tekst je u obavijesti.

## Ductura

Ductura (`packages/lekta/dict/`) koristi isti nepromijenjeni rjecnik i vlastitu datoteku
`hr-dopune.ts` s dopunama (samo popis rijeci i zastavice, bez izmjene `.aff`/`.dic`).
To je ispravan obrazac: dopune su zasebno djelo pod Ducturinom licencom, a rjecnik ostaje
pod LGPL-2.1. Preporuka za Ducturu je ista kao za Lektu: zadrzati rjecnik nepromijenjen,
isporuciti `DICTIONARY-LICENSE.txt` i tekst LGPL-2.1 uz obavijest, dopune drzati u
zasebnoj datoteci.

## Preporuka

**Zadrzati** sadasnji rjecnik. Alternative (vlastiti rjecnik ili drugi izvor) nisu
potrebne jer su obveze male i ispunjene ovim dokumentom i javnom obavijesti.

Ovaj nalaz odblokira L2 PR-H (`hr-dopune`): dopune smiju uci u Lektu kao zasebna datoteka.

## Uoceno usput

- `dictionary-hr` je u `package.json` ovisnostima, ali ga kod ne uvozi; koristi ga samo
  gard test kao referencu za usporedbu bajtova. Ne micati dok test ovisi o njemu.

## Pitanja za pravnika

1. Je li dovoljno da je obavijest dostupna kao `/licence-trecih-strana.txt` ili treba
   i vidljiva poveznica u sucelju (npr. podnozje)?
2. Treba li za Hunspell (MPL-1.1) uz poveznicu isporuciti i puni tekst MPL-1.1?
3. Vrijedi li isti zakljucak za placeni popravak, gdje rjecnik i dalje radi samo u
   pregledniku korisnika?
