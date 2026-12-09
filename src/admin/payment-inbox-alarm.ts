/**
 * Alarm za placene dogadjaje zapele u inboxu `webhook_events` (audit naplate M3).
 *
 * Ishodi koji traze covjeka (`needs_manual_review`, `needs_manual_link`, `conflict_other_user`,
 * `unknown_product`, `failed`) i obrada koja je stala usred posla (`outcome` null, npr. oznaka
 * `refund_pending` bez zavrsetka) do sada su ostajali samo u Edge logu i u tablici, pa ih nitko
 * nije vidio dok se kupac ne javi. Modul je izomorfan: cita ga Edge funkcija `admin-stats`
 * (service role) i admin sucelje (prikaz). Vraca ISKLJUCIVO brojeve i vrijeme, nikad e-mail,
 * narudzbu ni payload.
 *
 * Nerijeseno znaci: redak s jednim od tih ishoda za koji kasnija dostava ISTOG dogadjaja
 * (isti `order_id` i `event_name`) nije zavrsila kao `processed`. Svaka Stripeova dostava je
 * novi redak, pa uspjesan retry zatvara raniji `failed`. Rucno rijesen dogadjaj operater
 * zatvara promjenom `outcome` u `resolved_manual` (docs/GO_LIVE_NAPLATA.md, odjeljak 5.1).
 *
 * Fail-closed: greska citanja nije "nula nerijesenih" nego `{ ok: false }`, koje sucelje
 * prikazuje kao nepoznato stanje.
 */

/** Ishodi koji cekaju covjeka. Redoslijed je redoslijed prikaza. */
export const PAYMENT_INBOX_UNRESOLVED_OUTCOMES = [
  'needs_manual_link',
  'needs_manual_review',
  'conflict_other_user',
  'unknown_product',
  'failed',
] as const;

/** Obrada bez ishoda starija od ovoga je zastala (handler zavrsava u sekundama). */
export const PAYMENT_INBOX_STALE_MS = 15 * 60 * 1000;

/** Najvise redaka po citanju; vise od toga oznacava `truncated` (broj je donja granica). */
export const PAYMENT_INBOX_LIMIT = 500;

export type PaymentInboxAlarm =
  | {
      ok: true;
      /** Broj nerijesenih dogadjaja po ishodu (`refund_pending` i `u_obradi_zastalo` za outcome null). */
      byOutcome: Record<string, number>;
      total: number;
      /** received_at najstarijeg nerijesenog dogadjaja (ISO) ili null. */
      oldestReceivedAt: string | null;
      truncated: boolean;
    }
  | { ok: false; error: 'lookup_failed' };

export interface InboxRow {
  outcome: string | null;
  outcome_detail?: string | null;
  order_id?: string | null;
  event_name?: string | null;
  received_at: string;
}

function bucketFor(row: InboxRow): string {
  if (row.outcome) return row.outcome;
  return row.outcome_detail === 'refund_pending' ? 'refund_pending' : 'u_obradi_zastalo';
}

/**
 * Cista odluka: kandidati (vec filtrirani upitom) minus oni koje je kasnija uspjesna dostava
 * istog dogadjaja zatvorila.
 */
export function summarizePaymentInbox(candidates: readonly InboxRow[], processed: readonly InboxRow[], truncated: boolean): PaymentInboxAlarm {
  const byOutcome: Record<string, number> = {};
  let total = 0;
  let oldest: string | null = null;
  for (const row of candidates) {
    const t = Date.parse(row.received_at);
    const superseded = !!row.order_id && processed.some((p) =>
      p.order_id === row.order_id && p.event_name === row.event_name && Date.parse(p.received_at) >= t);
    if (superseded) continue;
    const b = bucketFor(row);
    byOutcome[b] = (byOutcome[b] ?? 0) + 1;
    total += 1;
    if (oldest === null || t < Date.parse(oldest)) oldest = new Date(t).toISOString();
  }
  return { ok: true, byOutcome, total, oldestReceivedAt: oldest, truncated };
}

/** PostgREST `or` filter za kandidate; vrijeme je serversko (`nowMs`). */
export function paymentInboxFilter(nowMs: number): string {
  const staleIso = new Date(nowMs - PAYMENT_INBOX_STALE_MS).toISOString();
  return `outcome.in.(${PAYMENT_INBOX_UNRESOLVED_OUTCOMES.join(',')}),and(outcome.is.null,received_at.lt.${staleIso})`;
}

