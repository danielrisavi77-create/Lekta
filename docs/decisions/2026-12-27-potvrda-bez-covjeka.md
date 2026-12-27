# Pravila i prijepisi skenova potvrduju se bez covjeka

Odluka vlasnika 27. 12. 2026. u sesiji: prijepis skena i pravilo ne moraju cekati potvrdu covjeka, nego
ih potvrduju skripta i AI. Zamjenjuje dotadasnje pravilo iz `data/profiles/CLAUDE.md` po kojem je `verified`,
`scored` i `ocrTranscript` upisivao samo covjek.

## Sto sada vrijedi

- Bodovano pravilo i dalje trazi izvor iz registra, snimku sa sha256, mjesto i doslovan citat. Provjerava skripta.
- **Sken** se cita dvaput neovisno: agent cita sliku stranice, a OCR isti dokument (`scripts/svijet/prijepis.mts`).
  Prijepis vrijedi kad su sve brojke u citatu iste i kad se tekst poklapa do dopustene razlike (20 % znakova;
  10 % kad u citatu nema brojke). U prijepis tada ulazi agentovo citanje odsjecka, a ostatak je OCR.
- Kad se citanja ne sloze, pravilo ostaje nacrt i ne boduje se. Skripta ga ispise.
- `verifiedBy` kaze istinu ("OCR i agent", "agent"), nikad ime covjeka koji nije citao.
- Otisak snimke i otisak prijepisa ostaju obvezni: promijenjen dokument ili prijepis obara provjeru.

## Sluzbeni dokumenti se ne cuvaju

Odluka vlasnika 27. 12. 2026.: datoteke stranih ustanova ne idu u repozitorij, nego njihov indeksirani tekst
(`scripts/svijet/tekst.mts`), poveznica na original i sha256 originala. 340 dokumenata: 330 MB postalo je 11 MB.
Citat se provjerava u tekstu, a tjedna provjera usporeduje otisak originala s webom. Cijena: ako ustanova makne
dokument, kod nas ostaje tekst, a ne izgled stranice. Hrvatski izvori zasad ostaju kako jesu.

## Vrijedi za sve potvrde

Vlasnik je isti dan prosirio odluku: ni on ni drugi covjek ne moraju potvrditi nijednu uputu ni pravilo.
Upute koje nade crawler, pravila, prijepise, modalitet i rokove potvrduju skripta i agent, uz isti dokaz
kao gore. Sto se ne moze dokazati ostaje nacrt i ne ceka vlasnika. Granica o tome tko smije objaviti,
naplatiti, dirati tajne ili produkcijsku bazu ovime se ne mijenja.

## Granica

Dva se citanja mogu sloziti i na istoj gresci, pa ovo nije jamstvo bez greske. Zato brojke moraju biti
iste znak po znak, a raspon, preporuka i nejasna recenica i dalje se ne pretvaraju u obvezu.
