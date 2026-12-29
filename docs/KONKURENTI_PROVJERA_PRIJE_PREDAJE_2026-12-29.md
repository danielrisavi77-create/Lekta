# Konkurenti, provjera prije predaje, 29.12.2026.

Provjereno na službenim stranicama i repozitorijima. Cijene se mijenjaju. Nije pravni savjet.

## Zaključak
Provjera prije predaje postoji u svijetu. Nijedan alat ne radi sve zajedno u editoru fakulteta: pisanje, pravila svakog fakulteta, citatnice, literatura, tablice, činjenice, mentor, Replay evidencija nastanka i isti zapis studentu i nastavniku. To je Ducturina razlika. Lekta je bliža provjeri gotovog rada, hrvatski pravopis, citiranje i bibliografija.

Tri sloja tržišta: postoji li izvor i jesu li podaci točni, podržava li izvor tvrdnju, kako je rad nastao. Treći radi samo Ductura.

## Usporedba
| Alat | Što radi | Cijena | Licenca | Privatnost |
|---|---|---|---|---|
| tezkeys | zadnja provjera Word/PDF, citati, tablice, statistika, oblik | 7-28 USD/mj akcijska, paket 15 USD | zatvoreno | poslužitelj, brisanje 7 dana, bez AI osim obrane |
| thesis-skills | deterministički CLI LaTeX, pravila ustanove YAML, readiness gate | besplatno | MIT | lokalno |
| NoveltyAxis | AI recenzija, reference, brojke, AI detector | 0,5,15,49 USD/mj | zatvoreno, uvjeti nepoznati | obećanja, bez DPA |
| Scholardo | lokalna desktop istraživačka površina, Output Gate, DeliveryStamp | 5,99 USD/mj, 49,99/god, 199,99 lifetime | zatvoreno | local-first, BYOK model |
| RefChecker | reference 5 baza, izmišljene, BibTeX ispravci, batch | besplatno, LLM trošak | MIT | lokalno moguće |
| Vouch | reference 6 indeksa, povlačenja, tvrdnja prema sažetku | demo besplatno | MIT kod, podaci zasebno | demo slab, self-host |
| paper-verify | tvrdnja prema izvoru, LLM suci, trijaža | besplatno, LLM API | MIT | lokalno, tekst LLM-u |
| CiteProof | bibliografija deterministički bez AI | besplatno | MIT uz CC BY-SA podatke | rukopis lokalno |
| CheckIfExist | postojanje, kaskada baza, preprint nadogradnja | besplatno za provjeru | MIT | Cloudflare proxy |
| Acurio | Quick Check besplatno, tvrdnja prema PDF-u izvora, ustanove | 0-49 USD paketi | zatvoreno | DE/CH hosting, ZDR tvrdnja |

## Po alatu

### tezkeys
Šest alata: citati prema literaturi i Crossref/PubMed, pre-submission sažetak/kratice/sadržaj/tablice/osobni podaci, statistika p-vrijednosti, Reference Fixer Word praćene izmjene, tablice/slike zbrojevi i postoci, oblik po pravilima ustanove. Defense Rehearsal jedini AI, Claude SAD. Ograničenja: nije plagijat ni AI detekcija, PDF uzorci griješe, točnost neobjavljena, nema pisanja/mentora/povijesti.
Uzeti: jednokratni paket za Lektu, praćene izmjene samo sigurni ispravci, osobni podaci, p-vrijednosti, tablice, besplatni kalkulatori. Ne kopirati kod, tekst, brend, sučelje, tvrdnje bez mjerenja.
https://tezkeys.com/en https://tezkeys.com/en/pricing https://tezkeys.com/en/privacy

### thesis-skills
CLI v3.6.0, citati .bib, vanjska provjera opt-in Crossref/OpenAlex/Semantic Scholar, hallucination risk oznake bez presude, claim triage bez LLM, format, readiness PASS/WARN/BLOCK, ledger CSV, JSON istina, dry-run ispravci. Paketi pravila YAML po ustanovi, verzija/izvor/ozbiljnost/lint/izvoz. MIT, third-party provjeriti. Lokalno, bez računa. Ograničenja LaTeX/CLI, kineske reference unsupported, isto hrvatske.
Uzeti: paket pravila fakulteta, gate, tri skupa referenci, ledger, oznake rizika. Kod MIT uz obavijest, čišće arhitekturu vlastitom provedbom.
https://github.com/quzhiii/thesis-skills

