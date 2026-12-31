# Lekta crawler

Sam pronalazi i skida pravila oblikovanja po fakultetu. Daniel nista ne skida.

Pokretanje:
  python3 crawler.py --only um,ul-ef,ul-fdv,ul-pf,ul-fe,ul-fri,ul-pef,ul-ff,ul-mf
  python3 crawler.py            # cijela Slovenija, 44 ustanove iz slovenija.json
  python3 -m unittest           # testovi

Kako radi:
1. Otkrivanje: seed URL-ovi, sitemap, pretrazivac site:domena upitima na
   slovenskom, Wayback CDX popis arhiviranih dokumenata domene, BFS po
   sluzbenoj domeni. Linkovi bodovani kljucnim rijecima, predlozak docx najvise.
2. Dohvat: izravno uz robots.txt i rate limit, pa Wayback Machine snapshot.
   Svaki dokument: hash, datum, kanal, status, dedupe po hashu.
3. Izvlačenje kodom bez AI: PDF pdftotext po stranicama, DOCX stilovi i
   margine iz XML-a. Pravila regexom, svako s citatom, stranicom i hashom.
   Skenirani PDF bez teksta oznacava se, treba OCR, pravilo se ne izmislja.
4. Izlaz u out/: profili.json, manifest.json, izvjestaj.md, dokumenti/.

Za drugu drzavu: novi config kao slovenija.json, ustanove iz sluzbenog
registra, domene, upiti na jeziku drzave, seedovi ako postoje. Motor isti.

Granice: u ovom okruzenju proxy blokira .si domene izravno, zato kanal
Wayback nosi dohvat i snapshot moze biti stariji od danas. Na serveru
izvan proxyja izravan kanal radi i hash provjera hvata promjene tjedno.
