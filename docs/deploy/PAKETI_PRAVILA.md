# Paketi pravila uz izdanje (L3, DAN-1630)

Lekta uz svaku oznaku izdanja `vX.Y.Z` objavljuje paket pravila po profilu. Institution_server
(Ductura D3) ga cita iz izdanja umjesto da pakete vadi iz Lektina repoa.

## Sto se objavljuje

Asseti GitHub releasea oznake (`.github/workflows/release-tag.yml`, korak "Paketi pravila uz izdanje"):

- `paketi.tar.gz`: mapa `paketi/` s jednim JSON-om po profilu (`<profil>.json`) i podmapama
  `naslovnice/`, `izjave/` i `citati/`;
- `paketi.tar.gz.sha256`: SHA-256 arhive;
- `manifest.json`: verzija, puni commit, broj datoteka po vrsti, SHA-256 svake datoteke i profili
  bez paketa (s razlogom).

Arhiva je deterministicka (sortirana, bez vremena i vlasnika, `gzip -n`): isti commit daje isti SHA-256.

## Sadrzaj paketa

Isti format kao dosadasnji Ducturin izvadak (`Institution_server/scripts/lekta-izvadak.ts`,
`lekta-naslovnice.ts`, `lekta-izjave.ts`). Profilni paket nosi `packageVersion` (verzija oznake),
`lektaCommit`, fakultet, profil, status profila, id naslovnice i izjave, izvore s putanjom i SHA-256
te pravila. Pravila se citaju iz `ruleEntries` draftova, nikad iz agregata `rules`; sadrzaj pravila
se ne mijenja. U paket ne ulazi sadrzaj izvornih dokumenata, samo putanja i SHA-256.

Na pinu `272ea0f90c42` generator daje istih 769 JSON-a kao `server/domain/lekta/paketi/`
(482 profila, 198 naslovnica, 18 izjava, 71 citatni stil), provjereno dubokom usporedbom 19. 12. 2026.

## Generator i gard

- Generator: `node scripts/rule-packages.mjs --out <dir> --commit <sha> --version <x.y.z> [--lekta <dir>]`.
  Bez mreze, deterministicki.
- Paketi se ne commitaju u repo (odluka vlasnika 19. 12. 2026.).
- Test zanosenja: `tests/l3-rule-packages.test.ts` (gard `tests/helpers/rule-packages.ts`). Nad
  trenutnim stablom trazi paket za svaki profil s draftom, pravila tocno iz `ruleEntries`, SHA-256
  izvora jednak stvarnoj datoteci, manifest uskladen s izlazom i dva bajt-identicna prolaza.
- Gard workflowa: `tests/helpers/release-tag-workflow.ts` trazi da se paketi grade nad oznacenim
  commitom i uploadaju nakon stvaranja releasea, samo kad plan da tag (mutacije u
  `tests/gate-mutations-release-tag.test.ts`).
