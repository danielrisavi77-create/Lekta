# Dojava kvarova (T54) i brojanje posjeta (T53): koraci za vlasnika

Oboje je iskljuceno dok ne upises vrijednosti ispod. Tajne upisuj samo u navedena polja, nikad u
repozitorij, PR ni chat. Odluka i razlozi: `docs/agents/ANALITIKA_I_ALARMI.md`.

## A. Dojava na Telegram

1. **Telegram:** otvori `@BotFather`, posalji `/newbot`, daj ime i spremi token u upravitelj lozinki.
   Otvori novog bota i pritisni **Start**.
2. **Broj razgovora:** u svom pregledniku otvori `https://api.telegram.org/bot<TOKEN>/getUpdates` i
   prepisi broj iza `"chat":{"id":`.
3. **GitHub** > Lekta > Settings > Secrets and variables > Actions > **New repository secret**, dvaput:
   `TELEGRAM_BOT_TOKEN` i `TELEGRAM_CHAT_ID`.
4. **Proba:** GitHub > Actions > **ops-alarm** > Run workflow, kvacica "probna poruka" ostaje
   ukljucena. Poruka mora stici na mobitel. Od sada rade dojave za stranicu, posluzitelj i redovitu provjeru.
5. **Objavi `health`:** Actions > release, u polje funkcija upisi `repair-docx create-checkout health`
   (`docs/deploy/OBJAVA_JEDNIM_GUMBOM.md`).
6. **Tajna za brojke:** u upravitelju lozinki napravi lozinku od 64 slova i brojke. Istu vrijednost
   upisi na dva mjesta pod imenom `OPS_STATUS_TOKEN`:
   prvo Supabase (produkcija) > Edge Functions > Secrets, zatim GitHub kao u koraku 3.
7. **Provjera:** Actions > ops-alarm > Run workflow **bez** kvacice. Ako u sat vremena ne stigne
   "Nadzor ne može pročitati brojke", rade i greske korisnika, besplatni popravci i uplate.

Gasenje: obrisi `TELEGRAM_BOT_TOKEN` i `TELEGRAM_CHAT_ID` u GitHubu.

### Kad se javlja

| Dojava | Kad | Sto napraviti |
|---|---|---|
| Stranica ne radi | tri neuspjela pokusaja u razmaku od 20 s | Netlify > Deploys; po potrebi vrati prethodnu objavu |
| Posluzitelj ili baza | isto, nad `health` | Supabase > status projekta i Edge logovi |
| Redovita provjera | pao zakazani `post-deploy-smoke` | Actions > post-deploy-smoke; nakon popravka **Re-run jobs** na istom runu |
| Greske korisnika | u satu barem 25 i barem trostruko vise od prosjeka zadnjih 7 dana | tablica `client_errors`, najcesce poruke |
| Besplatni popravci | potrosena ukupna granica u 24 h | pogledaj je li promet stvaran; granica je `REPAIR_FREE_TOTAL_DAILY_CAP` |
| Uplate | barem jedna ceka covjeka | `docs/GO_LIVE_NAPLATA.md`, odjeljak 5.1 |
| Nadzor ne cita brojke | dva kruga zaredom | koraci 5 i 6 |

Isti kvar javlja se jednom, zatim najvise jednom dnevno dok traje, pa stize poruka o oporavku. Kvar
koji titra javlja se najvise jednom na sat. Dojava nosi samo vrstu kvara i ukupne brojke.

Granice: provjera je svakih 30 min, a GitHub zna kasniti. Ako GitHub ne radi, dojave nema. GitHub
gasi zakazane poslove nakon 60 dana bez ijedne promjene u javnom repozitoriju; tada u Actions
stisni **Enable workflow**. Kad Telegram ne prima poruke, run pada najvise jednom u 6 h i GitHub salje svoj mail.

Trosak: 0 EUR. Telegram se ne placa, a GitHub Actions je besplatan jer je repozitorij javan. Nitko izvana ne moze
pokrenuti provjeru ni citanje brojki.

## B. Brojanje posjeta

Redoslijed je bitan: prvo pravni tekst, pa ID. Obrnuto build namjerno pada.

1. **umami.is** > Get started > plan **Hobby**. Pri otvaranju odaberi regiju **EU** (poslije se ne mijenja
   sama). Karticu ne upisuj i ne prelazi na Pro.
2. Settings > Websites > **Add website**: ime `Lekta`, domena `lekta.hr`. Prepisi **Website ID** (javan je).
3. Procitaj i prihvati ugovor o obradi podataka: `https://umami.is/dpa`.
4. Odobri pravni tekst ispod; ulazi u `src/legal/legal-content.ts` zasebnim PR-om.
5. GitHub > Settings > Environments > **production** > Environment variables: `WEB_ANALYTICS_ID` =
   Website ID. Ne dodaj je u `staging`.
6. Objavi klijent kroz release workflow i otvori lekta.hr; posjet se vidi u Umamiju za minutu.

Gasenje: obrisi `WEB_ANALYTICS_ID` i ponovno objavi.

Trosak: 0 EUR. Website ID je javan, pa netko moze slati lazne posjete. Tada se kvare brojke, a preko
100 000 dogadjaja mjesecno brojanje staje do iduceg mjeseca. Racun ne moze nastati dok je plan Hobby;
na planu Pro prekoracenje se naplacuje.

### Prijedlog pravnog teksta (nije unesen)

Kolacici, odjeljak 3, novi prvi odlomak:

> Posjete stranicama brojimo bez kolačića i bez spremanja ičega na tvoj uređaj. Pri otvaranju
> stranice Lekta šalje servisu Umami (Umami Software, Inc., podaci u EU regiji) adresu stranice bez
> osobnih dijelova, domenu s koje dolaziš i oznaku kampanje ako je ima. Naziv i sadržaj rada, e-mail i
> račun ne šalju se. Umami pritom, kao i svaki poslužitelj, prima IP adresu i vrstu preglednika i iz
> njih računa oznaku koja se mijenja svaki dan. Brojanje se ne izvodi ako je u pregledniku uključen
> Do Not Track ili Global Privacy Control.

Privatnost, uz popis izvrsitelja obrade:

> Umami Software, Inc.: zbirna statistika posjeta. Pravna osnova je legitimni interes (razumjeti
> koliko se stranica koristi). Podaci se čuvaju do 6 mjeseci. Prigovor možeš poslati na našu
> kontaktnu adresu ili uključiti Do Not Track.

Usto uskladi: naslov odjeljka 3 ("Analitika samo uz privolu" vrijedi samo za dogadjaje koristenja),
meta opis stranice o kolacicima i datum izmjene. Prije objave provjeri pravni naziv tvrtke u DPA-u i
sprema li Umami IP adresu; to ovdje nije potvrdjeno.
