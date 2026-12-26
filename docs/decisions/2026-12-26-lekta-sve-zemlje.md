# Lekta za fakultete svih zemalja

Odluka vlasnika, 26. 12. 2026.: Lekta se gradi tako da u njoj moze biti bilo koji fakultet na svijetu. Prva je proba cijela Bosna i Hercegovina, zatim Slovenija, Srbija, Crna Gora i Sjeverna Makedonija. Pravilnike nalazi program, ne AI agent; pokretanje mora biti prakticki besplatno i redovito.

## Kako radi

1. `discovery/svijet/ustanove.mjs <zemlja> <jezik>` uzima ustanove iz ROR-a (otvoreni svjetski registar, CC0, bez kljuca), a njihove sastavnice sa stranica samih ustanova.
2. `discovery/svijet/pretrazi.mjs <zemlja>` u svakoj sastavnici trazi dokumente s pravilima pisanja: izbornik, karta weba, trazilica stranice i knjiznica datoteka. Stranicu koju slaze JavaScript otvara preglednikom.
3. `discovery/svijet/izmjeri.mjs <zemlja>` usporedjuje nalaz s dokumentima koji su nadjeni neovisno, pa se vidi koliko pretrazivac propusta.

Nema poziva modela ni placene usluge. Nova zemlja trazi popis ustanova i, ako jezik jos nije podrzan, rijeci u `pojmovi.mjs`. Dohvat je isti kao u tjednom pregledu izvora: postuje `robots.txt`, razmak i granice.

## Granice

- Nalaz je kandidat. Nista se iz njega ne boduje dok vlasnik ne potvrdi pravilo s izvorom, stranicom i citatom.
- Pretrazivac ne moze jamciti da je nasao sve. Zato svaku sastavnicu vodi pod jednim stanjem: `pravila`, `sken`, `dokument bez pravila oblikovanja`, `ništa` ili `nedostupno`. Nepoznato se ne prikazuje kao "fakultet nema pravila".
- Zabrana (HTTP 403, `robots.txt`) i istekla potvrda se ne zaobilaze.
- Granica proizvoda ostaje: Lekta provjerava i popravlja formu, ne pise sadrzaj.

## Sto jos treba

- Redovito pokretanje i usporedba otisaka (`sha256`), da se javi samo ono sto se promijenilo.
- Izvlacenje vrijednosti (font, velicina, prored, margine) s citatom u nacrte pravila.
- Zemlja i jezik u odabiru fakulteta, opca provjera po zemlji, cirilica i nazivi odjeljaka po jeziku, valuta.
- Citanje skeniranih dokumenata; `scripts/source-watch/ocr.mjs` to vec radi za hrvatski.
