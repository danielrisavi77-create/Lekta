/**
 * Audit naplate M3: alarm za placene dogadjaje zapele u `webhook_events`.
 *
 * Mjeri (1) upit koji admin-stats salje (filtar ishoda, staro "u obradi", najstariji prvi),
 * (2) odluku o nerijesenom (kasnija uspjesna dostava istog dogadjaja zatvara raniji pad),
 * (3) fail-closed na gresku citanja i (4) istaknut prikaz u pregledu Control Centera.
 */
import { describe, it, expect } from 'vitest';
import {
  readPaymentInboxAlarm,
  paymentInboxFilter,
  paymentInboxView,
  PAYMENT_INBOX_LIMIT,
  type PaymentInboxAlarm,
} from '../src/admin/payment-inbox-alarm';
import { renderOverviewSection } from '../src/admin/admin-section-overview';
import type { OverviewStats } from '../src/admin/admin-types';
import { fakeAdmin, argOf, type FakeCall, type FakeResult } from './helpers/fake-supabase';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const iso = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();

async function procitaj(resolve: (c: FakeCall) => FakeResult | undefined) {
  const db = fakeAdmin(resolve);
  const alarm = await readPaymentInboxAlarm(db.admin as Parameters<typeof readPaymentInboxAlarm>[0], NOW);
  return { alarm, calls: db.calls };
}

const isProcessedQuery = (c: FakeCall) => c.ops.some((o) => o.op === 'eq' && o.args[0] === 'outcome' && o.args[1] === 'processed');

describe('readPaymentInboxAlarm', () => {
  it('broji nerijesene po ishodu, daje najstariji received_at, a uspjesan retry zatvara raniji pad', async () => {
    const kandidati = [
      { outcome: 'needs_manual_link', outcome_detail: 'missing_user_metadata', order_id: 'pi_1', event_name: 'payment_intent.succeeded', received_at: iso(600) },
      { outcome: 'failed', outcome_detail: 'entitlement_insert', order_id: 'pi_2', event_name: 'payment_intent.succeeded', received_at: iso(300) },
      { outcome: 'failed', outcome_detail: 'entitlement_insert', order_id: 'pi_3', event_name: 'payment_intent.succeeded', received_at: iso(200) },
      { outcome: null, outcome_detail: 'refund_pending', order_id: 'pi_4', event_name: 'charge.refunded', received_at: iso(120) },
      { outcome: null, outcome_detail: null, order_id: 'pi_5', event_name: 'payment_intent.succeeded', received_at: iso(60) },
      { outcome: 'needs_manual_review', outcome_detail: 'amount_below_catalog', order_id: 'pi_6', event_name: 'payment_intent.succeeded', received_at: iso(30) },
    ];
    // pi_2: Stripeov retry je kasnije uspio (isti dogadjaj) -> rijeseno. pi_3: "processed" za
    // DRUGI dogadjaj (povrat) ne zatvara pad uplate.
    const obradjeni = [
      { outcome: 'processed', order_id: 'pi_2', event_name: 'payment_intent.succeeded', received_at: iso(290) },
      { outcome: 'processed', order_id: 'pi_3', event_name: 'charge.refunded', received_at: iso(100) },
    ];
    const { alarm, calls } = await procitaj((c) => (isProcessedQuery(c) ? { data: obradjeni } : { data: kandidati }));

    expect(alarm).toEqual({
      ok: true,
      total: 5,
      byOutcome: { needs_manual_link: 1, failed: 1, refund_pending: 1, u_obradi_zastalo: 1, needs_manual_review: 1 },
      oldestReceivedAt: iso(600),
      truncated: false,
    });

    const [upit, obr] = calls;
    expect(upit.table).toBe('webhook_events');
    expect(argOf(upit, 'or')).toBe(paymentInboxFilter(NOW));
    expect(argOf(upit, 'order')).toBe('received_at');
    expect(argOf(upit, 'limit')).toBe(PAYMENT_INBOX_LIMIT);
    expect(argOf(obr, 'in')).toBe('order_id');
  });

  it('filtar trazi tocno ishode koji cekaju covjeka i obradu bez ishoda stariju od 15 min', () => {
    expect(paymentInboxFilter(NOW)).toBe(
      `outcome.in.(needs_manual_link,needs_manual_review,conflict_other_user,unknown_product,failed),and(outcome.is.null,received_at.lt.${iso(15)})`,
    );
  });

  it('prazan inbox je ok s nulom; greska citanja je lookup_failed, nikad nula (fail-closed)', async () => {
    expect((await procitaj(() => ({ data: [] }))).alarm).toEqual({ ok: true, total: 0, byOutcome: {}, oldestReceivedAt: null, truncated: false });
    expect((await procitaj(() => ({ error: { message: 'x' } }))).alarm).toEqual({ ok: false, error: 'lookup_failed' });
    const padObradjenih = await procitaj((c) => (isProcessedQuery(c)
      ? { error: { message: 'x' } }
      : { data: [{ outcome: 'failed', order_id: 'pi_1', event_name: 'e', received_at: iso(30) }] }));
    expect(padObradjenih.alarm).toEqual({ ok: false, error: 'lookup_failed' });
  });

  it('puna stranica oznacava truncated (broj je donja granica)', async () => {
    const puno = Array.from({ length: PAYMENT_INBOX_LIMIT }, (_, i) => ({ outcome: 'failed', order_id: null, event_name: 'e', received_at: iso(1000 - i) }));
    const { alarm } = await procitaj(() => ({ data: puno }));
    expect(alarm.ok && alarm.truncated).toBe(true);
  });
});