### NoveltyAxis
AI recenzija PDF/Word do 25 MB, ocjene, lista ispravaka s citatom iz rada, determinističke reference Crossref/OpenAlex/arXiv, brojke među poglavljima, najbliži radovi, časopisi, dva recenzenta, prompt za agenta, AI detector postotak. Cijene gore. Uvjeti/DPA/podobrađivači nepoznati. Hrvatski/knjige slaba pokrivenost.
Uzeti: primjedba s točnim citatom, težina, sljedeći korak, odvojena deterministička provjera, brojke među poglavljima. Ne uzeti AI postotak ni pisanje pregleda literature. Ne kopirati brend/tekst/dizajn/rubriku.
https://noveltyaxis.com/paper-review/

### Scholardo
Desktop macOS/Windows, Collect/Read/Synthesize/Write/Publish, Output Gate lokalno bez mreže/AI, stranica citata prema stvarnom PDF-u, brojevi bez izvora, zapis čitanja, Report/Block s pisanim razlogom, DeliveryStamp vrijeme/verzija pravila/hash/nalazi/preskočeno. BYOK/lokalni model, bez telemetrije. Ograničenja bez Linux/web/sinkronizacije/mentora/ustanove, agenti mogu prepisivati.
Uzeti: zapis provjere, Block razlog vidljiv mentoru, stranica PDF-a, To Confirm, bilješke AI ne mijenja, tablica toka podataka. Ne kopirati nazive Output Gate/DeliveryStamp kao brend, kod, sučelje.
https://scholardo.com/publish https://docs.scholardo.com/guide/data-privacy

### RefChecker
Reference Semantic Scholar/OpenAlex/Crossref/DBLP/ACL, PDF/LaTeX/BibTeX/tekst, web/desktop/CLI/API, ispravljeni BibTeX/RIS, izmišljene deterministički filter pa LLM web pa ponovna provjera, UNCERTAIN, povlačenja, redoslijed citata, batch/OpenReview, AI detekcija opt-in. Besplatno MIT, LLM/hosting trošak, lokalna baza oko 90 GB nije pilot. Hrvatski izvori nisu navedeni.
Uzeti: jedan engine više sučelja, tri koraka, suzdržavanje, ispravci, trošak po provjeri. MIT uz napomenu, ovisnosti/modeli/datasete zasebno, research-only ne u komercijalno.
https://pypi.org/project/academic-refchecker/3.1.3/

### Vouch
Hackathon prototip, 6 indeksa kaskada po tipu, polje po polje, DOI hijacking, Retraction Watch 73.718, tvrdnja prema sažetku uz citat dokaza i suzdržavanje, paper-mill fraze, oznake Verified/Mismatch/Not found/Unverified/Retracted. Mjerenja autora: lažne uzbune stvarne reference padaju 55 posto Crossref na 6 posto šest indeksa, zastavica znači pogledaj, ne lažno. MIT kod, SciFact CC BY-NC ne komercijalno, CiteAudit ne redistribuirati. Demo privatnost slaba.
Uzeti: oznake dokaza, kaskada, hijacking, mjerenje po tipu, hrvatski testni skup. Ne kopirati brend/podatke bez licence.
https://github.com/Priyanshu-byte-coder/vouch

### paper-verify
Markdown/tekst, URL/DOI/PMC/PMID/arXiv, dohvat Crossref/arXiv/NCBI pa HTTP pa Wayback, LLM suci Match/Partial/Mismatch/Uncertain, trijaža, JSONL/MCP, MIT, LLM trošak. Ograničenja samo oznake, dedup jedan kontekst, sažetak često, semantička točnost nemjerena, mlad repo.
Uzeti: put dohvata zabilježen, neslaganje sudaca čovjeku, trijaža. Ne tvrditi dokaz izmišljanja.
https://github.com/nolainjin/paper-verify

