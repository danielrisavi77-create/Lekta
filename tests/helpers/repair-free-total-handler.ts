/**
 * Gard "ukupna dnevna granica besplatnog popravka omedjuje trosak vlasnika" (2026-12-22).
 *
 * Vrti STVARAN handler repair-docx nad malom bazom u memoriji (repair_attempt_log i report_generations
 * stvarno primaju upise i brisanja, a brojanje postuje filtre), pa se mjeri BROJ provedenih popravaka, ne
 * tekst izvora. Vraca popis problema; prazan znaci cisto. Isti helper koriste cisti test i mutacije.
 */
import { argOf, eqs, writeOp, type FakeCall, type FakeResult } from './fake-supabase';
import { tinyDocx } from './repair-budget-handler';
import { TERMS_VERSION } from '../../src/legal/terms-version';

export const TOTAL_CAP = 5;
export type Outcome = 'changed' | 'no_change' | 'integrity' | 'throw';
type Row = Record<string, unknown> & { id: string; created_at: string };

export class MemoryDb {
  attempts: Row[] = [];
  generations: Row[] = [];
  /** Kvar ukupnog brojaca nad zadanom tablicom. */
  broken: { table: string; result: FakeResult } | null = null;
  /** Poziva se nakon sto je prvi dio ukupnog broja procitan. */
  afterFirstTotalRead: (() => void) | null = null;
  totalReads = 0;
  private nextId = 0;

  seed(table: 'attempts' | 'generations', fields: Record<string, unknown>, ageHours = 1): void {
    this[table].push({ id: `s-${this.nextId++}`, user_id: 'netko', created_at: new Date(Date.now() - ageHours * 3600_000).toISOString(), ...fields });
  }

  resolve(c: FakeCall): FakeResult | undefined {
    if (c.table === 'rpc:try_acquire_repair_slot_for_user') return { data: [{ slot_id: `slot-${this.nextId++}`, reason: 'ok' }] };
    if (c.table === 'repair_jobs') return { count: 1_000_000 }; // kvota pohrane puna: test ne treba Storage
    if (c.table !== 'repair_attempt_log' && c.table !== 'report_generations') return undefined;
    const key = c.table === 'repair_attempt_log' ? 'attempts' : 'generations';
    const op = writeOp(c);
    if (op === 'insert') {
      const row: Row = { ...(argOf(c, 'insert') as object), id: `n-${this.nextId++}`, created_at: new Date().toISOString() };
      this[key].push(row);
      return { data: { id: row.id } };
    }
    const match = (r: Row) => Object.entries(eqs(c)).every(([k, v]) => r[k] === v)
      && c.ops.every((o) => (o.op === 'gt' ? String(r[String(o.args[0])]) > String(o.args[1])
        : o.op === 'in' ? (o.args[1] as unknown[]).includes(r[String(o.args[0])]) : true));
    if (op === 'delete') { this[key] = this[key].filter((r) => !match(r)); return {}; }
    if (op === 'update') { for (const r of this[key].filter(match)) Object.assign(r, argOf(c, 'update')); return {}; }
    // Ukupan broj je jedini upit bez korisnika i bez IP-a.
    const isTotal = !('user_id' in eqs(c)) && !('ip_hash' in eqs(c));
    if (isTotal) {
      this.totalReads += 1;
      if (this.broken?.table === c.table) return this.broken.result;
    }
    const matched = this[key].filter(match);
    if (isTotal && this.afterFirstTotalRead) { const f = this.afterFirstTotalRead; this.afterFirstTotalRead = null; f(); }
    return { count: matched.length, data: matched };
  }

  /** Koliko je besplatnih pokusaja u prozoru, neovisno o kodu koji se provjerava. */
  used(): number {
    return this.attempts.length + this.generations.filter((r) => r.status === 'free' || r.status === 'repair_failed').length;
  }
}

export interface FreeTotalHarness {
  /** Prazna baza za sljedeci scenarij. */
  reset(): MemoryDb;
  setOutcome(o: Outcome): void;
  applyCount(): number;
  handle(req: Request): Promise<Response>;
}

export async function freeRequest(user: string): Promise<Request> {
  const form = new FormData();
  form.append('file', new Blob([await tinyDocx() as Uint8Array<ArrayBuffer>]), 'rad.docx');
  form.append('meta', JSON.stringify({
    workType: 'zavrsni', consentVersion: TERMS_VERSION, signals: { words: null, titleMarker: null },
    confirmedMismatch: true, sourceCheckSeparate: true, fileName: 'rad.docx',
    requests: [{ fixerId: 'font-fixer', ruleId: 'font', params: { fontName: 'Arial' } }],
  }));
  return new Request('http://lazni/repair-docx', { method: 'POST', headers: { Authorization: `Bearer ${user}`, 'cf-connecting-ip': '203.0.113.7' }, body: form });
}

