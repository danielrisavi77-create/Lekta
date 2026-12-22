import { fingerprintMatch, repairFingerprintMatch, type DocumentFingerprint } from '../fingerprint/fingerprint.ts';
import { windowDaysFor } from './pricing.ts';
import type { BillableWorkType } from './billable-work-type.ts';

/**
 * Cista odluka o pravu na placeni izvjestaj (MONETIZATION_AND_ANTI_ABUSE.md sekcije 5,
 * 7 i 11). Edge Function je tanki Deno omotac: radi auth i I/O nad bazom, a OVU funkciju
 * zove za odluku. Sva pravila pristupa su serverska; klijent nikad nije izvor istine.
 *
 * Tijek (sekcija 5): rate limit -> match aktivnog slota (re-check, besplatno) -> potrosi
 * entitlement (novi slot) -> inace 402. Otisak racuna server iz payloada (ovdje predan
 * kao `fingerprint`), pa lazirani otisak ne moze dobiti koristan izvjestaj za tudji slot.
 */

export interface SlotRow {
  id: string;
  workType: BillableWorkType;
  fingerprint: DocumentFingerprint;
  slotExpiresAt: string; // ISO
}

export interface EntitlementRow {
  id: string;
  workType: BillableWorkType;
  status: 'active' | 'refunded' | 'void';
  slotsUsed: number;
  slotsTotal: number;
  purchaseExpiresAt: string; // ISO
  /**
   * Prozor slota za ovo pravo: snapshot iz trenutka kupnje (entitlements.slot_window_days, 0207),
   * a za stariji redak bez snapshota prozor proizvoda (vidi entitlementRowFromDb u
   * entitlement-access.ts). Izostavljeno pada na windowDaysFor(workType).
   */
  slotWindowDays?: number;
}

export interface AccessContext {
  now: string; // ISO; server vrijeme
  workType: BillableWorkType;
  fingerprint: DocumentFingerprint;
  activeSlots: SlotRow[];
  entitlements: EntitlementRow[];
  /** Broj generacija korisnika u zadnjih 24h sa statusom iz PAID_CAP_STATUSES (za rate limit). */
  recentGenerationCount: number;
  /**
   * Besplatni ponovni pristupi ('recheck') po slotu u zadnjih 24h (samo `match: 'repair'`). Bez
   * mape (citanje nije uspjelo ili ga pozivatelj nije napravio) nijedan slot ne daje ponovni popravak.
   */
  recheckCountBySlot?: Readonly<Record<string, number>>;
}

export interface AccessOptions {
  /** Maksimum generacija u 24h prije 429 (default 30). */
  dailyCap?: number;
  /** Prag podudaranja otiska (proslijedjuje se fingerprintMatch; default labav). */
  threshold?: number;
  /**
   * 'report' (zadano): labavo podudaranje izvjestaja (fingerprintMatch, dizajn za 3 EUR).
   * 'repair': strogo podudaranje popravka (repairFingerprintMatch, otisak sadrzaja) i dnevni strop
   * ponovnih popravaka po slotu (H1 2026-12).
   */
  match?: 'report' | 'repair';
  /** Najvise besplatnih ponovnih pristupa po slotu u 24h za `match: 'repair'` (zadano REPAIR_RECHECK_SLOT_DAILY_CAP). */
  recheckDailyCap?: number;
}

/**
 * Statusi `report_generations` koje broji placeni dnevni strop (repair-docx i generate-report): samo obavljen rad.
 * Besplatni popravci iz bete i odbijeni zahtjevi ne smiju kupcu potrositi dan (2026-12-22).
 */
export const PAID_CAP_STATUSES = ['new_slot', 'recheck', 'repair_failed'];

/** Zadani dnevni strop ponovnih popravaka po slotu (H1 2026-12). */
export const REPAIR_RECHECK_SLOT_DAILY_CAP = 10;

/** Slot koji treba kreirati kad se trosi entitlement (caller upisuje transakcijski). */
export interface NewSlotPlan {
  workType: BillableWorkType;
  fingerprint: DocumentFingerprint;
  boundAt: string;
  slotExpiresAt: string;
}

export type AccessDecision =
  | { decision: 'rate_limited'; http: 429; reason?: 'recheck_slot' }
  /**
   * `bindContent`: slot nema otisak sadrzaja (naslijedjen), a zahtjev ga ima; pozivatelj ga veze na
   * slot da sljedeci ponovni popravak presudi sadrzaj (samo `match: 'repair'`).
   */
  | { decision: 'recheck'; http: 200; slotId: string; bindContent?: boolean }
  | { decision: 'new_slot'; http: 200; entitlementId: string; newSlot: NewSlotPlan }
  | { decision: 'payment_required'; http: 402; workType: BillableWorkType };

