# `npm run regen:all`: jedna naredba za sve pecene artefakte

Napomena uz `docs/agents/README.md` (datoteke `CLAUDE.md` mijenja samo vlasnik, pa je ovo zasebna biljeska).

## Zasto

Pecene projekcije su ulancane: matrica cita zatvoreni krug i real-corpus, ledger cita matricu, profile-claims
cita ledger, site-stats cita profile-rules-server i scored-coverage. Kad se dirne jedan izvor, treba pokrenuti
desetak generatora pravim redoslijedom, a krivi redoslijed se do sada vidio tek kao crveni vitest nakon punog CI
kruga. `regen:all` drzi redoslijed na jednom mjestu (`scripts/regen-all-core.mjs`) i ponavlja prolaze dok jedan
nije no-op.

## Naredbe

```bash
node scripts/with-gate-lock.mjs regen -- npm run regen:all            # pece sve, najvise 3 prolaza
node scripts/with-gate-lock.mjs regen -- npm run regen:all -- --fast  # samo brza razina
npm run regen:all -- --only worklist,citation-dossiers                # samo navedeni koraci
npm run regen:all -- --check --fast                                   # NE dira stablo, vrti i rani CI posao
npm run regen:all -- --list                                           # koraci, razine, naredbe
```

Izlazni kod: `0` svjeze i konvergirano, `1` zastarjelo (`--check`) ili nekonvergirano, `3` generator pao
(`2` je rezerviran za odbijanje gate locka).

## Sto tocno radi

- Popis koraka dolazi iz `PROJECTIONS` (`scripts/projection-freshness-core.mjs`) plus generatori koje ta tablica
  ne pokriva (verified-split, profilne mape, scored-coverage, profile-rules-server, repair-coverage, katedra pack,
  python mjerila). Test `tests/regen-all.test.ts` pada ako se registrira projekcija bez koraka.
- Usporedba je sadrzajna: razlika u zavrsecima redaka i u `generatedAt` / `generatedFromCommit` nije razlika. Zato
  se `synthetic-corpus-manifest` (cije se `generatedAt` mijenja pri svakom pokretanju) ne prijavljuje kao zastarjel,
  a nakon `regen:all` se datoteke koje su se razlikovale samo u provenijenciji vracaju na commitani sadrzaj. Sto
  generatori proizvode nije mijenjano.
- `--check` kopira stablo (pracene i nepracene datoteke bez ignoriranih) u privremeni direktorij, pece ondje i
  ispisuje tocno koje su datoteke zastarjele i jednu naredbu za popravak. Radno stablo se ne dira.
- Ako se datoteka mijenja i u zadnjem prolazu, alat pada s popisom tih datoteka: to je kvar generatora
  (nije idempotentan), ne artefakta.

## Razine

`fast` ide u rani CI posao `regen-check` (obvezan kroz agregat `check`). `heavy` su zatvoreni krug i tri python
mjerila; pokrecu se lokalno (`regen:all` bez `--fast`) ili kroz `projection-verify`.

Izmjereno 2026-12-09 (jedan prolaz, lokalno, kroz lock): verified-split, scored-coverage, profile-rules-server,
faculty-matrix, backlog, repair-coverage, ledger, profile-claims, site-stats, reconcile, repair-gap, scored-value-drift,
worklist, citation-dossiers, manifest i katedra pack po 0 do 3 s; profile-runtime-maps 2 s; repair-recipe 5 s;
real-corpus 8 s; repair-net 21 s. Zbroj brze razine je oko 65 s. Teska razina: closed-loop 226 s,
scored-quote-audit 25 s, claim-modality i drift-adjudicate manje od 1 s.

Ako prvi prolaz nesto promijeni, drugi prolaz ponavlja SVE korake (da se dokaze da je no-op), pa puni `regen:all`
sa zastarjelim artefaktom traje dva puta toliko (zatvoreni krug dva puta); cisto stablo traje jedan prolaz.

## Oprez

Python mjerila (`scored-quote-audit`, `claim-modality`, `drift-adjudicate`) su deterministicka, ali je slijepa
regeneracija `scored-quote-audit.json` jednom obrisala cetiri stvarna nalaza. Nakon `regen:all` bez `--fast`
procitaj diff tih datoteka prije commita. `corpus-stats.json` nije u popisu: trazi privatni `korpus.db` kojeg nema u CI-u.
