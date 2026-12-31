/**
 * L4 (DAN-1627): izgradnja i render `docs/STANJE.md`. CLI je scripts/stanje.mts, test svjezine
 * tests/release-tag.test.ts; logika je ovdje da je oba dijele bez kopije (isti obrazac kao
 * tests/helpers/real-corpus-backlog.ts). Opis izvora i determinizma je u scripts/stanje.mts.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allCheckIds } from '../../src/scoring/check-id-registry';
import { FIXER_IDS } from '../../src/repair/apply-fixers';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STANJE_PATH = 'docs/STANJE.md';

export interface Stanje {
  verzija: string;
  profili: { ukupno: number; jedinica: number; poStatusu: Record<string, number> };
  ustanove: number;
  provjere: number;
  fixeri: number;
}

function citajJson(rel: string): unknown {
  return JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));
}

/** Sve brojke iz izvora, bez vremena i commita. Pad citanja ili krivi oblik baca, ne vraca nulu. */
export function buildStanje(): Stanje {
  const pkg = citajJson('package.json') as { version?: unknown };
  if (typeof pkg.version !== 'string') throw new Error('package.json nema version');

  const registar = citajJson('data/profiles/verified-profiles.json');
  if (!Array.isArray(registar) || registar.length === 0) throw new Error('verified-profiles.json nije neprazan niz');
  const poStatusu: Record<string, number> = {};
  const jedinice = new Set<string>();
  for (const p of registar as Array<{ status?: unknown; unitId?: unknown }>) {
    if (typeof p.status !== 'string') throw new Error('profil bez statusa');
    poStatusu[p.status] = (poStatusu[p.status] ?? 0) + 1;
    if (typeof p.unitId === 'string') jedinice.add(p.unitId);
  }

  const siteStats = citajJson('data/coverage/site-stats.json') as { institutions?: unknown };
  if (typeof siteStats.institutions !== 'number') throw new Error('site-stats.json nema institutions');

  const provjere = new Set(allCheckIds()).size;
  if (provjere !== allCheckIds().length) throw new Error('check.id nije jedinstven');

  return {
    verzija: pkg.version,
    profili: { ukupno: registar.length, jedinica: jedinice.size, poStatusu },
    ustanove: siteStats.institutions,
    provjere,
    fixeri: FIXER_IDS.length,
  };
}

/** Markdown bez datuma; statusi abecedno, zavrsava s `\n`. */
export function renderStanje(s: Stanje): string {
  const statusi = Object.keys(s.profili.poStatusu)
    .sort((a, b) => a.localeCompare(b))
    .map((k) => `| ${k} | ${s.profili.poStatusu[k]} |`);
  return [
    '# Stanje Lekte',
    '',
    '> GENERIRANO (`npm run stanje`, scripts/stanje.mts). Ne uredjuj rucno: `tests/release-tag.test.ts`',
    '> obara build kad datoteka ne odgovara izvorima.',
    '',
    '## Verzija',
    '',
    `- package.json: \`${s.verzija}\`. Oznaku izdanja \`vX.Y.Z\` stavlja \`.github/workflows/release-tag.yml\``,
    '  na zeleni master koji mijenja jezgru ili pakete pravila; ovo je njezin pod, ne zadnji tag.',
    '',
    '## Profili',
    '',
    `- Registriranih profila: ${s.profili.ukupno} (\`data/profiles/verified-profiles.json\`).`,
    `- Jedinica s barem jednim profilom: ${s.profili.jedinica}.`,
    `- Ustanova (naslovnica, \`data/coverage/site-stats.json\`): ${s.ustanove}.`,
    '',
    '| Status | Profila |',
    '| --- | --- |',
    ...statusi,
    '',
    '## Provjere i fixeri',
    '',
    `- Provjera (jedinstveni \`check.id\`, \`src/scoring/check-id-registry.ts\`): ${s.provjere}.`,
    `- Fixera (\`FIXER_IDS\`, \`src/repair/apply-fixers.ts\`): ${s.fixeri}.`,
    '',
    '## Gate',
    '',
    '- Tri razine gatea (dok radis, prije commita, prije spajanja) propisuje `CLAUDE.md`, odjeljak',
    '  "Gate: tri razine, svaka jednom".',
    '- Oznaka izdanja ide samo na commit kojem je `check` zelen; ishod i vrijeme zadnjeg gatea su na',
    '  check-runovima commita pod zadnjim tagom, ne u ovoj datoteci (determinizam).',
    '',
  ].join('\n');
}

