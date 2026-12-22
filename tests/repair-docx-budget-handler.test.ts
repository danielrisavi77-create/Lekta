// @vitest-environment node
/**
 * HANDLER repair-docx: granice recepta za dugi rad, povrat rezervacije pokusaja i T69 ugovor.
 *
 * Handler se ucitava stvaran, uz lazni esm.sh klijent i lazni `Deno` (isti obrazac kao
 * repair-docx-attempt-cap-handler.test.ts). `applyFixers` je spijun: granice se mjere na putu do
 * njega, a T69 ugovor tvrdi da polja koja applyFixers vrati stignu do klijenta (repair-client).
 * Mutacije istog garda su u tests/gate-mutations-repair-budzet.test.ts.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAdmin, writeOp, type FakeCall, type FakeResult } from './helpers/fake-supabase';
import { repairBudgetProblems, tinyDocx, typographyParams, type BudgetHarness } from './helpers/repair-budget-handler';
import { buildRepairMeta, uploadRepair } from '../src/report/repair-client';

const state = vi.hoisted(() => ({
  calls: [] as { table: string; ops: { op: string; args: unknown[] }[] }[],
  applied: 0,
  result: null as null | Record<string, unknown>,
}));

vi.mock('npm:@supabase/supabase-js@2.110.2', () => ({
  createClient: () => {
    const { admin, calls } = fakeAdmin((c: FakeCall): FakeResult | undefined => {
      if (c.table === 'rpc:try_acquire_repair_slot_for_user') return { data: [{ slot_id: 's-1', reason: 'ok' }] };
      if (c.table === 'repair_attempt_log') return writeOp(c) === 'insert' ? { data: { id: 'r-1' } } : { count: 0 };
      if (c.table === 'report_generations') return { count: 0 };
      return undefined;
    });
    state.calls = calls;
    return { ...admin, auth: { getUser: async () => ({ data: { user: { id: 'user-a', is_anonymous: false } } }) } };
  },
}));

vi.mock('../src/repair/apply-fixers.ts', async (orig) => ({
  ...(await orig<typeof import('../src/repair/apply-fixers.ts')>()),
  applyFixers: async (docxBytes: Uint8Array) => {
    state.applied += 1;
    return { docxBytes, changelog: [], skipped: [], skippedReasons: {}, ...(state.result ?? {}) };
  },
}));

const ENV: Record<string, string> = {
  SUPABASE_URL: 'http://lazni.supabase',
  SUPABASE_SERVICE_ROLE_KEY: 'lazni-kljuc',
  REPAIR_FREE_MODE: 'true',
  REPAIR_UNCOUNTED_DAILY_CAP: '30',
};

let handler: (req: Request) => Promise<Response>;

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (k: string) => ENV[k], toObject: () => ({ ...ENV }) },
    serve: (h: (req: Request) => Promise<Response>) => { handler = h; },
  });
  await import('../supabase/functions/repair-docx/index.ts');
  if (!handler) throw new Error('Deno.serve nije pozvan');
});

beforeEach(() => {
  state.result = null;
});

const HEADERS = { Authorization: 'Bearer token', 'cf-connecting-ip': '203.0.113.7' };

const harness: BudgetHarness = {
  post: (meta, docx) => {
    const form = new FormData();
    form.append('file', new Blob([docx as Uint8Array<ArrayBuffer>]), 'rad.docx');
    form.append('meta', JSON.stringify(meta));
    return handler(new Request('http://lazni/repair-docx', { method: 'POST', headers: HEADERS, body: form }));
  },
  calls: () => state.calls,
  applyCount: () => state.applied,
};

/** fetch koji zahtjev repair-clienta predaje stvarnom handleru. */
const handlerFetch = (async (url: string, init: RequestInit) => {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', '203.0.113.7');
  return handler(new Request(url, { ...init, headers }));
}) as unknown as typeof fetch;

describe('repair-docx: granice recepta za dugi rad', () => {
  it('cisto: dugi rad prolazi, ostale granice drze, odbijen recept vraca rezervaciju', async () => {
    expect(await repairBudgetProblems(harness)).toEqual([]);
  }, 30_000);
});

