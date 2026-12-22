/**
 * Gard "kad naplata radi, nitko ne dobiva popravak bez placenog prava" (odluka vlasnika 2026-12-22).
 *
 * Vrti STVARAN handler repair-docx nad retcima `entitlements` i `document_slots` koje zada scenarij i mjeri broj
 * provedenih popravaka. Vraca popis problema; prazan znaci cisto. Isti helper koriste cisti test i mutacije.
 */
import { writeZip } from '../../src/repair/zip-codec';
import type { FakeCall, FakeResult } from './fake-supabase';
import { FREE_ENV } from './repair-free-total-harness';
import { describeResponse, freeRequest, UNREADABLE_COUNT, type FreeTotalHarness, type MemoryDb } from './repair-free-total-handler';

/** Tko zove: token je i id korisnika. Nijedna vrsta racuna nema prolaz mimo placenog prava. */
export const CALLERS: Record<string, Record<string, unknown>> = {
  anonimni: { id: 'anonimni', is_anonymous: true },
  prijavljen: { id: 'prijavljen', is_anonymous: false, email: 'student@example.com' },
  partner: { id: 'partner', is_anonymous: false, email: 'partner@example.com' },
  admin: { id: 'admin', is_anonymous: false, email: 'admin@example.com', app_metadata: { role: 'admin' }, role: 'service_role' },
};

/** Sve sto nije tocno `true` je naplata. */
const PAID_MODE = [undefined, '', 'false', 'TRUE', '1'];

const right = (over: Record<string, unknown>) => ({
  id: 'e-1', work_type: 'zavrsni', status: 'active', slots_used: 0, slots_total: 1,
  purchase_expires_at: '2999-01-01T00:00:00Z', slot_window_days: 90, provider: 'stripe', order_id: 'pi_1', ...over,
});

const UNPAID: Array<[string, Record<string, unknown>[]]> = [
  ['bez ijednog prava', []],
  ['nagrada prijatelju', [right({ provider: 'internal', order_id: 'reward:ref-friend:1' })]],
  ['nagrada preporucitelju', [right({ provider: 'internal', order_id: 'reward:ref-signup:1' })]],
  ['partnerska preporuka', [right({ provider: 'internal', order_id: 'reward:referral:1' })]],
  ['rulebook nagrada', [right({ provider: 'internal', order_id: 'reward:rulebook:1' })]],
  ['vraceno pravo', [right({ status: 'refunded' })]],
];

