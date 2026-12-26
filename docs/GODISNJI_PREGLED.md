# Godišnji pregled službenih izvora: upute za vlasnika

Alat svaki ponedjeljak sam obiđe službene stranice svih fakulteta iz kataloga i pripremi što treba
za novu akademsku godinu. Ne koristi model ni plaćeni servis. **Ništa ne ulazi u aplikaciju dok ti ne
potvrdiš i ne spojiš PR.**

## Što dobiješ

Jedan nacrt PR-a „Godišnji pregled službenih izvora” (grana `bot/godisnji-pregled`). Isti PR se
osvježava svaki tjedan. Ako nema novosti, ne otvara se. Ako GitHub Actionsu nije dopušteno otvarati
PR-ove, dobiješ jedan issue istog naslova s poveznicom kojom PR otvoriš jednim klikom.

U izvještaju ([data/source-watch/report.md](../data/source-watch/report.md)) piše:

1. prijedlozi rokova predaje, svaki s doslovnim citatom, mjestom u izvoru i poveznicom
2. promijenjeni ili uklonjeni dokumenti na kojima počivaju bodovana pravila, s pravilima i profilima
3. ostali promijenjeni izvori
4. dokumenti za novu akademsku godinu
5. što treba pogledati ručno, jer alat ne pogađa (raspon, datum bez godine, nejasno očitan sken, više vrsta rada)
6. što je bilo nedostupno; to nije dokaz promjene
7. pokrivenost: koji fakulteti imaju stranicu s rokovima, a koji samo kalendar ili upute
8. upute i predlošci za završne i diplomske radove koje registar izvora još nema, i moguće zamjene za izvore
   kojih na staroj adresi više nema

## Postavka na GitHubu (jednom)

Settings, Actions, General, „Workflow permissions”: uključi „Allow GitHub Actions to create and approve
pull requests”. Postavka vrijedi za sve workflowe u repozitoriju, ne samo za ovaj. Bez nje sve radi isto,
ali umjesto nacrta PR-a stiže issue s poveznicom za otvaranje PR-a.

## Što potvrdiš i kako

**Rokovi.** Otvori poveznicu i usporedi datum s citatom i s napomenom „uvjet u izvoru” (npr. do koliko
sati), ako je ima; napomena ostaje zapisana uz potvrđeni rok. Zatim na GitHubu: Actions, `source-watch`,
Run workflow.

- `potvrdi`: oznake iz izvještaja odvojene zarezom (npr. `fsb-diplomski-2027-01-28-cabcd6`) ili
  skupna oznaka fakulteta iz izvještaja (npr. `fsb-svi-1e5abd25`). Skupna oznaka vrijedi samo dok su
  prijedlozi isti kao u izvještaju koji gledaš; ako su se promijenili, posao stane i ništa ne potvrdi
- `odbij`: isto, za prijedloge koji nisu točni; više se ne predlažu
- `program`: samo ako rok vrijedi za jedan program, točan naziv iz kataloga

Polja ostavi prazna za novi pregled odmah. Potvrda ne čeka da tjedni pregled završi i ne može se izgubiti
ako se dogode istodobno. Nakon potvrde isti PR sadrži i promjenu u
`data/submission/academic-deadlines.json`. Rok vide studenti tek kad PR spojiš i aplikacija se objavi.

**Spajanje.** Provjere na PR-u koji je otvorio Actions ponekad čekaju tvoje dopuštenje: klikni
„Approve and run”, a ako toga nema, zatvori i ponovno otvori PR. Zatim „Ready for review” i spoji.
Spajanjem prihvaćaš i trenutačno stanje izvora, pa se iste novosti više ne javljaju kao nove. Dokumenti
koji se razlikuju od snimke u registru ostaju u 2. poglavlju dok se registar ne ispravi.

Nakon spajanja obriši granu `bot/godisnji-pregled` (gumb „Delete branch” na PR-u). Ako
ostane, alat u pravilu prepoznaje da je već spojena, ali brisanje je sigurnije.

