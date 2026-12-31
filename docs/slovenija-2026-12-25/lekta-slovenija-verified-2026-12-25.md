# Lekta Slovenija, verified prolaz 2026-12-25

Verified-oblik = core pismo+prored+margina+citiranje, svako s citatom, stranicom, URL-om i hashom službenog dokumenta (UM i NU članice nasljeđuju krovna pravila oblika). Nije zlatni test s oglednim radom.
Rezultat: verified-oblik 79/101, partial 19, nepoznato 3. Pravila ukupno 3709.

## Verified-oblik

um, ul-bf, ul-ef, ul-fa, ul-fdv, ul-fe, ul-ffa, ul-fgg, ul-fkkt, ul-fmf, ul-fri, ul-fs, ul-fsd, ul-fsp, ul-fu, ul-ff, ul-ntf, ul-pf, ul-teof, ul-zf, ul-ag, ul-agrft, ul-aluo, um-epf, um-feri, um-fe, um-fgpa, um-fkkt, um-fkbv, um-fl, um-fnm, um-fov, um-fs, um-ft, um-fvv, um-fzv, um-ff, um-mf, um-pef, um-pf, up-fhs, up-fm, up-famnit, up-fvz, up-ftpo, unm, unm-fei, unm-fini, unm-fis, unm-fos, unm-fpuv, unm-fs, unm-fzv, unm-vup, ung, nu, nu-epf, nu-fds, nu-fsms, nu-fp, uameu, emuni, sam-ava, sam-arema, sam-b2, sam-doba, sam-fd, sam-fkpv, sam-fpe, sam-sfu, sam-fuds, sam-fvo, sam-fzab, sam-gea, sam-zrc, sam-vsgi, sam-vmbled, sam-vspi, sam-bb

## Nije verified, razlog

- ul-fpp, UL Fakulteta za pomorstvo in promet: nepoznato, fali citiranje,margina,pismo,prored. navodila na mma URL-u, izravno 403 proxy, Wayback nema snapshot
- ul-mf, UL Medicinska fakulteta: partial, fali citiranje. citiranje nije nađeno u službenom dokumentu
- ul-pef, UL Pedagoška fakulteta: partial, fali citiranje. citiranje samo sekundarni trag APA vodič, bez hasha
- ul-vf, UL Veterinarska fakulteta: partial, fali citiranje,margina,pismo,prored. dokumenti nisu o oblikovanju, core nije propisano javno
- up, Univerza na Primorskem, krovno: nepoznato, fali citiranje,margina,pismo,prored. krovnih pravila oblikovanja nema, svaka članica svoja
- up-pef, UP Pedagoška fakulteta: nepoznato, fali citiranje,margina,pismo,prored. Smernice na mma URL-u, 403, nema snapshota
- up-fts, UP Fakulteta za turistične študije Turistica: partial, fali citiranje,margina,pismo,prored. javnog dokumenta oblikovanja nema, vjerojatno ŠIS
- sam-erudio, ERUDIO Visokošolsko središče: partial, fali citiranje,margina,pismo,prored. pravilnik o diplomskem delu javno nije nađen
- sam-fzsv, Fakulteta za zdravstvene in socialne vede Slovenj Gradec: partial, fali citiranje,margina,pismo,prored. posebni pravilnik javno nije nađen
- sam-fzvce, Fakulteta za zdravstvene vede v Celju: partial, fali citiranje,margina,pismo,prored. core nađen u Študijskom vodniku FlipHTML5, bez PDF hasha
- sam-iam, IAM Visoka šola za multimedije: partial, fali citiranje,margina,pismo,prored. navodila u referatu/Moodle, javno nema
- sam-ibs, IBS Mednarodna poslovna šola Ljubljana: partial, fali citiranje,margina,pismo,prored. javnih navodila nema
- sam-iedc, IEDC Poslovna šola Bled: partial, fali citiranje,margina,prored. EMBA timski projekt, thesis guidelines javno nema
- sam-mfdps, Mednarodna fakulteta za družbene in poslovne študije Celje: partial, fali margina,prored. SOP dokumenti javno nisu nađeni
- sam-mps, Mednarodna podiplomska šola Jožefa Stefana: partial, fali citiranje. predloge u e-Študentu, ne javno
- sam-noa, NOA visoka šola: partial, fali citiranje,margina,pismo,prored. samo statut javno, navodila u e-učilnici
- sam-arthouse, Šola za risanje in slikanje Arthouse: partial, fali citiranje. sustav citiranja javno nije naveden
- sam-vsom, Visoka strokovna šola za oblikovanje materialov Sežana: partial, fali citiranje,margina,pismo,prored. Navodila nisu na javnom popisu akata
- sam-ptuj, Visoka šola na Ptuju: partial, fali citiranje. Navodila za pisanje zaključnih del nisu javna
- sam-vsr, Visoka šola za računovodstvo in finance: partial, fali citiranje,margina,pismo,prored. javnih navodila nema
- sam-fizioterapija, Visokošolski zavod Fizioterapevtika: partial, fali citiranje,margina,pismo,prored. prilog Navodila u VIS-u, ne javno
- sam-vist, VIST Fakulteta za aplikativne vede: partial, fali margina,pismo,prored. pravilnik o diplomskem delu nije javan

## Ograde
- Dio verified statusa dolazi od DOCX predloge (pismo/margine/prored iz XML-a) ili konferencijske predloge (sam-bb), a UM/NU članice nasljeđuju krovni oblik, opseg i citatni stil po fakultetu nisu svugdje potvrđeni.
- Wayback snapshot može biti stariji od današnjeg dokumenta, datum kanala je u profilima.
- Za preostale treba dohvat izvan proxyja (ul-fpp, up-pef) ili upit ustanovi jer su navodila interna (VIS, e-Študent, ŠIS, referat). Ne može se pošteno označiti verified bez dokumenta.
- Sljedeće za produkciju: crawler na server izvan proxyja, tjedna hash provjera, ogledni rad i zlatni test po profilu.
