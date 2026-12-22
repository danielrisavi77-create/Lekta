/**
 * Gard objave jednim gumbom (.github/workflows/release.yml, odluka vlasnika 2026-10-08).
 *
 * Workflow vrijedi samo dok cuva cetiri tvrdnje (uz to: commit na masteru provjeravaju git i ljuska
 * prije ijednog koda iz checkouta), i svaka je ovdje presuda nad PARSIRANIM YAML-om:
 *   1. pokrece ga samo covjek (`workflow_dispatch`), nikad push, PR ni raspored;
 *   2. produkcija ide tek iza zelenog staginga i iza GitHub environmenta `production` (odobrenje);
 *   3. u svakoj okolini redoslijed je ulazi, build, migracije (citanje), upload klijenta (neobjavljen),
 *      Edge, provjera nacina naplate, objava klijenta, strogi smoke, pa klijent nikad ne ode van bez funkcija s kojima dijeli
 *      ugovor o privoli, a pad uploada ne ostavlja nove funkcije uz stari klijent. Pad izmedju Edgea i
 *      objave vraca funkcije na commit zivog klijenta (release-edge-rollback). Pokrece samo vlasnik;
 *   4. produkcijski build trazi tvrdi dokaz izdanja; migracije (`supabase db push`) workflow primjenjuje
 *      SAMO na staging (odluka vlasnika 2026-10-08), poslije builda i prije provjere migracija i Edgea.
 *      Tvrdi dokaz vrijedi samo ako se dist koji se ucitava doista provjerava: build je cijeli lanac (bez
 *      `--skip-verify`), bez zaobilaska pada, a upload ne gradi ponovno (`--no-build`). Netlify za takav
 *      upload sam postavi oznaku konteksta `deploy-preview`, jer nije `--prod`; ona je naljepnica, a
 *      `[context.*]` iz netlify.toml vrijedi samo kad gradi Netlify, sto ovdje nije slucaj;
 *   5. zadani popis funkcija nosi sve obvezne, a deploy ne dira `verify_jwt` (dolazi iz config.toml).
 *      Prije db push Katedrine verzije samo u bazi dobivaju privremeni placeholder
 *      (scripts/release-staging-history.mjs). Produkcijske migracije ostaju vlasnikov rucni korak.
 *
 * Baseline je u tests/release-workflow.test.ts, mutacije u tests/gate-mutations-release.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

import { CONTRACT_FUNCTIONS, RULES_FUNCTION } from '../../scripts/release-inputs.mjs';

export const RELEASE_WORKFLOW_PATH = join(import.meta.dirname, '..', '..', '.github', 'workflows', 'release.yml');

interface Step { name?: string; id?: string; if?: string; run?: string; uses?: string; env?: Record<string, unknown>; 'continue-on-error'?: unknown }
interface Job { needs?: string | string[]; if?: string; environment?: string | { name?: string }; steps?: Step[] }
interface Workflow { on?: unknown; jobs?: Record<string, Job> }

const BILLING_RUN = 'node scripts/check-billing-mode.mjs --dist dist --functions "https://$PROJECT_REF.supabase.co/functions/v1"';

/** Faze objave redom kojim moraju doci; svaka se prepoznaje po naredbi, ne po imenu koraka. */
const PHASES: { id: string; test: (run: string) => boolean }[] = [
  { id: 'master', test: (r) => /\bgit merge-base --is-ancestor "\$RELEASE_SHA" origin\/master\b/.test(r) },
  { id: 'ulazi', test: (r) => /\bnode scripts\/release-inputs\.mjs\b/.test(r) },
  { id: 'cli', test: (r) => /\bnetlify-cli@[\d.]+ --version\b/.test(r) },
  { id: 'build', test: (r) => /\bnode scripts\/build-production\.mjs\b/.test(r) },
  { id: 'migracije', test: (r) => /\bnode scripts\/release-migration-check\.mjs\b/.test(r) },
  { id: 'upload', test: (r) => /\bnetlify-cli@[\d.]+ deploy\b/.test(r) && !/--prod\b/.test(r) },
  { id: 'edge', test: (r) => /\bsupabase functions deploy\b/.test(r) },
  { id: 'naplata', test: (r) => r.trim().replace(/\s+/g, ' ') === BILLING_RUN },
  { id: 'objava', test: (r) => /\bnetlify-cli@[\d.]+ api restoreSiteDeploy\b/.test(r) },
  { id: 'smoke', test: (r) => /\bscripts\/post-deploy-smoke\.mjs\b/.test(r) && /--strict-commit\b/.test(r) },
];