/** Najmanji dio supabase-js graditelja upita koji citanje treba (Edge daje pravi klijent). */
interface InboxQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns: string): InboxQuery;
  or(filter: string): InboxQuery;
  order(column: string, options: { ascending: boolean }): InboxQuery;
  limit(n: number): InboxQuery;
  eq(column: string, value: string): InboxQuery;
  in(column: string, values: readonly string[]): InboxQuery;
}

/** Citanje preko service role klijenta (Edge `admin-stats`). Svaka greska je `lookup_failed`. */
export async function readPaymentInboxAlarm(client: { from(table: string): unknown }, nowMs: number): Promise<PaymentInboxAlarm> {
  // supabase-js graditelj je genericki tipiziran i nije strukturno dodjeljiv uskom sucelju (Deno
  // typecheck), pa se granica suzava ovdje, jednom; testovi mjere stvarno poslan lanac.
  const admin = client as { from(table: 'webhook_events'): InboxQuery };
  try {
    const { data: rows, error } = await admin
      .from('webhook_events')
      .select('outcome, outcome_detail, order_id, event_name, received_at')
      .or(paymentInboxFilter(nowMs))
      .order('received_at', { ascending: true })
      .limit(PAYMENT_INBOX_LIMIT);
    if (error || !Array.isArray(rows)) return { ok: false, error: 'lookup_failed' };
    const candidates = rows as InboxRow[];
    const orderIds = [...new Set(candidates.map((r) => r.order_id).filter((x): x is string => typeof x === 'string' && x !== ''))];
    let processed: InboxRow[] = [];
    if (orderIds.length) {
      const { data: done, error: doneErr } = await admin
        .from('webhook_events')
        .select('outcome, order_id, event_name, received_at')
        .eq('outcome', 'processed')
        .in('order_id', orderIds);
      if (doneErr || !Array.isArray(done)) return { ok: false, error: 'lookup_failed' };
      processed = done as InboxRow[];
    }
    return summarizePaymentInbox(candidates, processed, candidates.length >= PAYMENT_INBOX_LIMIT);
  } catch {
    return { ok: false, error: 'lookup_failed' };
  }
}

const LABELS: Record<string, string> = {
  needs_manual_link: 'čeka ručno vezivanje',
  needs_manual_review: 'čeka ručni pregled',
  conflict_other_user: 'sukob vlasnika',
  unknown_product: 'nepoznat proizvod',
  failed: 'obrada pala',
  refund_pending: 'povrat zapeo',
  u_obradi_zastalo: 'obrada zastala',
};

export interface PaymentInboxView {
  level: 'ok' | 'alarm' | 'unknown';
  title: string;
  lines: string[];
}

/** Alarm -> tekst za admin sucelje (bez DOM-a, testabilno). `undefined` = stari server bez polja. */
export function paymentInboxView(alarm: PaymentInboxAlarm | undefined, nowMs: number): PaymentInboxView {
  if (!alarm || !alarm.ok) {
    return {
      level: 'unknown',
      title: 'Naplata: stanje inboxa NE ZNAM',
      lines: [alarm ? 'Čitanje webhook_events nije uspjelo; provjeri ručno (GO_LIVE_NAPLATA 5.1).' : 'Poslužitelj ne vraća alarm naplate (admin-stats nije deployan s ovom verzijom).'],
    };
  }
  if (alarm.total === 0) return { level: 'ok', title: 'Naplata: nema zapelih uplata', lines: [] };
  const lines = Object.entries(alarm.byOutcome)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${LABELS[k] ?? k}: ${n}`);
  if (alarm.oldestReceivedAt) {
    const sati = Math.max(0, Math.floor((nowMs - Date.parse(alarm.oldestReceivedAt)) / 3_600_000));
    lines.push(`najstariji: ${alarm.oldestReceivedAt.slice(0, 16).replace('T', ' ')} UTC (prije ${sati} h)`);
  }
  if (alarm.truncated) lines.push(`prikazano prvih ${PAYMENT_INBOX_LIMIT}; stvarni broj je veći`);
  return { level: 'alarm', title: `Naplata: ${alarm.total}${alarm.truncated ? '+' : ''} nerazriješenih uplata u inboxu`, lines };
}
