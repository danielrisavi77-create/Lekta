# Lekta Slovenija, verified val samostojni zavodi, EMUNI, UNG

Datum: 2026-12-25. Daniel ništa nije skidao. Ručno provjereno citatom, stranicom i hashom; crawlerovi lažni nalazi odbačeni i označeni u detaljnim izvještajima.

Ukupno u ovom valu 31 ustanova: verified-oblik 8, partial 11, nepoznato 12.
Zajednički profili-slovenija-sve.json u trenutku pisanja: 101 ustanova, verified-oblik 33, partial 31, nepoznato 37, prije spajanja ovog vala i paralelnih UL/UM/UP/UNM prolaza. Spajanje ne raditi slijepo spoji.py jer bi unijelo lažne crawler verified nalaze (AVA, B2, SFU, Arthouse, B&B).

## Verified-oblik (8)
- AREMA: Arial 12, prored 1,5, APA 7
- DOBA: Times New Roman 12, prored 1, APA
- Fakulteta za dizajn: Times New Roman 12, prored 1,2, APA 7
- FKPV: Times New Roman/Arial 12, prored 1,5, APA
- FPE: Times New Roman 12, prored 1,5, citiranje autor-godina
- FVO: Arial 11, enojen prored, autor-godina (Diplomski red 2014; seminarska navodila 2023 druge vrijednosti)
- VSPI Celje: Tahoma 12, prored 1, margine lijeva 3 cm ostale 2,5 cm, brojčano citiranje
- UNG: verified po članici, ne jedinstveno (FZO Arial CE 11/1/30 mm; AU 12/1,5/Chicago, margine nepoznato; FH Times 12/1,5/robovi 2,5 cm)

## Partial (11)
AVA (pismo nije imenovano), SFU (dokument 2015, pismo samo primjer), FZVCE, IBS, MFDPŠ, MPŠ, NOA, ZRC SAZU (citiranje bez imenovanog stila), VSGI (margine i citiranje u nejavnim navodilima), Fizioterapevtika (prilozi pravilnika nisu javni, VIS), VIST (pravilnik postoji, nije javno nađen).
## Nepoznato (12)
B2 (samo pravilo za reviju), ERUDIO, FZSV, GEA, IAM, IEDC, Arthouse, VSOM (novi zavod, akreditacija 2024), Ptuj (službena navodila samo neslužbena kopija), VŠR, B&B, EMUNI (CDX nedostupan, ponoviti).

## Zašto ne sve verified
Kod većine preostalih pravila nisu javna: e-učilnica, e-Študent, intranet, referat, VIS, zatvoreni ŠIS. Bez pristupa tim dokumentima verified se ne može pošteno tvrditi; neslužbene kopije i studentski radovi nisu korišteni kao dokaz. Sljedeći korak je pristup internim dokumentima ili crawler na serveru izvan proxyja plus ponovni EMUNI CDX, pa zlatni test s oglednim radom po profilu. Verified-oblik nije zlatni test.

Detalji:
- lekta-slovenija-verified-sam1-2026-12-25.md
- lekta-slovenija-verified-sam2-2026-12-25.md
- lekta-slovenija-verified-sam3-2026-12-25.md
Configi i izlazi: lekta-crawler/verified-sam1.json, verified-sam2.json, verified-sam3.json, out-verified-sam1*, out-verified-sam2, out-verified-sam3.