const OWNER_ONLY = "github.actor == 'danielrisavi77-create' && github.triggering_actor == 'danielrisavi77-create'";
const FORBIDDEN_RUN = /\bnetlify-cli@[\d.]+ deploy\b[^\n]*--prod\b|\bsupabase\s+(?:db\s+reset|migration\s+(?:up|repair))\b|\bsecrets\s+set\b/;
const DB_PUSH = /\bsupabase\s+db\s+push\b/;
const ROLLBACK = /\bnode scripts\/release-edge-rollback\.mjs\b/;
const ROLLBACK_IF = "(failure() || cancelled()) && steps.edge.outcome != 'skipped' && steps.objava.outcome != 'success'";
const HISTORY = /\bnode scripts\/release-staging-history\.mjs\b/;

const BUILD_RUN = 'node scripts/build-production.mjs';
const EDGE_RUN = 'npx supabase functions deploy $RELEASE_FUNCTIONS --project-ref "$PROJECT_REF" --use-api';

function envName(job: Job): string | undefined {
  return typeof job.environment === 'string' ? job.environment : job.environment?.name;
}

function triggers(on: unknown): string[] {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.map(String);
  return on && typeof on === 'object' ? Object.keys(on) : [];
}

function jobProblems(name: string, job: Job | undefined, expectedEnv: string): string[] {
  if (!job) return [`job ${name} ne postoji`];
  const out: string[] = [];
  if (envName(job) !== expectedEnv) out.push(`job ${name} nije u environmentu ${expectedEnv}`);
  if (job.if !== OWNER_ONLY) out.push(`job ${name} ne ogranicava pokretaca na vlasnika`);
  const steps = job.steps ?? [];
  const runs = steps.map((s) => s.run ?? '');
  const positions = PHASES.map((p) => runs.findIndex((r) => p.test(r)));
  const at = (id: string) => positions[PHASES.findIndex((p) => p.id === id)];
  // Provjera mastera prethodi svakom koraku koji izvrsava kod iz checkouta (run ili lokalna akcija).
  const firstCode = steps.findIndex((st) => st.run !== undefined || (st.uses ?? '').startsWith('./'));
  if (at('master') >= 0 && firstCode >= 0 && firstCode < at('master')) {
    out.push(`job ${name}: kod iz checkouta se izvrsava prije provjere mastera`);
  }
  const cli = steps[at('cli')];
  if (cli && cli.env !== undefined) out.push(`job ${name}: instalacija Netlify CLI-ja ima env (tajne ne smiju biti uz instalaciju)`);
  PHASES.forEach((p, i) => { if (positions[i] < 0) out.push(`job ${name} nema korak faze ${p.id}`); });
  for (let i = 1; i < PHASES.length; i += 1) {
    if (positions[i] >= 0 && positions[i - 1] >= 0 && positions[i] < positions[i - 1]) {
      out.push(`job ${name}: faza ${PHASES[i].id} dolazi prije faze ${PHASES[i - 1].id}`);
    }
  }
  // Povrat funkcija: pad izmedju Edge deploya i objave klijenta vraca funkcije na zivi klijent.
  const rb = runs.findIndex((r) => ROLLBACK.test(r));
  if (rb < 0 || rb < at('objava') || steps[rb].if !== ROLLBACK_IF
    || steps[at('edge')]?.id !== 'edge' || steps[at('objava')]?.id !== 'objava') {
    out.push(`job ${name} nema povrat Edge funkcija nakon pada (id edge i objava, uvjet ${ROLLBACK_IF})`);
  }
  const build = steps[at('build')];
  if (build && (build.run?.trim() !== BUILD_RUN || build.if !== undefined || build['continue-on-error'] !== undefined)) {
    out.push(`job ${name}: build nije cijeli lanac s provjerom dist/ (${BUILD_RUN}, bez uvjeta i continue-on-error)`);
  }
  const billing = steps[at('naplata')];
  if (billing && (billing.if !== undefined || billing['continue-on-error'] !== undefined)) {
    out.push(`job ${name}: provjera nacina naplate ima uvjet ili continue-on-error, pa ne zaustavlja objavu`);
  }
  const upload = runs[at('upload')];
  if (upload !== undefined && !/ deploy --dir dist --no-build /.test(upload)) out.push(`job ${name}: upload ne salje provjereni dist (--dir dist --no-build)`);
  const edge = runs[at('edge')];
  if (edge !== undefined && edge.trim() !== EDGE_RUN) out.push(`job ${name}: deploy funkcija nije "${EDGE_RUN}"`);
  runs.forEach((r) => { if (FORBIDDEN_RUN.test(r)) out.push(`job ${name} mijenja bazu ili tajne: "${r.trim()}"`); });
  const pushes = runs.map((r, i) => (DB_PUSH.test(r) ? i : -1)).filter((i) => i >= 0);
  if (name !== 'staging') {
    for (const i of pushes) out.push(`job ${name} primjenjuje migracije: "${runs[i].trim()}"`);
  } else {
    if (pushes.length === 0) out.push('job staging ne primjenjuje migracije (db push)');
    for (const i of pushes) {
      if (i < at('build') || (at('migracije') >= 0 && i > at('migracije'))) out.push('job staging: db push nije izmedju builda i provjere migracija');
      // Bez uskladjivanja Katedrine povijesti db push pada, a CLI predlaze `migration repair` koji brise tudje retke.
      const hist = runs[i].search(HISTORY);
      if (hist < 0 || hist > runs[i].search(DB_PUSH)) out.push('job staging: db push bez prethodnog release-staging-history');
    }
  }
  return out;
}