**Stranice.** Alat stranice s rokovima nalazi sam i vodi ih kao `kandidat` u
`data/source-watch/faculty-pages.json`. Na grani PR-a možeš promijeniti `status` u `potvrdjeno` ili
`odbaceno`; odbačena se više ne prati. Ondje možeš dodati i početnu stranicu fakulteta koji je nema.
Novi pregled te izmjene čuva. Druge datoteke na toj grani ne mijenjaj ručno: posao tada stane i navede ih,
a nastavlja čim ih vratiš na prethodno stanje.

**Pravila oblikovanja.** Alat ih nikad ne mijenja. Kad u 2. poglavlju piše da citat nije pronađen ili
da je dokument uklonjen, zadaj provjeru tog profila prema novom dokumentu.

**Upute i predlošci (8. poglavlje).** Alat ih traži na tri mjesta, sva na domeni fakulteta: u popisu datoteka
WordPressa, u mapi stranica (sitemap) i obilaskom od početne stranice. Navodi samo dokument čiji tekst doista
govori o oblikovanju rada. Pravila iz njega ne izvlači: zadaj provjeru profila prema tom dokumentu. Kad je izvor
nestao, uz moguću zamjenu piše koliko citata iz tvojih pravila u njoj i dalje stoji. Spajanjem PR-a popis je
viđen i iste se poveznice više ne javljaju.

## Granice

- Prijedlog nastaje samo iz odlomka ili stupca koji govori o predaji rada, jedne vrste rada, s jednim
  potpunim datumom. Rok objavljen iza prijave ili kao termin obrane nećeš dobiti kao prijedlog.
- Kad predaja traje dva uzastopna dana („17. i 18. 2. 2027.”), prijedlog je zadnji dan, uz napomenu.
- Skenirane odluke čita program za prepoznavanje teksta (tesseract), bez modela i bez slanja podataka. Takav
  prijedlog ima napomenu „datum je očitan sa slike”: usporedi ga s dokumentom, jer program može pogriješiti u
  znamenci. Sken u kojem se predaja rada ne spominje ne javlja se, osim ako je dokument o rokovima.
- Kad fakultet za istu vrstu rada ima različite rokove po vrsti studija, prijedlog ne nastaje; upiši ih ručno.
- Što čeka ručni pregled čita se svaki tjedan ispočetka, pa samo nestane s popisa kad ga alat nauči pročitati.
- Alat poštuje `robots.txt`, šalje jedan zahtjev po poslužitelju u isto vrijeme i ne prijavljuje se nigdje.
- Poveznice i odlomci koji mogu imenovati osobu izostavljaju se iz javnog izvještaja. Za dokumente s
  nepoznatom riječju u nazivu 5. poglavlje navodi samo fakultet i broj takvih poveznica.
- Dokument koji se ne može obraditi u 20 sekundi ili traži previše memorije ide na ručni pregled, a krug se nastavlja.
- Upute se čitaju najviše osam novih po fakultetu u jednom krugu; ostale čekaju sljedeći tjedan, a izvještaj kaže
  koliko ih je. Fakulteti čiji poslužitelj ne odgovara ili koji dokumente prikazuju samo kroz skriptu ostaju bez nalaza.
- Tuđi dokumenti se ne spremaju, samo adresa, sažetak i kratak citat uz prijedlog.

## Pokretanje na računalu

```
npm run source-watch                                  # svi fakulteti, oko pet minuta
npm run source-watch -- --fakultet fsb,fpzg           # samo neki
npm run source-watch -- --istrazi                     # ponovno traži stranice i ondje gdje je jedna poznata
npm run source-watch:decide -- --potvrdi <oznaka>     # isto što i potvrda na GitHubu
```

Za čitanje skenova lokalno trebaju `poppler-utils`, `tesseract-ocr` i `tesseract-ocr-hrv`; bez njih skenovi idu na
ručni pregled.

Za `unizd.hr` lokalno postavi `NODE_EXTRA_CA_CERTS=scripts/source-watch/geant-tls-rsa-1.pem`: taj
poslužitelj ne šalje međucertifikat. Provjera certifikata pritom ostaje uključena.
