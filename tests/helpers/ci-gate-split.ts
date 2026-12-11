// DAN-80: vitest je izdvojen iz `build-gate` u shardove. Ova provjera cuva da podjela ne izgubi
// nijedan korak gatea. Cista funkcija nad tekstom, da je mutacije mogu obarati izravno.
import { parse } from 'yaml';

interface Step { name?: string; run?: string; uses?: string }
interface Job {
  if?: string;
  needs?: string | string[];
  strategy?: { matrix?: { node?: number[] | string; shard?: number[] } };
  steps?: Step[];
}

/** Poslovi koje obvezni `check` agregat mora traziti zelene; drugi skup je greska u oba smjera. */
export const CHECK_NEEDS = ['changes', 'build-gate', 'dist-gate', 'vitest-gate', 'ux-gate', 'closed-loop', 'regen-check'];

/** Uvjet kojim `ux-shard` i `closed-loop` smiju biti preskoceni: samo izricit `app == 'false'`. */
export const APP_SKIP_IF = "needs.changes.outputs.app != 'false'";

const PR_UVJET = '[ "$EVENT" = "pull_request" ]';

/** Retci skripte bez praznih i komentara, trimani. */
function lines(run: string): string[] {
  return run.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

/**
 * Preskok je dopusten samo u tocno ovom bloku: pull_request + app=false (+ `changes` uspio za ux-gate);
 * u svakom drugom slucaju vrijedi `success`. Nijedan drugi redak ne smije spominjati `skipped`.
 */
function skipBlockProblems(run: string, ime: string, varName: string, uvjeti: string[]): string[] {
  const l = lines(run);
  const ocekivano = [
    `if ${uvjeti.join(' && ')}; then`,
    `test "$${varName}" = "skipped"`,
    'else',
    `test "$${varName}" = "success"`,
    'fi',
  ];
  const out: string[] = [];
  const i = l.indexOf(ocekivano[0]);
  const blokOk = i >= 0 && ocekivano.every((r, k) => l[i + k] === r);
  if (!blokOk) out.push(`${ime}: preskok nije ogranicen na pull_request + app == 'false'`);
  if (l.filter((r) => r.includes('skipped')).length !== 1) {
    out.push(`${ime}: skipped se prihvaca izvan ogradjenog bloka`);
  }
  return out;
}

function envJe(env: Record<string, string> | undefined, kljuc: string, izraz: string): boolean {
  return (env?.[kljuc] ?? '').replace(/\s+/g, '') === izraz;
}

function stepEnv(job: Job | undefined): Record<string, string> | undefined {
  const step = (job?.steps ?? []).find((s) => s.run);
  return (step as { env?: Record<string, string> } | undefined)?.env;
}

/** Matrica Node verzija za vitest-shard: izraz ili obican popis; vraca verzije po vrsti dogadjaja. */
function vitestNodeSkupovi(node: number[] | string | undefined): { pr: number[]; ostalo: number[] } | null {
  if (Array.isArray(node)) return { pr: node, ostalo: node };
  const m = /^\$\{\{\s*fromJSON\(github\.event_name == 'pull_request' && '(\[[^']*\])' \|\| '(\[[^']*\])'\)\s*\}\}$/.exec(node ?? '');
  if (!m) return null;
  return { pr: JSON.parse(m[1]) as number[], ostalo: JSON.parse(m[2]) as number[] };
}

export function findGateSplitProblems(pkgScripts: Record<string, string>, checkYml: string): string[] {
  const problems: string[] = [];
  const inner = pkgScripts['check:inner'] ?? '';
  const staticInner = pkgScripts['check:static:inner'] ?? '';
  if (!inner.includes(' && vitest run')) problems.push('check:inner nema korak vitest run');
  if (staticInner !== inner.replace(' && vitest run', '')) {
    problems.push('check:static:inner nije check:inner bez vitest run (lanci su se razisli)');
  }
  if (/vitest run/.test(staticInner)) problems.push('check:static:inner sadrzi vitest');
  if (pkgScripts['check:static'] !== 'node scripts/with-gate-lock.mjs check-static -- npm run check:static:inner') {
    problems.push('check:static ne ide kroz with-gate-lock');
  }

  const jobs = (parse(checkYml) as { jobs?: Record<string, Job> }).jobs ?? {};
  const buildGate = jobs['build-gate'];
  const runs = (buildGate?.steps ?? []).map((s) => s.run ?? '');
  if (!runs.includes('npm run check:static')) problems.push('build-gate ne pokrece npm run check:static');
  if (runs.includes('npm run check')) problems.push('build-gate jos pokrece puni npm run check (dupli vitest)');

  const shard = jobs['vitest-shard'];
  const nodeSkupovi = vitestNodeSkupovi(shard?.strategy?.matrix?.node);
  const shards = shard?.strategy?.matrix?.shard ?? [];
  // Brzi PR gate: na PR-u samo Node 24; push na master, merge_group i workflow_dispatch drze Node 20 i 24.
  if (!nodeSkupovi) problems.push('vitest-shard: matrica node nije u dopustenom obliku (PR [24], ostalo [20, 24])');
  else {
    if (!nodeSkupovi.ostalo.includes(20) || !nodeSkupovi.ostalo.includes(24)) {
      problems.push('vitest-shard ne pokriva Node 20 i 24');
    }
    if (!nodeSkupovi.pr.includes(24)) problems.push('vitest-shard na PR-u ne pokriva Node 24');
  }
  if (shards.length < 2) problems.push('vitest-shard nema vise shardova');
  const expected = Array.from({ length: shards.length }, (_, i) => i + 1);
  if (JSON.stringify(shards) !== JSON.stringify(expected)) problems.push('shardovi nisu 1..N bez rupa');
  const shardRun = (shard?.steps ?? []).map((s) => s.run ?? '').join('\n');
  if (!shardRun.includes(`--shard=\${{ matrix.shard }}/${shards.length}`)) {
    problems.push('nazivnik --shard=i/N ne odgovara broju shardova u matrici');
  }
  if (shard?.if) problems.push('vitest-shard ima if uvjet (mora raditi i na push i na merge_group)');

  const gate = jobs['vitest-gate'];
  if (!gate) problems.push('nema vitest-gate agregata');
  else {
    if (gate.if !== 'always()') problems.push('vitest-gate nema if: always() (preskocen shard bi prosao)');
    const needs = Array.isArray(gate.needs) ? gate.needs : [gate.needs];
    if (!needs.includes('vitest-shard')) problems.push('vitest-gate ne ovisi o vitest-shard');
    const gateRun = (gate.steps ?? []).map((s) => s.run ?? '').join('\n');
    if (!/test "\$SHARD_RESULT" = "success"/.test(gateRun)) problems.push('vitest-gate ne trazi rezultat success');
  }

  // UX Playwright (2026-11-29): isti obrazac shard + agregat; obvezna provjera je `ux-gate`.
  const uxShard = jobs['ux-shard'];
  const uxShards = uxShard?.strategy?.matrix?.shard ?? [];
  if (uxShards.length < 2) problems.push('ux-shard nema vise shardova');
  const uxRun = (uxShard?.steps ?? []).map((s) => s.run ?? '').join('\n');
  if (!uxRun.includes(`npm run test:ux -- --shard=\${{ matrix.shard }}/${uxShards.length}`)) {
    problems.push('ux-shard: nazivnik --shard=i/N ne odgovara broju shardova u matrici');
  }
  if (uxShard?.if !== APP_SKIP_IF) problems.push(`ux-shard: if mora biti tocno "${APP_SKIP_IF}" (preskok samo na app == 'false')`);
  if (!([uxShard?.needs].flat() as unknown[]).includes('changes')) problems.push('ux-shard ne ovisi o changes');
  const uxGate = jobs['ux-gate'];
  if (!uxGate) problems.push('nema ux-gate agregata');
  else {
    if (uxGate.if !== 'always()') problems.push('ux-gate nema if: always() (preskocen shard bi prosao)');
    const needs = Array.isArray(uxGate.needs) ? uxGate.needs : [uxGate.needs];
    if (!needs.includes('ux-shard')) problems.push('ux-gate ne ovisi o ux-shard');
    if (!needs.includes('changes')) problems.push('ux-gate ne ovisi o changes');
    const gateRun = (uxGate.steps ?? []).map((s) => s.run ?? '').join('\n');
    if (!/test "\$SHARD_RESULT" = "success"/.test(gateRun)) problems.push('ux-gate ne trazi rezultat success');
    problems.push(...skipBlockProblems(gateRun, 'ux-gate', 'SHARD_RESULT', [PR_UVJET, '[ "$CHANGES_RESULT" = "success" ]', '[ "$APP" = "false" ]']));
    const e = stepEnv(uxGate);
    if (!envJe(e, 'SHARD_RESULT', '${{needs.ux-shard.result}}') || !envJe(e, 'CHANGES_RESULT', '${{needs.changes.result}}')
      || !envJe(e, 'APP', '${{needs.changes.outputs.app}}') || !envJe(e, 'EVENT', '${{github.event_name}}')) {
      problems.push('ux-gate: env (SHARD_RESULT, CHANGES_RESULT, APP, EVENT) ne cita prave izvore');
    }
  }

  // Obvezni kontekst `check` (2026-11-29): agregat svih poslova gatea, umjesto dupliciranog punog
  // `npm run check` u foundation-check.yml. Zatvoreni krug je sad posao ovdje, ne zaseban workflow.
  // Agregat pada kad je bilo koji posao preskocen, pa nijedan od njih ne smije imati if uvjet.
  for (const job of ['build-gate', 'dist-gate']) {
    if ((jobs[job] as Job | undefined)?.if) problems.push(`${job} ima if uvjet (check bi pao kad je preskocen)`);
  }
  const closedLoop = jobs['closed-loop'];
  if (!closedLoop) problems.push('nema closed-loop posla');
  else {
    if (closedLoop.if !== APP_SKIP_IF) problems.push(`closed-loop: if mora biti tocno "${APP_SKIP_IF}" (preskok samo na app == 'false')`);
    if (!([closedLoop.needs].flat() as unknown[]).includes('changes')) problems.push('closed-loop ne ovisi o changes');
    if (!(closedLoop.steps ?? []).some((s) => s.run === 'npm run test:slow')) {
      problems.push('closed-loop ne pokrece npm run test:slow');
    }
  }
  // Rani posao svjezine pecenih artefakata (2026-12-09): `regen:all --check` mora stvarno provjeravati.
  const regenCheck = jobs['regen-check'];
  if (!regenCheck) problems.push('nema regen-check posla');
  else {
    if (regenCheck.if) problems.push('regen-check ima if uvjet (mora raditi na svakom PR-u)');
    if (!(regenCheck.steps ?? []).some((s) => s.run === 'node scripts/regen-all.mjs --check --fast')) {
      problems.push('regen-check ne pokrece regen-all --check --fast');
    }
  }
  // Posao `changes`: na ne-PR dogadajima app=true, na gresci app=true, `pull-requests: read` samo ovdje.
  const changes = jobs['changes'] as (Job & { permissions?: Record<string, string>; outputs?: Record<string, string> }) | undefined;
  if (!changes) problems.push('nema changes posla');
  else {
    if (changes.if) problems.push('changes ima if uvjet (mora raditi na svakom dogadjaju)');
    if (changes.outputs?.app !== '${{ steps.klasifikacija.outputs.app }}') problems.push('changes ne izlaze app iz klasifikacije');
    if (JSON.stringify(changes.permissions) !== JSON.stringify({ contents: 'read', 'pull-requests': 'read' })) {
      problems.push('changes: dozvole moraju biti contents read + pull-requests read');
    }
    const run = (changes.steps ?? []).map((st) => st.run ?? '').join('\n');
    if (!/if \[ "\$EVENT" != "pull_request" \]; then\s+echo "app=true" >> "\$GITHUB_OUTPUT"/.test(run)) {
      problems.push('changes: izvan pull_requesta ne daje app=true');
    }
    if (!/\[ -z "\$files" \]; then\s+echo "app=true"/.test(run)) problems.push('changes: greska ili prazan popis ne daje app=true (fail safe)');
    if (!run.includes("grep -Evq '^(docs/|supabase/|\\.claude/|tests/|[^/]*\\.md$)'")) {
      problems.push('changes: datoteka izvan sigurnog popisa ne daje app=true');
    }
    for (const putanja of ['src/', 'data/', 'public/', 'tests/ux/', 'tests/repair', 'tests/fixtures/', 'scripts/', '\\.github/', 'package-lock\\.json', 'index\\.html', 'vite', 'vitest', 'playwright']) {
      if (!run.includes(putanja)) problems.push(`changes: putanja ${putanja} nije medju aplikacijskima`);
    }
  }
  for (const [ime, job] of Object.entries(jobs)) {
    if (ime !== 'changes' && (job as { permissions?: unknown }).permissions) problems.push(`${ime} ima vlastite dozvole (samo changes smije imati pull-requests read)`);
  }
  const check = jobs['check'];
  if (!check) problems.push('nema check agregata');
  else {
    if (check.if !== 'always()') problems.push('check nema if: always() (preskocen posao bi prosao)');
    const needs = (Array.isArray(check.needs) ? check.needs : [check.needs]).filter(Boolean) as string[];
    for (const job of CHECK_NEEDS) {
      if (!needs.includes(job)) problems.push(`check ne ovisi o ${job}`);
    }
    for (const job of needs) {
      if (!CHECK_NEEDS.includes(job)) problems.push(`check ovisi o neocekivanom poslu ${job}`);
    }
    const step = (check.steps ?? []).find((s) => s.run);
    const env = (step as { env?: Record<string, string> } | undefined)?.env ?? {};
    const run = step?.run ?? '';
    problems.push(...skipBlockProblems(run, 'check (closed-loop)', 'CLOSED_LOOP', [PR_UVJET, '[ "$APP" = "false" ]']));
    if (!envJe(env, 'APP', '${{needs.changes.outputs.app}}') || !envJe(env, 'EVENT', '${{github.event_name}}')) {
      problems.push('check: env (APP, EVENT) ne cita prave izvore');
    }
    for (const job of needs) {
      const name = Object.keys(env).find((k) => env[k].replace(/\s+/g, '') === `${'$'}{{needs.${job}.result}}`);
      if (!name || !run.split('\n').some((l) => l.trim() === `test "${'$'}${name}" = "success"`)) {
        problems.push(`check ne trazi success za ${job}`);
      }
    }
  }
  return problems;
}