function buildProof(job: Job | undefined): string | undefined {
  const build = PHASES.find((p) => p.id === 'build')!;
  const step = (job?.steps ?? []).find((s) => build.test(s.run ?? ''));
  const v = step?.env?.LEKTA_REQUIRE_RELEASE_PROOF;
  return v === undefined ? undefined : String(v);
}

/** Problemi workflowa objave; prazan popis znaci da cuva sve cetiri tvrdnje. */
export function releaseWorkflowProblems(text: string = readFileSync(RELEASE_WORKFLOW_PATH, 'utf8')): string[] {
  const wf = parse(text) as Workflow;
  const out: string[] = [];
  const on = triggers(wf.on);
  if (on.length !== 1 || on[0] !== 'workflow_dispatch') out.push(`okidaci nisu samo workflow_dispatch: ${on.join(', ')}`);
  const inputs = (wf.on as { workflow_dispatch?: { inputs?: Record<string, { default?: string }> } } | undefined)?.workflow_dispatch?.inputs;
  const defaults = (inputs?.functions?.default ?? '').split(/\s+/);
  const missing = [...CONTRACT_FUNCTIONS, RULES_FUNCTION].filter((fn) => !defaults.includes(fn));
  if (missing.length > 0) out.push(`zadani popis funkcija ne nosi: ${missing.join(', ')}`);
  if (/LEKTA_PROOF_MAX_AGE_DAYS/.test(text)) out.push('workflow mijenja dopustenu starost dokaza izdanja');
  const jobs = wf.jobs ?? {};
  const extra = Object.keys(jobs).filter((j) => j !== 'staging' && j !== 'production');
  if (extra.length > 0) out.push(`neocekivani jobovi: ${extra.join(', ')}`);
  out.push(...jobProblems('staging', jobs.staging, 'staging'));
  out.push(...jobProblems('production', jobs.production, 'production'));
  const needs = jobs.production?.needs;
  const needList = Array.isArray(needs) ? needs : needs ? [needs] : [];
  if (!needList.includes('staging')) out.push('job production ne ceka zeleni staging');
  if (buildProof(jobs.production) !== '1') out.push('produkcijski build ne trazi tvrdi dokaz izdanja (LEKTA_REQUIRE_RELEASE_PROOF=1)');
  return out;
}