function addDays(iso: string, days: number): string {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function notExpired(expiresAtIso: string, nowIso: string): boolean {
  return new Date(expiresAtIso).getTime() > new Date(nowIso).getTime();
}

/**
 * Odlucuje ishod zahtjeva za placeni izvjestaj. Cista funkcija: ne dira bazu. Caller
 * primjenjuje posljedicu (kod new_slot: transakcijski slots_used += 1 i insert slota).
 */
export function decideReportAccess(ctx: AccessContext, options: AccessOptions = {}): AccessDecision {
  const dailyCap = options.dailyCap ?? 30;

  // 2. rate limit
  if (ctx.recentGenerationCount >= dailyCap) {
    return { decision: 'rate_limited', http: 429 };
  }

  // 4. aktivan slot za isti (work_type, otisak) -> re-check, besplatno
  if (options.match === 'repair') {
    // Popravak: strogo podudaranje (otisak sadrzaja) i strop ponovnih popravaka po slotu. Slot koji
    // je dosegao strop ne pada na trosenje novog prava (korisnik bi nesvjesno platio isti rad).
    const cap = options.recheckDailyCap ?? REPAIR_RECHECK_SLOT_DAILY_CAP;
    const matching = ctx.activeSlots.filter(
      (s) =>
        s.workType === ctx.workType &&
        notExpired(s.slotExpiresAt, ctx.now) &&
        repairFingerprintMatch(s.fingerprint, ctx.fingerprint, { threshold: options.threshold }),
    );
    if (matching.length > 0) {
      const counts = ctx.recheckCountBySlot;
      const free = counts ? matching.find((s) => (counts[s.id] ?? 0) < cap) : undefined;
      if (!free) return { decision: 'rate_limited', http: 429, reason: 'recheck_slot' };
      const bindContent = !free.fingerprint.content && !!ctx.fingerprint.content;
      return { decision: 'recheck', http: 200, slotId: free.id, bindContent };
    }
  } else {
    const slot = ctx.activeSlots.find(
      (s) =>
        s.workType === ctx.workType &&
        notExpired(s.slotExpiresAt, ctx.now) &&
        fingerprintMatch(s.fingerprint, ctx.fingerprint, { threshold: options.threshold }),
    );
    if (slot) return { decision: 'recheck', http: 200, slotId: slot.id };
  }

  // 5. potrosi entitlement -> novi slot. Kandidati se biraju deterministicki: najprije
  // najveci prozor slota (Do obrane SKU se primijeni na rad koji korisnik sada otkljucava),
  // kod izjednacenja onaj koji prije istice. Prozor slota dolazi s proizvoda entitlementa
  // (slotWindowDays); bez njega vrijedi standardni prozor vrste rada.
  const windowOf = (e: EntitlementRow) => e.slotWindowDays ?? windowDaysFor(ctx.workType);
  const ent = ctx.entitlements
    .filter(
      (e) =>
        e.workType === ctx.workType &&
        e.status === 'active' &&
        notExpired(e.purchaseExpiresAt, ctx.now) &&
        e.slotsUsed < e.slotsTotal,
    )
    .sort(
      (a, b) =>
        windowOf(b) - windowOf(a) ||
        new Date(a.purchaseExpiresAt).getTime() - new Date(b.purchaseExpiresAt).getTime(),
    )[0];
  if (ent) {
    return {
      decision: 'new_slot',
      http: 200,
      entitlementId: ent.id,
      newSlot: {
        workType: ctx.workType,
        fingerprint: ctx.fingerprint,
        boundAt: ctx.now,
        slotExpiresAt: addDays(ctx.now, windowOf(ent)),
      },
    };
  }

  // 6. inace placanje
  return { decision: 'payment_required', http: 402, workType: ctx.workType };
}

// ---------------------------------------------------------------------------
// Webhook (Merchant of Record), sekcija 7: idempotentno kreiranje entitlementa.
// ---------------------------------------------------------------------------

export interface PurchaseEvent {
  provider: string;
  orderId: string;
  userId: string;
  workType: BillableWorkType;
  slotsTotal: number;
  purchaseExpiresAt: string;
}

export interface StoredEntitlement extends EntitlementRow {
  userId: string;
  provider: string;
  orderId: string;
}

/**
 * Idempotentno primijeni kupnju: ako entitlement za (provider, orderId) vec postoji,
 * NE udvostrucuje (kriterij 11.10). Inace dodaje novi aktivni entitlement. Cista
 * funkcija; baza forsira isto preko unique (provider, order_id).
 */
export function ingestPurchase(
  existing: StoredEntitlement[],
  event: PurchaseEvent,
  newId: string,
): { created: boolean; entitlements: StoredEntitlement[] } {
  const dup = existing.some((e) => e.provider === event.provider && e.orderId === event.orderId);
  if (dup) return { created: false, entitlements: existing };
  const entitlement: StoredEntitlement = {
    id: newId,
    userId: event.userId,
    provider: event.provider,
    orderId: event.orderId,
    workType: event.workType,
    status: 'active',
    slotsUsed: 0,
    slotsTotal: event.slotsTotal,
    purchaseExpiresAt: event.purchaseExpiresAt,
  };
  return { created: true, entitlements: [...existing, entitlement] };
}

/** Refund: blokira daljnje vezivanje slotova iz tog entitlementa (sekcija 7). */
export function applyRefund(
  existing: StoredEntitlement[],
  provider: string,
  orderId: string,
): StoredEntitlement[] {
  return existing.map((e) =>
    e.provider === provider && e.orderId === orderId ? { ...e, status: 'refunded' } : e,
  );
}
