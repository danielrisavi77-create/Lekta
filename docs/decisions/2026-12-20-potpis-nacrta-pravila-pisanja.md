# Potpis nacrta pravila pisanja (valovi 1 do 3)

Datum: 2026-12-20. Odluka vlasnika (Daniel Risavi) u sesiji: nacrte pravila pisanja provjeriti prema izvoru i potpisati.

## Postupak

1. Strojna provjera: citat svakog nacrta mora biti podniz teksta snimke iz registra (pdftotext, docx XML, .doc, OCR snimke `*-ocr.txt`), uz normalizaciju razmaka. 11 nacrta nije proslo i ostaju nacrti.
2. Provjera znacenja: 10 neovisnih AI provjeravaca (jedan prolaz) za svaki nacrt citalo je okolni odlomak izvora i presudilo: potvrdeno (izricita obveza, vrijednost i opseg tocni), savjetodavno (vrijednost tocna, izvor ublazava ili je izvedeno blagim tumacenjem) ili odbijeno.
3. Vlasnik je batch odobrio ishod. Zato potpisani unosi nose `verifiedBy: "Daniel Risavi"` i `confirmedVia: "ai-1pass-batch"`: trag ne tvrdi cisto ljudsku provjeru.

## Ishod

- potvrdeno: `status: verified`, `scored: true`, `modality: directive`;
- savjetodavno: `status: verified`, `scored: false`, `modality: recommendation`;
- odbijeno i neprovjereno: ostaju `draft`, razlog je u `note`;
- citation-style koji se ne slaze sa stilom koji motor danas koristi (naslijedeni `recommendedCitation`) ostaje nacrt: promjenu citatnog motora odobrava vlasnik zasebno.

Sve presude su u `note` unosa ("Potpisano po odluci vlasnika 2026-12-20" ili "Provjera 2026-12-20: ostaje nacrt").

## Dopuna: obvezujuca pravila (isti dan)

Vlasnik je izricito nalozio da vrijede i nacrti iz obvezujucih izvora (pravilnika), koje gate pusta samo uz `reviewedBy`. Upisan je `reviewedBy: "Daniel Risavi"` po tom nalogu za skupno odobrenje; pojedinacnog ljudskog citanja nije bilo, sto pise u `note` svakog unosa. Bodovano je samo ono sto je provjera oznacila kao izricitu obvezu s lokatorom; datum pristupa i neprovjereni ostaju nacrt.
