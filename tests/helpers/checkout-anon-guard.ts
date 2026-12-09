/**
 * Gard audita naplate M2: anonimna sesija (ili racun bez e-maila) ne smije doci do placanja.
 *
 * Vrti PRAVI handler create-checkout (ili mutiranu kopiju njegova izvora) nad laznom bazom i
 * laznim Stripeom i vraca popis problema; prazan popis je cisto. Mjeri izvrseno ponasanje
 * (status, Stripe poziv, upis pristanka), ne tekst izvora.
 */
import type { createCheckoutHandler as CreateCheckoutHandler } from '../../supabase/functions/create-checkout/handler';
import { CHECKOUT_CONSENT_TEXTS } from '../../src/legal/consent-text';
import { fakeAdmin, writeOp } from './fake-supabase';

const TERMS = Object.keys(CHECKOUT_CONSENT_TEXTS)[0];
const FAKE_SK = ['sk', 'test', 'x'].join('_');
const FAKE_PK = ['pk', 'test', 'x'].join('_');
const FAKE_CLIENT_SECRET = ['pi_g', 'secret', 'y'].join('_');

const PRODUCT_ROW = {
  id: 'slot_diplomski', kind: 'slot', audience: 'retail', work_type: 'diplomski', slots_total: 1,
  purchase_window_days: 90, price_eur: 9.99, mor_product_id: null, manual_fulfillment: false, active: true,
};

/** Scenariji: tko placa i sto handler mora vratiti. */
export const CHECKOUT_ANON_SCENARIOS: ReadonlyArray<{ ime: string; user: Record<string, unknown>; status: 200 | 403 }> = [
  { ime: 'prijavljen s e-mailom', user: { id: 'u-1', is_anonymous: false, email: 'kupac@example.com' }, status: 200 },
  { ime: 'anonimna sesija', user: { id: 'a-1', is_anonymous: true, email: '' }, status: 403 },
  { ime: 'bez polja is_anonymous i bez e-maila', user: { id: 'a-2' }, status: 403 },
];

export async function checkoutAnonProblems(handlerFactory: typeof CreateCheckoutHandler): Promise<string[]> {
  const problems: string[] = [];
  for (const sc of CHECKOUT_ANON_SCENARIOS) {
    const db = fakeAdmin((c) => {
      if (c.table === 'checkout_consents' && writeOp(c) === 'select') return { count: 0 };
      if (c.table === 'products') return { data: PRODUCT_ROW };
      return undefined;
    });
    let stripeCalls = 0;
    const handler = handlerFactory({
      asUser: () => ({ auth: { getUser: async () => ({ data: { user: sc.user } }) } }),
      admin: () => db.admin,
      stripeSecretKey: FAKE_SK,
      stripePublishableKey: FAKE_PK,
      dailyCap: 20,
      allowedOrigins: ['https://lektahr.netlify.app'],
      now: () => Date.UTC(2026, 11, 9, 10, 0, 0),
      fetchImpl: (async () => {
        stripeCalls += 1;
        return new Response(JSON.stringify({ id: 'pi_g', client_secret: FAKE_CLIENT_SECRET, amount: 999, currency: 'eur' }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const res = await handler(new Request('https://edge.test/functions/v1/create-checkout', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'content-type': 'application/json' },
      body: JSON.stringify({
        productId: 'slot_diplomski',
        consent: { immediateDelivery: true, withdrawalWaived: true, text: CHECKOUT_CONSENT_TEXTS[TERMS], termsVersion: TERMS },
      }),
    }));
    const body = (await res.json()) as { error?: string };
    if (res.status !== sc.status) problems.push(`${sc.ime}: status ${res.status}, ocekivano ${sc.status}`);
    if (sc.status === 403) {
      if (body.error !== 'email_required') problems.push(`${sc.ime}: error ${String(body.error)}, ocekivano email_required`);
      if (stripeCalls !== 0) problems.push(`${sc.ime}: Stripe PaymentIntent stvoren bez racuna s e-mailom`);
      if (db.calls.some((c) => c.table === 'checkout_consents' && writeOp(c) === 'insert')) {
        problems.push(`${sc.ime}: pristanak upisan bez racuna s e-mailom`);
      }
    } else if (stripeCalls !== 1) {
      problems.push(`${sc.ime}: prijavljen korisnik nije dosao do Stripea (${stripeCalls} poziva)`);
    }
  }
  return problems;
}
