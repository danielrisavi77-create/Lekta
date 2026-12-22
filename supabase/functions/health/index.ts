// Lekta Edge Function: health (Deno, Supabase).
//
// Provjera zivosti serverskih putova za vanjski uptime monitor (pre-launch checklist P1 8-3).
//
// PREPISANO 2026-08-17 (audit OPS-01, OPS-02, OPS-03). Prijasnja verzija je za SVAKI zahtjev
// osim OPTIONS vracala 200 sa `status: 'ok'`, a nije dirala nijednu ovisnost. Posljedica: monitor
// je javljao "zdravo" i kad je baza bila nedostupna, i kad je bio pogresno konfiguriran (npr.
// slao POST umjesto GET). Endpoint koji ne moze pasti ne mjeri nista osim da Edge runtime radi.
//
// Sada:
//   - metode osim GET/HEAD/OPTIONS dobiju 405, pa krivo konfiguriran monitor bude vidljiv;
//   - provjerava se BAZA, jer bez nje ne radi nijedan placeni put;
//   - odgovor nosi verziju i commit, pa se iz ispada moze odmah reci sto je bilo deployano;
//   - kad ovisnost padne, HTTP status je 503, jer 200 uz `status: 'degraded'` u tijelu vecina
//     monitora ne gleda i ispad bi opet prosao neopazeno.
//
// `?ops=1` (T54) uz to vraca brojke za dojavu vlasniku. Trazi `Authorization: Bearer
// <OPS_STATUS_TOKEN>`; bez postavljene ili uz prekratku tajnu uvijek je 401 i baza se ne dira.
// Javni odgovor bez tog parametra je nepromijenjen.
import { isCronAuthorized } from '../_shared/cron-auth.ts';
import { readOpsStatus, type OpsStatus } from '../_shared/ops-status.ts';

import { isRepairFree } from '../../../src/report/billing-mode.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
/** Postavlja ih deploy; prazno znaci "nepoznato", nikad izmisljena vrijednost. */
const RELEASE = Deno.env.get('LEKTA_RELEASE') ?? '';
const COMMIT = Deno.env.get('LEKTA_COMMIT') ?? '';

/**
 * Nacin naplate, da objava moze usporediti posluzitelja s paketom (scripts/check-billing-mode.mjs). Javno je
 * ionako vidljivo iz ponasanja; vrijednosti kljuceva se ne odaju, samo jesu li postavljeni.
 */
const REPAIR_FREE = isRepairFree(Deno.env.get('REPAIR_FREE_MODE'));
const STRIPE_READY = ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET']
  .every((k) => (Deno.env.get(k) ?? '').trim() !== '');

/** Tajna kraca od 32 znaka vrijedi kao nepostavljena (fail-closed). */
const OPS_TOKEN = Deno.env.get('OPS_STATUS_TOKEN') ?? '';
const OPS_TOKEN_MIN = 32;

/** Kratak timeout: health koji visi je jednako beskoristan kao health koji uvijek kaze ok. */
const DEP_TIMEOUT_MS = 3000;

type DepResult = { ok: boolean; detail?: string };

/**
 * Najjeftiniji dokaz da je PostgREST ziv i da baza odgovara.
 *
 * Namjerno se ne cita nijedna aplikacijska tablica: health je javan (verify_jwt=false), pa ne
 * smije postati besplatan upit nad podacima. Zove se `public.health_ping()` (migracija 0103),
 * funkcija bez argumenata koja ne dira nijednu tablicu i vraca `true`.
 *
 * NE KORISTITI korijen PostgREST-a (`GET /rest/v1/`): od 2026 prima iskljucivo `service_role`
 * kljuc i na anon vraca 401, pa je health mjesecima javljao `degraded` uz posve zdravu bazu
 * (izmjereno 2026-09-07, `post-deploy-smoke` crven 40 puta zaredom). Odgovor se i PROVJERAVA,
 * ne samo status: 200 s necim drugim u tijelu znaci da je odgovorio posrednik, ne Postgres.
 */
async function checkDatabase(): Promise<DepResult> {
  if (!SUPABASE_URL || !ANON_KEY) return { ok: false, detail: 'not_configured' };
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/health_ping`, {
      method: 'POST',
      headers: {
        apikey: ANON_KEY,
        Authorization: `Bearer ${ANON_KEY}`,
        'content-type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(DEP_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, detail: `http_${res.status}` };
    const text = (await res.text()).trim();
    return text === 'true' ? { ok: true } : { ok: false, detail: 'neocekivan_odgovor' };
  } catch (e) {
    return { ok: false, detail: e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

/** Klijent sa service role kljucem nastaje samo ovdje, nakon provjere tajne; javni put ga nema. */
async function opsStatus(): Promise<OpsStatus | null> {
  try {
    const { createClient } = await import('npm:@supabase/supabase-js@2.110.2');
    const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });
    return await readOpsStatus(admin, {
      freeMode: REPAIR_FREE,
      freeTotalCap: Deno.env.get('REPAIR_FREE_TOTAL_DAILY_CAP'),
    }, Date.now());
  } catch (e) {
    console.error('[health] ops', e);
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response(JSON.stringify({ status: 'error', error: 'method_not_allowed' }), {
      status: 405,
      headers: { ...CORS, 'content-type': 'application/json', allow: 'GET, HEAD, OPTIONS' },
    });
  }

  const wantsOps = new URL(req.url).searchParams.get('ops') === '1';
  if (wantsOps && !isCronAuthorized(req, OPS_TOKEN.length >= OPS_TOKEN_MIN ? OPS_TOKEN : '')) {
    return new Response(JSON.stringify({ status: 'error', error: 'unauthorized' }), {
      status: 401,
      headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const database = await checkDatabase();
  const healthy = database.ok;

  const body = {
    status: healthy ? 'ok' : 'degraded',
    service: 'lekta',
    release: RELEASE || null,
    commit: COMMIT || null,
    dependencies: { database },
    billing: { repair: REPAIR_FREE ? 'free' : 'paid', checkout: !REPAIR_FREE && STRIPE_READY ? 'open' : 'closed' },
    time: new Date().toISOString(),
    ...(wantsOps ? { ops: healthy ? await opsStatus() : null } : {}),
  };

  return new Response(JSON.stringify(body), {
    status: healthy ? 200 : 503,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
});
