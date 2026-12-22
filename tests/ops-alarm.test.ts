// @vitest-environment node
/**
 * T54: dojava vlasniku. Odluke se mjere nad slijedom krugova, a CLI sloj s laznim odredistem: nijedan
 * zahtjev ne izlazi iz testa.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import * as core from '../scripts/ops-alarm-core.mjs';
import { INCONCLUSIVE_STEP, run, telegramConfig } from '../scripts/ops-alarm.mjs';
import { alarmFloodProblems, HOUR, T0 } from './helpers/ops-alarm';

const TOKEN = `123456:${'A'.repeat(35)}`;
const OPS_TOKEN = 'o'.repeat(40);
const okOps = (over: object = {}) => ({
  clientErrors: { ok: true, lastHour: 2, hourlyBaseline: 1.5 },
  freeRepairs: { ok: true, mode: 'on', used: 10, cap: 200 },
  payments: { ok: true, byOutcome: {}, total: 0, oldestReceivedAt: null, truncated: false },
  ...over,
});
const states = (ops: unknown) => Object.fromEntries(core.opsSignals(ops).map((s) => [s.key, s.state]));

describe('T54: pragovi', () => {
  it('zdrave brojke ne dizu nista', () => {
    expect(states(okOps())).toEqual({ nadzor: 'ok', 'greske-korisnika': 'ok', 'besplatni-popravci': 'ok', naplata: 'ok' });
  });

  it.each([
    [24, 0, 'hold'], [25, 0, 'bad'], [12, 0, 'ok'], [59, 20, 'hold'], [60, 20, 'bad'], [29, 20, 'ok'],
  ])('greske: %i u satu uz prosjek %i je %s', (lastHour, hourlyBaseline, want) => {
    expect(states(okOps({ clientErrors: { ok: true, lastHour, hourlyBaseline } }))['greske-korisnika']).toBe(want);
  });

  it.each([[199, 'hold'], [200, 'bad'], [160, 'hold'], [159, 'ok']])('besplatni popravci: %i od 200 je %s', (used, want) => {
    expect(states(okOps({ freeRepairs: { ok: true, mode: 'on', used, cap: 200 } }))['besplatni-popravci']).toBe(want);
  });

  it('necitljiva brojka je kvar nadzora, nikad nula', () => {
    for (const ops of [null, undefined, {}, okOps({ clientErrors: { ok: false } }), okOps({ freeRepairs: { ok: true, mode: 'on', used: '9', cap: 1 } }), okOps({ payments: { ok: false } })]) {
      expect(states(ops).nadzor).toBe('bad');
    }
    expect(states(okOps({ clientErrors: { ok: false } }))).not.toHaveProperty('greske-korisnika');
  });
});

describe('T54: bez poplave', () => {
  it('slijed krugova daje tocno ocekivane poruke (baseline mutacija)', () => {
    expect(alarmFloodProblems(core)).toEqual([]);
  });

  it('osteceno stanje ne rusi krug', () => {
    for (const raw of ['', '{', 'null', '[]', '{"alarms":{"stranica":{"bad":"da"}}}', '{"alarms":{"__proto__":{"bad":true}}}']) {
      expect(core.parseState(raw)).toEqual({ alarms: {}, sendFailedAt: null });
    }
  });
});

describe('T54: krug s laznim odredistem', () => {
  let dir: string; let statePath: string; let sent: string[]; let requests: string[]; let logs: string[];
  let site: number | Error; let health: number | Error; let telegram: number | Error; let ops: unknown;
  let smoke: { conclusion: string; inconclusive?: boolean };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lekta-dojava-'));
    statePath = join(dir, 'stanje.json');
    sent = []; requests = []; logs = [];
    site = 200; health = 200; telegram = 200; ops = okOps(); smoke = { conclusion: 'success' };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async (input: unknown, init: RequestInit = {}) => {
    const url = String(input);
    requests.push(url);
    const fail = (v: number | Error) => { if (v instanceof Error) throw v; return v; };
    if (url.startsWith('https://api.telegram.org/')) {
      const status = fail(telegram);
      if (status === 200) sent.push(JSON.parse(String(init.body)).text);
      return json({ ok: status === 200, description: 'odgovor-telegrama' }, status);
    }
    if (url.includes('/jobs')) return json({ jobs: [{ steps: [{ name: INCONCLUSIVE_STEP, conclusion: smoke.inconclusive ? 'success' : 'skipped' }] }] });
    if (url.startsWith('https://api.github.com/')) return json({ workflow_runs: [{ id: 7, conclusion: smoke.conclusion }] });
    if (url.endsWith('?ops=1')) {
      const auth = new Headers(init.headers).get('authorization');
      return auth === `Bearer ${OPS_TOKEN}` ? json({ status: 'ok', ops }) : json({ error: 'unauthorized' }, 401);
    }
    if (url.endsWith('/health')) return json({ status: 'ok', dependencies: { database: { ok: true } } }, fail(health));
    return new Response('<html></html>', { status: fail(site), headers: { 'content-type': 'text/html' } });
  };
  const ENV = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-10012', OPS_STATUS_TOKEN: OPS_TOKEN, GITHUB_TOKEN: 'g', GITHUB_REPOSITORY: 'a/b' };
  const krug = (h = 0, env: Record<string, string> = ENV, proba = false) => run({
    env, statePath, proba, now: T0 + h * HOUR, log: (l: string) => logs.push(l), fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {},
  } as Parameters<typeof run>[0]);

  it('zdrava produkcija: nijedna poruka', async () => {
    expect(await krug()).toBe(0);
    expect(sent).toEqual([]);
  });

  it('bez tajni: zeleno, bez ijednog zahtjeva; proba tada glasno pada', async () => {
    expect(await krug(0, {})).toBe(0);
    expect(await krug(0, { TELEGRAM_BOT_TOKEN: TOKEN })).toBe(0);
    expect(await krug(0, {}, true)).toBe(1);
    expect(requests).toEqual([]);
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: 'x/../y', TELEGRAM_CHAT_ID: '1' }).status).toBe('invalid');
  });

  it('sva tri trazena kvara stignu jednom porukom, pa oporavak', async () => {
    smoke = { conclusion: 'failure' };
    ops = okOps({ clientErrors: { ok: true, lastHour: 80, hourlyBaseline: 2 }, freeRepairs: { ok: true, mode: 'on', used: 200, cap: 200 } });
    await krug();
    await krug(0.5);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Pala je redovita provjera produkcije');
    expect(sent[0]).toContain('U zadnjih sat vremena: 80. Uobičajeno po satu: 2,0.');
    expect(sent[0]).toContain('U zadnja 24 sata: 200 od 200.');
    smoke = { conclusion: 'success' }; ops = okOps();
    await krug(3);
    expect(sent).toHaveLength(2);
    expect(sent[1].match(/OPORAVAK/g)).toHaveLength(3);
  });

  it('neuvjerljiv smoke nije oporavak', async () => {
    smoke = { conclusion: 'failure' };
    await krug();
    smoke = { conclusion: 'success', inconclusive: true };
    await krug(6);
    expect(sent).toHaveLength(1);
  });

  it('stranica dolje javlja se; runner bez mreze ne', async () => {
    site = 503;
    await krug();
    expect(sent[0]).toContain('Stranica lekta.hr ne radi ispravno\nOdgovor: HTTP 503.');
    rmSync(statePath);
    site = new TypeError('fetch failed'); health = new TypeError('fetch failed');
    await krug();
    expect(sent).toHaveLength(1);
  });

  it('kriva tajna za brojke javlja se tek u drugom krugu', async () => {
    const env = { ...ENV, OPS_STATUS_TOKEN: 'kriva' };
    await krug(0, env);
    expect(sent).toEqual([]);
    await krug(0.5, env);
    expect(sent[0]).toContain('Nadzor ne može pročitati brojke');
  });

  it.each([['odbijenica', 401], ['prekid mreze', new Error(`https://api.telegram.org/bot${TOKEN}/x`)]])(
    'Telegram ne radi (%s): dojava se ne gubi, run pada jednom u 6 h, a log ne nosi token', async (_ime, kvar) => {
      site = 503; telegram = kvar;
      expect(await krug()).toBe(1);
      expect(await krug(0.5)).toBe(0);
      expect(await krug(7)).toBe(1);
      telegram = 200;
      expect(await krug(7.5)).toBe(0);
      expect(sent).toHaveLength(1);
      const trag = logs.join('\n') + readFileSync(statePath, 'utf8');
      for (const s of [TOKEN, OPS_TOKEN, 'odgovor-telegrama', '-10012']) expect(trag).not.toContain(s);
    });

  it('javni log i stanje ne nose brojke', async () => {
    ops = okOps({ clientErrors: { ok: true, lastHour: 7777, hourlyBaseline: 2 } });
    await krug();
    expect(sent[0]).toContain('7777');
    expect(logs.join('\n') + readFileSync(statePath, 'utf8')).not.toContain('7777');
  });

  it('osteceno stanje: krug radi i zapise novo', async () => {
    writeFileSync(statePath, '{{{');
    site = 503;
    expect(await krug()).toBe(0);
    expect(sent).toHaveLength(1);
    expect(JSON.parse(readFileSync(statePath, 'utf8')).alarms.stranica.told).toBe(true);
  });
});

describe('T54: workflow', () => {
  const wf = (f: string) => parse(readFileSync(resolve('.github/workflows', f), 'utf8'));
  it('smoke nosi korak na koji se dojava oslanja, a dojava slusa pravi workflow', () => {
    const steps = wf('post-deploy-smoke.yml').jobs.smoke.steps as Array<Record<string, string>>;
    expect(steps.find((s) => s.name === INCONCLUSIVE_STEP)?.if).toBe("steps.smoke.outputs.neuvjerljivo == '1'");
    expect(steps.find((s) => s.id === 'smoke')?.run).toContain('echo "neuvjerljivo=1" >> "$GITHUB_OUTPUT"');
    expect(wf('ops-alarm.yml').on.workflow_run.workflows).toEqual([wf('post-deploy-smoke.yml').name]);
  });

  it('dojava ima samo prava citanja i jedan krug istodobno', () => {
    const w = wf('ops-alarm.yml');
    expect(w.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(w.concurrency).toEqual({ group: 'ops-alarm', 'cancel-in-progress': false });
  });
});
