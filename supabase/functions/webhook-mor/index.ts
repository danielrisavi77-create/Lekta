// Lekta Edge Function: webhook-mor (Deno, Supabase). Pruzatelj naplate: Stripe.
// Spec: docs/MONETIZATION_PLAN.md sekcija 6 (webhook delte) + MONETIZATION_AND_ANTI_ABUSE.md 7.
//
// Ime funkcije (`webhook-mor`) je naslijedjeno iz vremena Merchant of Record providera i
// namjerno se NE mijenja: ono je vec upisano u produkcijski URL i deploy manifest. Stripe nije
// Merchant of Record, pa PDV obracunava i prijavljuje vlasnik (odluka 2026-09-23, F18).
//
// Obradjuju se dva dogadjaja: `payment_intent.succeeded` (knjizi entitlement) i
// `charge.refunded` (povrat). Kljuc knjizenja je PaymentIntent id, isti za uplatu i povrat.
// Uplata se knjizi SAMO kad objekt potvrdjuje naplatu (`status` `succeeded` i pozitivan
// `amount_received`); inace je ishod `ignored` s razlogom u inboxu i ERROR retkom u logu. Povrat
// se prepoznaje ISKLJUCIVO po imenu `charge.refunded` (classifyStripeEvent), ne po zastavici;
// vracen novac pod drugim imenom (`refund.*`, `charge.refund.updated`) je `ignored` uz ERROR.
// Potvrdjena naplata bez `metadata[user_id]` je ishod `needs_manual_link` uz ERROR (rucno
// vezivanje). acceptEvent provjerava samo porijeklo; vrstu odlucuje klasifikator.
// Idempotentno preko unique (provider, order_id) (migracija 0001). Proizvod se trazi u bazi
// `products` po KATALOSKOM id-u iz `metadata[product_id]`, ne po naslijedjenom mapiranju.
// Rok potrosnje je po proizvodu (purchase_window_days).
// manual_fulfillment (premium_human) -> manual_orders. Pass -> izdaje -20% kupon (coupon_grants).
// Nepoznat proizvod -> log + 200 (bez entitlementa) da provider ne retry-a beskonacno (6.2);
// od 2026-08-17 takav dogadjaj TRAJNO ostaje u webhook_events pa se moze replayati (PAY-06).
// Svaki dogadjaj se zapisuje u inbox PRIJE obrade, a porijeklo (livemode, povezani racun)
// provjerava se prije ijednog upisa: potpis dokazuje samo znanje tajne (PAY-04/05).
// Racun se NE konfigurira (nema `STRIPE_ACCOUNT_ID`): create-checkout PaymentIntent uvijek stvara
// na vlastitom racunu kljuca, pa je svaki dogadjaj s poljem `account` tudji (acceptEvent).
// Odluke (potpis, parsiranje, klasifikacija, rok, kupon) su u testiranom coreu src/report/webhook.ts.
import { createClient } from 'npm:@supabase/supabase-js@2.110.2';
import { createWebhookHandler } from './handler.ts';
import { isRepairFree } from '../../../src/report/billing-mode.ts';

// Obrada dogadjaja zivi u ./handler.ts; ovdje su samo okolina i Supabase klijent.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
/**
 * Signing secret Stripe webhook endpointa (`whsec_...`).
 *
 * Prazno = potpis se ne moze provjeriti, pa `verifyStripeSignature` odbija SVE dogadjaje s
 * razlogom `missing_secret`. Namjerno fail-closed: tise propustanje bi znacilo da webhook prima
 * dogadjaje bilo koga, a da nitko ne zna da gate nije konfiguriran.
 */
const WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';

Deno.serve(
  createWebhookHandler({
    admin: () => createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } }),
    webhookSecret: WEBHOOK_SECRET,
    allowTestMode: Deno.env.get('STRIPE_ALLOW_TEST_MODE') === '1',
    rewardsEnabled: isRepairFree(Deno.env.get('REPAIR_FREE_MODE')),
  }),
);