export async function describeResponse(res: Response): Promise<string> {
  const body = await res.clone().json().catch(() => ({})) as { error?: string; reason?: string };
  return [res.status, body.error, body.reason].filter(Boolean).join(' ');
}

export async function freeTotalProblems(h: FreeTotalHarness): Promise<string[]> {
  const problems: string[] = [];
  const send = async (user: string) => {
    const req = await freeRequest(user);
    const before = h.applyCount();
    const res = await h.handle(req);
    return { answer: await describeResponse(res), read: req.bodyUsed, applied: h.applyCount() - before };
  };

  // 1. Ispod granice prolazi i popuni zadnje mjesto; na granici se odbija prije citanja tijela i ne broji se.
  let db = h.reset();
  h.setOutcome('changed');
  db.seed('generations', { status: 'free' });
  db.seed('generations', { status: 'repair_failed' });
  db.seed('attempts', { outcome: 'no_change' });
  db.seed('attempts', { outcome: 'pending' });
  for (const status of ['rate_limited', 'new_slot', 'recheck', 'denied']) db.seed('generations', { status });
  db.seed('generations', { status: 'free' }, 25);
  db.seed('attempts', { outcome: 'no_change' }, 25);
  const before = db.used();
  const last = await send('u-zadnji');
  if (last.answer !== '200' || last.applied !== 1) problems.push(`ispod granice: ocekivano 200, dobiveno ${last.answer}`);
  if (db.used() !== before + 1) problems.push(`ispod granice: pokusaj ubrojen ${db.used() - before} puta umjesto jednom`);
  for (let i = 0; i < 3; i += 1) {
    const usedBefore = db.used();
    const blocked = await send(`u-preko-${i}`);
    if (blocked.answer !== '429 rate_limited free_total' || blocked.applied !== 0) { problems.push(`na granici: ocekivano 429 free_total, dobiveno ${blocked.answer}`); break; }
    if (blocked.read) problems.push('na granici: tijelo je procitano prije odbijanja');
    if (db.used() !== usedBefore) problems.push('na granici: blokiran pokusaj je ubrojen');
  }

  // 2. Svaki skup ishod trosi granicu tocno jednom, a zadnji preko nje je odbijen.
  for (const outcome of ['changed', 'no_change', 'integrity', 'throw'] as const) {
    db = h.reset();
    h.setOutcome(outcome);
    for (let i = 0; i < TOTAL_CAP; i += 1) await send(`u-${i}`);
    if (db.used() !== TOTAL_CAP) problems.push(`ishod ${outcome}: ${TOTAL_CAP} popravaka ubrojeno kao ${db.used()}`);
    const next = await send('u-novi');
    if (next.answer !== '429 rate_limited free_total') problems.push(`ishod ${outcome}: nakon ${TOTAL_CAP} popravaka ocekivano 429 free_total, dobiveno ${next.answer}`);
  }

  // 3. Istodobno: preostala dva mjesta ne mogu primiti vise od dva popravka; bez guzve na granici prolaze svi.
  for (const [seeded, max, min] of [[3, 2, 0], [1, 4, 4]] as const) {
    db = h.reset();
    h.setOutcome('changed');
    for (let i = 0; i < seeded; i += 1) db.seed('generations', { status: 'free' });
    const applied = h.applyCount();
    const reqs = await Promise.all([0, 1, 2, 3].map((i) => freeRequest(`u-${i}`)));
    await Promise.all(reqs.map((r) => h.handle(r)));
    const done = h.applyCount() - applied;
    if (done > max || done < min) problems.push(`istodobno: uz ${TOTAL_CAP - seeded} preostalih mjesta provedeno ${done} od 4 popravka`);
  }

  // 4. Pokusaj koji izmedju dva citanja prijedje iz dnevnika u report_generations ne smije nestati iz broja.
  db = h.reset();
  for (let i = 0; i < TOTAL_CAP; i += 1) db.seed('attempts', { outcome: 'pending' });
  db.afterFirstTotalRead = () => { db.attempts.shift(); db.seed('generations', { status: 'free' }); };
  const moved = await send('u-seoba');
  if (moved.answer !== '429 rate_limited free_total') problems.push(`prijelaz medju tablicama: ocekivano 429 free_total, dobiveno ${moved.answer}`);

  // 5. Necitljiv broj zatvara, prije tijela, i ne ostavlja rezervaciju.
  for (const table of ['repair_attempt_log', 'report_generations']) {
    for (const [label, result] of [['greska', { error: { message: 'pad baze' }, count: null }], ['count null', { count: null }]] as const) {
      db = h.reset();
      db.broken = { table, result };
      const res = await send('u-kvar');
      if (res.answer !== '503 unavailable' || res.applied !== 0 || res.read) problems.push(`necitljiv broj (${table}, ${label}): ocekivano 503 prije tijela, dobiveno ${res.answer}`);
      else if (db.used() !== 0) problems.push(`necitljiv broj (${table}, ${label}): odbijen pokusaj je ubrojen`);
    }
  }
  return problems;
}
