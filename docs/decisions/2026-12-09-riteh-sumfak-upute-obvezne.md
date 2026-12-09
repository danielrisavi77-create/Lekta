# Odluka 2026-12-09: Upute RiTeha i Sumarskog su obvezne i boduju se

Vlasnik (Daniel Risavi), u sesiji 2026-12-09, doslovno: "Upute RiTeha i Šumarskog neka budu
obvezne, boduj ih". Uz to vrijedi ranija odluka istog dana: kod razlike izvora vrijedi najnoviji
izvor jednakog ili viseg autoriteta.

## Osnova

- RiTeh, pravilnici od 28.11.2025. (`riteh-pravilnik-diplomski-2025`,
  `riteh-pravilnik-zavrsni-sveucilisni-2025`, `riteh-pravilnik-zavrsni-strucni-2025`), cl. 9(2):
  "Rad mora biti formatiran prema Uputama za izradu i samoarhiviranje završnog/diplomskog rada
  (dalje: Upute) koje su objavljene na internetskoj stranici Fakulteta." Iznimka u istom stavku:
  rad na engleskom jeziku uz suglasnost mentora smije biti u formatu znanstvenog izdavaca.
- Sumarski, `sumfak-pravilnik-zavrsni-2024` cl. 7: Upute su "sastavni dio ovoga Pravilnika";
  `sumfak-pravilnik-diplomski-2024` cl. 11: sadrzaj i izgled rada "određen je Uputama" (bez izraza
  "sastavni dio").

## Primjena

- Profili `riteh-diplomski`, `riteh-zavrsni`, `sumfak-diplomski`, `sumfak-zavrsni`: strojno
  provjerljiva pravila iz Uputa s doslovnim citatom postaju `modality: obligation`, `status:
  verified`, `scored: true`, `verifiedBy: Daniel Risavi`, `lastVerified: 2026-12-09`. Napomena
  pravila nosi doslovan citat clanka pravilnika i biljezi da izvor kaze "preporučuje se".
- `authority` ostaje `program-page` (Upute su dokument fakulteta); delegacija pravilnikom je u
  napomeni, pa gard ne trazi `reviewedBy` (odluka koordinatora istog dana). Ako vlasnik zeli
  `binding` s drugim parom ociju, to je zasebna radnja.
- Ne boduje se ono za sto nema doslovnog citata ili se vrijednost iz citata ne moze izvesti
  (popis u opisu PR-a).
- Prema kasnijim odlukama istog dana ("Boduj sve nacrte iz vala 1 i 3", drugi pregledatelj ne
  treba) boduje se i opseg u stranicama iz samih pravilnika (RiTeh cl. 9(3), Sumarski zavrsni
  cl. 7) uz `authority: program-page` i napomenu da je izvor obvezujuci pravilnik, te ostali
  nacrti grane: AGR justify (predlozak 2026) i FESB pravila naslova (Upute 2017).

Citate i lokatore upisao je agent nad snimkama; vlasnik ih potvrduje pri spajanju PR-a.
