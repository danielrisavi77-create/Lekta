# AGENTS.md - Lekta

Kratka mapa za ne-Claude agente (Codex, Grok). Kanonska pravila su u `CLAUDE.md`; ovdje je
samo sazetak koji mora vrijediti i bez njega. Detaljna pravila citaj samo kad su relevantna.

## Izvori po potrebi

- Kanon: `CLAUDE.md` (gate, git, ovlasti, paralelni rad i izbor modela).
- Multi-provider routing, billing, context i usage: `docs/agents/ORCHESTRATION.md`.
- Projektne invarijante i povijesni razlozi: `docs/agents/PROJECT_RULES.md` (samo relevantni odjeljci).
- Status zadataka: Linear (projekt Lekta); `docs/agents/tasks.json` je snimak koji PR zadatka ne dira.
- Domene: `src/repair/CLAUDE.md`, `src/citations/CLAUDE.md`, `src/docx/CLAUDE.md`,
  `supabase/CLAUDE.md`, `scripts/autonomy/CLAUDE.md`, `data/profiles/CLAUDE.md`, `tests/CLAUDE.md`.
- Operativne naredbe: `docs/agents/README.md`.

## Granica proizvoda

Lekta lokalno analizira akademske DOCX dokumente prema verificiranim pravilima i deterministicki
popravlja formu. Nikad ne generira, prepravlja ni ocjenjuje sadrzaj; repair nema model.

## Gate

1. Dok radis: pogodeni testovi kroz `node scripts/with-gate-lock.mjs ciljano -- npx vitest related <datoteke> --run`.
2. Prije commita: `npm run orphan-scan` i ciljani testovi dirnutih domena (tsc kad je dirnut tip).
3. Prije spajanja: obvezne CI provjere zelene na zadnjem commitu PR-a.

Zeleni izlaz bez retka `Test Files` nije dokaz. Modelova tvrdnja da je test prosao nije dokaz.
Domenski golden, mutation, strict-open i Word gateovi vrijede kad ih scoped pravila traze.

## Git i izolacija

- Jedan pisac po radnom stablu, vlastiti worktree ili klon na feature grani.
- Commit samo `git commit --only <putanje>`; nikad `git add -A`, `git add .` ni `--amend`.
- Migracije samo `supabase db push`, nikad MCP `apply_migration`.
- Modelski uspjeh ne mijenja red zadataka, ne spaja i ne objavljuje.

## Kljucne invarijante

- Privatni i sigurnosno osjetljivi podaci ne idu u javni bundle.
- Ne izmisljaj fakultetska pravila, citate, stranice izvora, produkcijsko stanje ni rezultate testova.
- Novi gard bez negativne kontrole nije dokaz. Nedostupan servis daje unknown/blocked, nikad lazni pass.

## AI orchestration

Jedan provider je primarni; drugi se ukljucuje samo za savjetodavni pregled, autorizirani fallback
ili izricit zahtjev. Pregled drugog providera nije obvezan (odluka vlasnika 2026-11-21).

SuperGrok se koristi kroz `grok login` u subscription profilu. `XAI_API_KEY` je u tom profilu
zabranjen jer bi prebacio Grok na API naplatu; isto vrijedi za API credentiale drugih providera.

## Ovlasti i zavrsna provjera

Nalog daje vlasnik ili aktivni koordinator iz `docs/agents/README.md`; popis radnji koje odobrava
samo vlasnik je u `CLAUDE.md` ("Ovlasti"). Na kraju navedi HEAD i base, pokrenute naredbe sa
svjezim rezultatima i neizvedene provjere; neizveden obvezni gate znaci neprovjereno, ne zeleno.
