// DAN-80: vitest je izdvojen iz `build-gate` u shardove. Ova provjera cuva da podjela ne izgubi
// nijedan korak gatea. Cista funkcija nad tekstom, da je mutacije mogu obarati izravno.
import { parse } from 'yaml';

interface Step { name?: string; run?: string; uses?: string }
interface Job {
  if?: string;
  needs?: string | string[];
  strategy?: { matrix?: { node?: number[]; shard?: number[] } };
  steps?: Step[];
}

/** Poslovi koje obvezni `check` agregat mora traziti zelene; drugi skup je greska u oba smjera. */
export const CHECK_NEEDS = ['build-gate', 'dist-gate', 'vitest-gate', 'ux-gate', 'closed-loop', 'regen-check'];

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
  const node = shard?.strategy?.matrix?.node ?? [];
  const shards = shard?.strategy?.matrix?.shard ?? [];
  if (!node.includes(20) || !node.includes(24)) problems.push('vitest-shard ne pokriva Node 20 i 24');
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
  if (uxShard?.if) problems.push('ux-shard ima if uvjet (mora raditi i na push i na merge_group)');
  const uxGate = jobs['ux-gate'];
  if (!uxGate) problems.push('nema ux-gate agregata');
  else {
    if (uxGate.if !== 'always()') problems.push('ux-gate nema if: always() (preskocen shard bi prosao)');
    const needs = Array.isArray(uxGate.needs) ? uxGate.needs : [uxGate.needs];
    if (!needs.includes('ux-shard')) problems.push('ux-gate ne ovisi o ux-shard');
    const gateRun = (uxGate.steps ?? []).map((s) => s.run ?? '').join('\n');
    if (!/test "\$SHARD_RESULT" = "success"/.test(gateRun)) problems.push('ux-gate ne trazi rezultat success');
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
    if (closedLoop.if) problems.push('closed-loop ima if uvjet (mora raditi na svakom PR-u)');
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
    for (const job of needs) {
      const name = Object.keys(env).find((k) => env[k].replace(/\s+/g, '') === `${'$'}{{needs.${job}.result}}`);
      if (!name || !run.split('\n').some((l) => l.trim() === `test "${'$'}${name}" = "success"`)) {
        problems.push(`check ne trazi success za ${job}`);
      }
    }
  }
  return problems;
}