/** Rad dovoljno dug za otisak sadrzaja; po njemu se prepoznaje isti rad na slotu. */
async function longDocx(): Promise<Uint8Array> {
  const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const body = Array.from({ length: 40 }, (_, i) => p(Array.from({ length: 30 }, (_, j) => `rijec${i}x${j}`).join(' '))).join('');
  return writeZip([
    { name: '[Content_Types].xml', data: new TextEncoder().encode('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>') },
    { name: 'word/document.xml', data: new TextEncoder().encode(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`) },
  ]);
}

type Load = (env: Record<string, string>) => Promise<FreeTotalHarness>;

function world(db: MemoryDb, rights: Record<string, unknown>[], slots: Record<string, unknown>[] = [], partner = true): { bound: unknown[] } {
  const real = db.resolve.bind(db);
  const seen = { bound: [] as unknown[] };
  db.resolve = (c: FakeCall): FakeResult | undefined => {
    if (c.table === 'entitlements') return { data: rights };
    if (c.table === 'document_slots') return { data: slots };
    if (c.table === 'partner_accounts') return { data: partner ? { status: 'active', daily_cap: 500 } : null };
    if (c.table === 'rpc:consume_slot_and_bind') {
      seen.bound.push((c.ops[0].args[1] as { p_fingerprint: unknown }).p_fingerprint);
      return { data: { id: 'slot-1' } };
    }
    return real(c);
  };
  return seen;
}

export async function noFreeRepairProblems(load: Load): Promise<string[]> {
  const problems: string[] = [];
  const docx = await longDocx();
  const envFor = (mode: string | undefined) => {
    const env = { ...FREE_ENV };
    if (mode === undefined) delete env.REPAIR_FREE_MODE; else env.REPAIR_FREE_MODE = mode;
    return env;
  };
  const send = async (h: FreeTotalHarness, user: string) => {
    const before = h.applyCount();
    const answer = await describeResponse(await h.handle(await freeRequest(user, undefined, docx)));
    return `${answer}, popravaka ${h.applyCount() - before}`;
  };
  const expectAnswer = (what: string, got: string, want: string) => { if (got !== want) problems.push(`${what}: ocekivano ${want}, dobiveno ${got}`); };
  const REFUSED = '402 payment_required, popravaka 0';
  const DONE = '200, popravaka 1';

  // 1. Nijedna vrijednost osim tocno `true` ne daje besplatan popravak.
  for (const mode of PAID_MODE) {
    const h = await load(envFor(mode));
    h.setOutcome('changed');
    world(h.reset(), []);
    expectAnswer(`REPAIR_FREE_MODE=${JSON.stringify(mode)}`, await send(h, 'prijavljen'), REFUSED);
  }

  // 2. Nijedna vrsta racuna i nijedno neplaceno pravo.
  const h = await load(envFor(undefined));
  h.setOutcome('changed');
  for (const user of Object.keys(CALLERS)) {
    for (const [name, rights] of UNPAID) {
      world(h.reset(), rights);
      expectAnswer(`${user}, ${name}`, await send(h, user), REFUSED);
    }
  }

  // 3. Placeno pravo radi: kupnja, rucno vezana uplata (isti oblik, docs/GO_LIVE_NAPLATA.md) i rucna dodjela.
  let fingerprint: unknown = null;
  for (const [name, over] of [
    ['kupnja', {}], ['rucno vezana uplata', { order_id: 'pi_rucno' }], ['rucna dodjela', { provider: 'internal', order_id: 'manual:1' }],
  ] as const) {
    // Nagrada uz placeno pravo ne smije ni smetati ni biti potrosena umjesto njega.
    const seen = world(h.reset(), [right({ id: 'e-nagrada', provider: 'internal', order_id: 'reward:ref-friend:1' }), right(over)]);
    expectAnswer(name, await send(h, 'prijavljen'), DONE);
    fingerprint = seen.bound[0] ?? fingerprint;
  }

  // 4. Isti rad na vec placenom slotu ide opet; isti slot na nagradi ne.
  const slot = { id: 'slot-1', entitlement_id: 'e-1', work_type: 'zavrsni', fingerprint, slot_expires_at: '2999-01-01T00:00:00Z' };
  world(h.reset(), [right({ slots_used: 1 })], [slot]);
  expectAnswer('ponovni popravak na placenom slotu', await send(h, 'prijavljen'), DONE);
  world(h.reset(), [right({ slots_used: 1, provider: 'internal', order_id: 'reward:referral:1' })], [slot]);
  expectAnswer('ponovni popravak na slotu nagrade', await send(h, 'prijavljen'), REFUSED);

  // 5. Placeno pravo nakon bete: besplatni i odbijeni zahtjevi iz istog dana ne trose placeni strop (30), a
  // provedeni popravci ga trose svi, pa placeno pravo ne daje neogranicen rad.
  const seeded = async (rows: Array<[string, number]>, broken: FakeResult | null = null) => {
    const db = h.reset();
    db.brokenUserCount = broken;
    world(db, [right({})], [], false);
    for (const [status, n] of rows) for (let i = 0; i < n; i += 1) db.seed('generations', { status, user_id: 'prijavljen' });
    return send(h, 'prijavljen');
  };
  expectAnswer('placeno pravo nakon bete', await seeded([['free', 10], ['rate_limited', 20], ['denied', 20]]), DONE);
  for (const status of ['new_slot', 'recheck', 'repair_failed']) {
    expectAnswer(`placeni strop, ${status} ispod`, await seeded([[status, 29]]), DONE);
    expectAnswer(`placeni strop, ${status} na granici`, await seeded([[status, 30]]), '429 rate_limited paid_daily, popravaka 0');
  }

  for (const [name, broken] of UNREADABLE_COUNT) {
    expectAnswer(`placeni strop necitljiv, ${name}`, await seeded([], broken), '500 internal, popravaka 0');
  }

  // 6. Beta ostaje kakva jest: bez prava, besplatno.
  const beta = await load(envFor('true'));
  beta.setOutcome('changed');
  world(beta.reset(), []);
  expectAnswer('besplatna beta', await send(beta, 'anonimni'), DONE);
  return problems;
}
