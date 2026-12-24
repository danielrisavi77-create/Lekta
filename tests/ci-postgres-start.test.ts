// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { parse } from 'yaml';
import { afterAll, describe, expect, it } from 'vitest';

// Pokretanje baze za db-smoke s dva izvora slike, dokazano laznim `docker` na PATH-u.

const root = join(import.meta.dirname, '..');
const skripta = readFileSync(join(root, 'scripts', 'ci-postgres-start.sh'), 'utf8').replace(/\r/g, '');
const ECR = 'public.ecr.aws/docker/library/postgres:16';
const HUB = 'docker.io/library/postgres:16';
const dir = mkdtempSync(join(tmpdir(), 'lekta-pg-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// PADA: izvori ciji `docker pull` ne uspijeva. SPREMNA=0: pg_isready nikad ne uspije.
const LAZNI_DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$DNEVNIK"
case "$1" in
  pull) [[ " $PADA " != *" $2 "* ]] ;;
  exec) [[ $SPREMNA == 1 ]] ;;
esac
`;

function pokreni(pada: string[], spremna = true, izvornik = skripta) {
  const docker = join(dir, 'docker');
  writeFileSync(docker, LAZNI_DOCKER);
  chmodSync(docker, 0o755);
  writeFileSync(join(dir, 'start.sh'), izvornik);
  const dnevnik = join(dir, 'pozivi.log');
  rmSync(dnevnik, { force: true });
  const r = spawnSync('bash', [join(dir, 'start.sh')], {
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      DNEVNIK: dnevnik,
      PADA: pada.join(' '),
      SPREMNA: spremna ? '1' : '0',
      PG_PULL_RAZMAK: '0',
      PG_SPREMNOST_PROVJERE: '3',
      PG_SPREMNOST_PAUZA: '0',
    },
  });
  const pozivi = existsSync(dnevnik) ? readFileSync(dnevnik, 'utf8').trim().split(/\r?\n/) : [];
  return { status: r.status, stderr: r.stderr, pozivi };
}

// Na Windowsu lazni `docker` bez nastavka i POSIX PATH nisu pouzdani; CI ovo mjeri na Linuxu.
describe.skipIf(process.platform === 'win32')('scripts/ci-postgres-start.sh', () => {
  it('kad ECR padne, uzima istu sliku s Docker Huba i pokrece je samo na 127.0.0.1', () => {
    const r = pokreni([ECR]);
    expect(r.status).toBe(0);
    expect(r.pozivi.slice(0, 2)).toEqual([`pull ${ECR}`, `pull ${HUB}`]);
    const run = r.pozivi.find((p) => p.startsWith('run '));
    expect(run).toContain('-e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:5432:5432');
    expect(run?.endsWith(` ${HUB}`)).toBe(true);
  });

  it('oba izvora padaju: izlaz razlicit od nule nakon tri kruga, bez pokretanja', () => {
    const r = pokreni([ECR, HUB]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('nije dohvacena ni s jednog izvora');
    expect(r.pozivi).toHaveLength(6);
    expect(r.pozivi.every((p) => p.startsWith('pull '))).toBe(true);
  });

  it('baza nikad spremna: izlaz razlicit od nule', () => {
    const r = pokreni([], false);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('nije spreman nakon 3 provjera');
  });

  it('negativna kontrola: bez rezervnog izvora pad ECR-a rusi posao', () => {
    const mutant = skripta.replace(` ${HUB})`, ')');
    expect(mutant).not.toBe(skripta);
    expect(pokreni([ECR], true, mutant).status).toBe(1);
  });
});

describe('db-smoke.yml', () => {
  it('pokrece bazu skriptom prije prvog psql koraka, bez services i continue-on-error', () => {
    const raw = readFileSync(join(root, '.github', 'workflows', 'db-smoke.yml'), 'utf8').replace(/\r/g, '');
    const posao = (parse(raw) as { jobs: Record<string, { services?: unknown; steps: { run?: string }[] }> }).jobs['db-smoke'];
    const runovi = posao.steps.map((s) => s.run ?? '');
    const start = runovi.indexOf('bash scripts/ci-postgres-start.sh');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(start).toBeLessThan(runovi.findIndex((r) => /psql|mutation-check/.test(r)));
    expect(posao.services).toBeUndefined();
    expect(raw).not.toContain('continue-on-error');
  });
});