### CiteProof
Deterministički bez AI, BibTeX/LaTeX/PDF/Word popis, 10 registara, potvrđeno/pogrešno/nije pronađeno/povučeno, više signala za vjerojatno izmišljeno, registar nedostupan nije nepostojeći, ispravci u kopiju, HTML/JSON/CSV/SARIF, offline dokazi. Besplatno, MIT ali CSL CC BY-SA copyleft podaci ne u Ducturu bez odvajanja. Privatnost najjača, rukopis lokalno, minimum registru. Ne provjerava tvrdnju, stilovi ograničeni, hrvatski slabo.
Uzeti: lokalna provjera u Lekti, taksonomija, dokaz ponovljiv.
https://github.com/Roy101/CiteProof

### CheckIfExist
Kaskada Crossref/DataCite/OpenAlex pa ostali, slaganje naslov/autori/godina samo snižava pouzdanost, citati obostrano, povlačenja, predatorski časopisi, preprint nadogradnja, kineske reference posebno, izvoz APA/MLA/ISO/BibTeX/RIS/Excel, CLI/Action/MCP. MIT besplatno za provjeru. Upiti Cloudflare proxy, ključevi localStorage. Ne provjerava tvrdnju, popisi predatorskih i datasete licence za provjeru.
Uzeti: kaskada, domaći izvori posebno umjesto lažne uzbune, preprint nadogradnja.
https://github.com/zabbonat/References-Validation

### Acurio
Švicarska TecMinds, Quick Check besplatno Crossref/OpenAlex/DataCite/arXiv, knjige DNB/K10plus, plaćena tvrdnja prema PDF-u izvora/Zotero, podržano/djelomično/nepodržano/izvor nedostaje uz izvadak, Word komentari, Rich Review, obrana, ponovni izračun brojeva kodom, potvrda s hashom, ustanove batch/licence, privatna studentska provjera nevidljiva ustanovi. Paketi 11/24/49 USD, ustanove nepoznato. Zatvoreno, švicarsko pravo. Hosting DE/CH, modeli neimenovani ZDR tvrdnja. Hrvatski nepoznat.
Uzeti: privatna naspram predane provjere, hash potvrda vezana uz verziju, izvor nedostaje pošteno, brojevi kodom. Ne kopirati kod/tekst/dizajn/izvještaje, ne strugati.
https://acurio.ch/en/blog/thesis-checking-tools-compared-2026 https://acurio.ch/en

## Što Ductura i Lekta uzimaju, redom
1. Lekta deterministička provjera postojanja lokalno, hrvatski izvori Hrčak/Dabar/NSK uz pravnu osnovu, taksonomija bez presude.
2. Paket pravila fakulteta verzija/izvor/datum, gate PASS/WARN/BLOCK, zapis provjere hash/verzija/preskočeno/razlog.
3. Citati tri skupa, ledger mentoru, ispravci prijedlog student prihvaća, vidljivo u verzijama.
4. Tablice zbrojevi/postoci, p-vrijednosti, brojke među poglavljima, osobni podaci, brojevi bez izvora.
5. Tvrdnja prema priloženom PDF-u izvora tek kasnije, zaseban AI sloj po razini kolegija, citat dokaza, suzdržavanje, hrvatsko mjerenje lažnih uzbuna.
6. Privatna provjera studenta, predana verzija isti zapis nastavniku, Replay veza.
7. Cijena trošak po citatu interno, prodaja fakultetu po studentu/godini, Lekta jednokratni paket.

## Pravno ne kopirati
MIT kod smije uz copyright i licencu, ne brend/logo/žig. Datasete, CSL CC BY-SA, SciFact CC BY-NC, GPTZero, predatorski popisi, API uvjeti registara, PDF izvora i sažeci zasebno. Zatvoreni alati ne kopirati kod/tekst/dizajn/izvještaj/marketinške tvrdnje. Funkcionalna ideja provjere nije vlasništvo, provedba mora biti vlastita. Prije gradnje pravnik za granicu i licence ovisnosti.

## Razlika za prodaju
Konkurenti provjeravaju gotov dokument ili reference. Ductura vodi pisanje, regulira AI razine, mentor komentira, predaje se točna verzija, Replay pokazuje nastanak, provjera prije predaje dio je evidencije. Bez AI postotka, bez plagijat presude.