describe('paymentInboxView i pregled Control Centera', () => {
  const OVERVIEW: OverviewStats = {
    generatedAt: new Date(NOW).toISOString(),
    range: { from: iso(7 * 1440), to: iso(0), previousFrom: iso(14 * 1440), previousTo: iso(7 * 1440) },
    current: { grossRevenueEur: 0, newUsers: 0, analysesCompleted: 0, purchasesCompleted: 0, refunds: 0, newDocumentSlots: 0, repairJobsDone: 0, facultyRequestsNew: 0, headlineFunnel: [] },
    previous: { grossRevenueEur: 0, newUsers: 0, analysesCompleted: 0, purchasesCompleted: 0, refunds: 0, newDocumentSlots: 0, repairJobsDone: 0, facultyRequestsNew: 0, headlineFunnel: [] },
    retention: [],
  };
  const render = (paymentInbox?: PaymentInboxAlarm) => {
    const c = document.createElement('div');
    renderOverviewSection(c, { ...OVERVIEW, paymentInbox });
    return c.querySelector<HTMLElement>('[data-payment-inbox]')!;
  };

  it('nerijeseni dogadjaji su crveni banner na vrhu pregleda s brojem po ishodu i starosti', () => {
    const el = render({ ok: true, total: 3, byOutcome: { failed: 2, needs_manual_link: 1 }, oldestReceivedAt: iso(180), truncated: false });
    expect(el.dataset.paymentInbox).toBe('alarm');
    expect(el.querySelector('.banner.danger')).toBeTruthy();
    expect(el.textContent).toContain('Naplata: 3 nerazriješenih uplata u inboxu');
    expect(el.textContent).toContain('obrada pala: 2');
    expect(el.textContent).toContain('čeka ručno vezivanje: 1');
    expect(el.textContent).toContain('prije 3 h');
    expect(el.parentElement?.firstElementChild, 'alarm je prvi u pregledu').toBe(el);
  });

  it('negativne kontrole: prazan inbox je ok, greska i stari server su NE ZNAM, nikad ok', () => {
    expect(render({ ok: true, total: 0, byOutcome: {}, oldestReceivedAt: null, truncated: false }).dataset.paymentInbox).toBe('ok');
    expect(render({ ok: false, error: 'lookup_failed' }).dataset.paymentInbox).toBe('unknown');
    expect(render(undefined).dataset.paymentInbox).toBe('unknown');
    expect(paymentInboxView({ ok: false, error: 'lookup_failed' }, NOW).title).toContain('NE ZNAM');
  });
});