describe('Povučeni zahvat iz ranije analize', () => {
  it.each([false, true])('SIMET ne pokreće popravak ni kupnju uz confirmedMismatch=%s', async (confirmedMismatch) => {
    const old = buildRepairMeta({
      workType: 'zavrsni', profileRef: 'simet-zavrsni', confirmedMismatch, sourceCheckSeparate: true,
      requests: [{ fixerId: 'line-spacing-fixer', ruleId: 'simet-zavrsni--line-spacing', params: { multiplier: 1 } }],
    });
    const applied = harness.applyCount();
    const raw = await harness.post(old, await tinyDocx());
    // Stari klijent na svaki 409 nudi drugi paket. Njegov poznati 422 ovdje je siguran.
    expect(raw.status).toBe(422);
    expect(await raw.json()).toMatchObject({ error: 'no_live_fixers', reason: 'stale_profile_rule' });
    const out = await uploadRepair({ endpoint: 'http://lazni/repair-docx' }, 'token', await tinyDocx(), old, handlerFetch);
    expect(out.kind).toBe('stale_profile_rule');
    expect(harness.applyCount()).toBe(applied);
    expect(harness.calls().filter(c => c.table === 'repair_attempt_log' && writeOp(c) === 'delete')).toHaveLength(1);
    // Privremeno mjesto u redu obrade zauzima se prije čitanja zahtjeva. Plaćeni se slot ne koristi.
    const tables = harness.calls().map(c => c.table);
    expect(tables).toContain('rpc:try_acquire_repair_slot_for_user');
    expect(tables.filter(t => t === 'rpc:release_repair_slot')).toHaveLength(1);
    expect(tables).not.toContain('rpc:consume_slot_and_bind');
    // Ukupna granica besplatnih popravaka tablicu CITA; odbijen zahvat u nju ne smije nista upisati.
    expect(harness.calls().filter(c => c.table === 'report_generations' && writeOp(c) !== 'select')).toEqual([]);
  });
});

describe('T69: serverski put prenosi skippedActions i removedPackageParts do klijenta', () => {
  const extras = {
    skippedActions: { 'final-document-inspector': ['komentari nisu uklonjeni jer su sidreni u tablici'] },
    removedPackageParts: ['word/comments.xml'],
  };
  const meta = () => buildRepairMeta({
    workType: 'zavrsni',
    confirmedMismatch: true,
    sourceCheckSeparate: true,
    requests: [{ fixerId: 'croatian-typography-fixer', ruleId: 'croatian-typography', params: typographyParams(3) }],
  });

  it('odgovor bez izmjena nosi oba polja, a klijent ih cita', async () => {
    state.result = { skipped: ['final-document-inspector'], skippedReasons: { 'final-document-inspector': 'already-ok' }, ...extras };
    const out = await uploadRepair({ endpoint: 'http://lazni/repair-docx' }, 'token', await tinyDocx(), meta(), handlerFetch);
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect(out.changelog).toEqual([]);
    expect(out.skippedActions).toEqual(extras.skippedActions);
    expect(out.removedPackageParts).toEqual(extras.removedPackageParts);
  });

  it('odgovor s izmjenama nosi oba polja, a klijent ih cita', async () => {
    state.result = { changelog: [{ ruleId: 'croatian-typography', beforeLabel: '3 tipografskih zahvata', afterLabel: 'Primijenjeno' }], ...extras };
    const out = await uploadRepair({ endpoint: 'http://lazni/repair-docx' }, 'token', await tinyDocx(), meta(), handlerFetch);
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect(out.changelog).toHaveLength(1);
    expect(out.skippedActions).toEqual(extras.skippedActions);
    expect(out.removedPackageParts).toEqual(extras.removedPackageParts);
  });

  it('NEGATIVNA KONTROLA: bez tih polja u rezultatu ih nema ni u ishodu (nema praznih izmisljenih)', async () => {
    state.result = { changelog: [{ ruleId: 'croatian-typography', beforeLabel: 'a', afterLabel: 'b' }] };
    const out = await uploadRepair({ endpoint: 'http://lazni/repair-docx' }, 'token', await tinyDocx(), meta(), handlerFetch);
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect('skippedActions' in out).toBe(false);
    expect('removedPackageParts' in out).toBe(false);
  });
});
