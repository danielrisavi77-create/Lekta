// Brojke za dojavu vlasniku (T54). Cita ih `health?ops=1`, iskljucivo uz OPS_STATUS_TOKEN.
//
// Vraca SAMO brojeve: nikad poruku greske, korisnika, IP, narudzbu ni dokument. Necitljiva brojka je
// `{ ok: false }`, nikad nula, da kvar citanja ne izgleda kao mir.
//
// deno-lint-ignore-file no-explicit-any
import { readPaymentInboxAlarm, type PaymentInboxAlarm } from '../../../src/admin/payment-inbox-alarm.ts';

const HOUR_MS = 3600 * 1000;
/** Prosjek se racuna iz 7 dana prije zadnjeg sata, pa novi val ne podize vlastiti prag. */
const BASELINE_HOURS = 7 * 24;
const DEFAULT_FREE_TOTAL_CAP = 200;

type Unreadable = { ok: false };
export interface OpsStatus {
  clientErrors: { ok: true; lastHour: number; hourlyBaseline: number } | Unreadable;
  freeRepairs: { ok: true; mode: 'on'; used: number; cap: number } | { ok: true; mode: 'off' } | Unreadable;
  payments: PaymentInboxAlarm;
}

export interface OpsEnv {
  freeMode: boolean;
  freeTotalCap: string | undefined;
}

async function countSince(admin: any, table: string, refine: (q: any) => any): Promise<number | null> {
  try {
    const { count, error } = await refine(admin.from(table).select('id', { count: 'exact', head: true }));
    return error || typeof count !== 'number' ? null : count;
  } catch {
    return null;
  }
}

/** Isto znacenje kao REPAIR_FREE_TOTAL_DAILY_CAP u repair-docx: neispravno = zadano, 0 = nijedan. */
function freeTotalCap(raw: string | undefined): number {
  const text = (raw ?? '').trim();
  const value = /^\d+$/.test(text) ? Number(text) : NaN;
  return Number.isSafeInteger(value) ? value : DEFAULT_FREE_TOTAL_CAP;
}

export async function readOpsStatus(admin: any, env: OpsEnv, nowMs: number): Promise<OpsStatus> {
  const iso = (ms: number) => new Date(ms).toISOString();
  const hourAgo = iso(nowMs - HOUR_MS);
  const dayAgo = iso(nowMs - 24 * HOUR_MS);

  const lastHour = await countSince(admin, 'client_errors', (q) => q.gt('created_at', hourAgo));
  const earlier = await countSince(admin, 'client_errors', (q) =>
    q.gt('created_at', iso(nowMs - (BASELINE_HOURS + 1) * HOUR_MS)).lte('created_at', hourAgo));
  const clientErrors: OpsStatus['clientErrors'] = lastHour === null || earlier === null
    ? { ok: false }
    : { ok: true, lastHour, hourlyBaseline: earlier / BASELINE_HOURS };

  // Isti zbroj kojim repair-docx odlucuje o ukupnoj granici: rezervacije plus zavrseni besplatni popravci.
  const cap = freeTotalCap(env.freeTotalCap);
  let freeRepairs: OpsStatus['freeRepairs'] = { ok: true, mode: 'off' };
  if (env.freeMode && cap > 0) {
    const attempts = await countSince(admin, 'repair_attempt_log', (q) => q.gt('created_at', dayAgo));
    const repairs = await countSince(admin, 'report_generations', (q) =>
      q.in('status', ['free', 'repair_failed']).gt('created_at', dayAgo));
    freeRepairs = attempts === null || repairs === null
      ? { ok: false }
      : { ok: true, mode: 'on', used: attempts + repairs, cap };
  }

  return { clientErrors, freeRepairs, payments: await readPaymentInboxAlarm(admin, nowMs) };
}
