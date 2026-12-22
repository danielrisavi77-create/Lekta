// Lekta Edge Function: generate-report (Deno, Supabase).
// Spec: docs/MONETIZATION_AND_ANTI_ABUSE.md sekcija 5. Tanki omotac: auth i I/O nad bazom,
// a odluku donosi CISTA, testirana logika iz src/report/slot-logic.ts (npm run check je
// pokriva). Server racuna otisak iz ISTOG payloada iz kojeg gradi izvjestaj, pa lazirani
// otisak ne moze dobiti koristan izvjestaj za tudji slot. Pravo pristupa je serverska odluka.
//
// Napomena: ovo se izvodi u Supabase Deno runtimeu, ne u klijentskom `npm run check`.
// Logika je verificirana preko cistih modula; ovdje je samo glue (HTTP, JWT, SQL).
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'npm:@supabase/supabase-js@2.110.2';

import { corsHeadersFor } from '../_shared/cors.ts';
import { computeFingerprint } from '../../../src/fingerprint/fingerprint.ts';
import { isBillableWorkType } from '../../../src/report/billable-work-type.ts';
import { readAccessRows, type AccessDb } from '../../../src/report/entitlement-access.ts';
import { buildFullReport } from '../../../src/report/report.ts';
import { decideReportAccess, PAID_CAP_STATUSES } from '../../../src/report/slot-logic.ts';
import { isRepairFree } from '../../../src/report/billing-mode.ts';
import { resolveDailyCap } from '../../../src/report/partner.ts';
import { coverageTierForStatus } from '../../../src/report/guarantee.ts';
import { friendRewardCaller, tryGrantFriendReferralReward } from '../_shared/grant-friend-referral-reward.ts';
import { hashClientIpSalted, requireTrustedClientIp } from '../_shared/hash-ip.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const DAILY_CAP = Number(Deno.env.get('DAILY_CAP') ?? '30');
// Nagrade se dodjeljuju samo dok naplata ne radi (odluka vlasnika 2026-12-22, src/report/billing-mode.ts).
const REWARDS_ENABLED = isRepairFree(Deno.env.get('REPAIR_FREE_MODE'));
// Soljeni IP hash: isti salt kao redeem-referral-signup, da anti-fraud usporedba u
// grant-referrer-reward (referred_ip_hash vs report_generations.ip_hash) uopce moze pogoditi.
// Bez dediciranog IP_HASH_SALT derivira se stabilan salt iz service-role kljuca (hash-ip.ts),
// pa ip_hash nikad nije nesoljen (security-02).
const IP_HASH_SALT = Deno.env.get('IP_HASH_SALT') ?? '';

// Dopusteno CORS porijeklo (SEC-05): produkcijska domena; override preko ALLOWED_ORIGIN (zarezom
// odvojeno). Localhost je uvijek dopusten (dev). Reflektira se u corsHeadersFor (nikad '*'), isti
// obrazac kao faculty-request/preflight-start.
const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGIN') ?? 'https://lektahr.netlify.app')
  .split(',').map((s) => s.trim()).filter(Boolean);

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// T84 XFF: nepouzdan ili nedostajuci klijentski IP odbija se 403 prije svega ostalog (OPTIONS prolazi).
Deno.serve(requireTrustedClientIp(async (req: Request) => {
 const cors = corsHeadersFor(req.headers.get('Origin'), ALLOWED_ORIGINS);
 const json = (body: unknown, status = 200): Response =>
   new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });
 try {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // 1. auth: prijavljen korisnik (Supabase JWT)
  const authHeader = req.headers.get('Authorization') ?? '';
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  const { data: userData } = await admin.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
  const user = userData?.user;
  if (!user) return json({ error: 'unauthorized' }, 401);

  // input guard (P0 5.4): odbij predimenzioniran ili maliciozno napuhan payload prije obrade
  const MAX_BODY = 512 * 1024;
  const clen = Number(req.headers.get('content-length') ?? '0');
  if (clen && clen > MAX_BODY) return json({ error: 'payload_too_large' }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: 'payload_too_large' }, 413);
  let body: any = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  if (!body || !isBillableWorkType(body.workType) || !body.parsedStructure || !body.analysisResult) {
    return json({ error: 'bad_request' }, 400);
  }
  // kapiraj velicinu nizova (predimenzioniran payload -> 413, ne rusi funkciju)
  const withinCap = (a: unknown, n: number) => !Array.isArray(a) || a.length <= n;
  const ps = body.parsedStructure ?? {}, ar = body.analysisResult ?? {};
  if (
    !withinCap(ps.headings, 5000) ||
    !withinCap(ps.paragraphs, 20000) ||
    !withinCap(ar.checks, 4000) ||
    !withinCap(ar.details?.checks, 4000) ||
    !withinCap(ar.issues, 6000)
  ) {
    return json({ error: 'payload_too_large' }, 413);
  }
  const workType = body.workType;
  const now = new Date().toISOString();

  // 3. otisak iz payloada (serverski)
  const fingerprint = computeFingerprint(body.parsedStructure);

  // partner cap (sekcija 7): aktivan partner dobiva svoj daily_cap, inace retail DAILY_CAP
  const { data: partner } = await admin
    .from('partner_accounts')
    .select('status, daily_cap')
    .eq('user_id', user.id)
    .maybeSingle();
  const dailyCap = resolveDailyCap(
    partner ? { status: (partner as any).status, dailyCap: (partner as any).daily_cap } : null,
    DAILY_CAP,
  );

  // dohvat konteksta + odluka; re-runnable jer friend referral moze stvoriti entitlement pa se ponovi
  const decide = async () => {
  // Slotovi i prava zajednickim citanjem (entitlement-access.ts, snapshot prozora s prava).
  const [access, recent] = await Promise.all([
    // supabase-js klijent je strukturni nadskup AccessDb, ali je njegov tip predubok za izravnu
    // usporedbu (TS2589), pa ide kroz unknown.
    readAccessRows(admin as unknown as AccessDb, user.id, workType, now),
    admin
      .from('report_generations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .in('status', PAID_CAP_STATUSES)
      .gt('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString()),
  ]);

  // Greska upita NIJE "nema prava": bez ove provjere bi npr. dvosmislena ugradnja (PGRST201)
  // placenom korisniku vratila 402 i ponudila mu da plati ponovno.
  if (!access.ok) {
    throw new Error(`entitlement_lookup_failed: ${access.error}`);
  }

  // Necitljiv broj nije nula (fail-closed): bez njega se dnevni strop ne moze primijeniti.
  if (recent.error || typeof recent.count !== 'number') {
    throw new Error(`paid_count_failed: ${recent.error?.message ?? 'count null'}`);
  }

  return decideReportAccess(
    {
      now,
      workType,
      fingerprint,
      activeSlots: access.activeSlots,
      entitlements: access.entitlements,
      recentGenerationCount: recent.count,
    },
    { dailyCap },
  );
  };

  let decision = await decide();
  // Referral (pozovi-prijatelja, 0013): prijatelj s aktivnim signupom dobiva prvu provjeru
  // besplatno (interni entitlement), pa se odluka PONOVI (sad postoji slot). Bez signupa ostaje
  // payment_required. Nagrada NIJE coupon_grant nego entitlement (generate-report gleda samo te).
  if (REWARDS_ENABLED && decision.decision === 'payment_required') {
    const friend = await tryGrantFriendReferralReward(admin, user.id, workType, friendRewardCaller(user));
    if (friend.granted) decision = await decide();
  }

  const ipHash = await hashClientIpSalted(req.headers, IP_HASH_SALT, SERVICE_ROLE);
  const log = (status: string, slotId: string | null) =>
    admin.from('report_generations').insert({
      user_id: user.id,
      slot_id: slotId,
      doc_fingerprint: fingerprint,
      ip_hash: ipHash,
      status,
    });

  if (decision.decision === 'rate_limited') {
    await log('rate_limited', null);
    return json({ error: 'rate_limited' }, 429);
  }

  if (decision.decision === 'payment_required') {
    await log('denied', null);
    return json({ error: 'payment_required', workType: decision.workType }, 402);
  }

  let slotId: string;
  if (decision.decision === 'recheck') {
    slotId = decision.slotId;
    await log('recheck', slotId);
  } else {
    // new_slot: atomsko trosenje entitlementa + bind slota (zastita od racea)
    const label = (fingerprint.titleNorm || 'rad').slice(0, 60);
    // tier snapshot na slotu (sekcija 10): iz statusa profila u trenutku vezivanja
    const coverageTier = coverageTierForStatus(body.analysisResult?.profileStatus);
    const profileRef = body.analysisResult?.details?.profileDefinitionId ?? body.analysisResult?.profile ?? null;
    const { data: slot, error } = await admin.rpc('consume_slot_and_bind', {
      p_entitlement_id: decision.entitlementId,
      p_user_id: user.id,
      p_work_type: workType,
      p_fingerprint: fingerprint,
      p_label: label,
      p_slot_expires_at: decision.newSlot.slotExpiresAt,
      p_profile_ref: profileRef,
      p_coverage_tier: coverageTier,
    });
    if (error || !slot) {
      await log('denied', null);
      return json({ error: 'payment_required', workType }, 402);
    }
    slotId = (slot as any).id;
    await log('new_slot', slotId);
  }

  const traceToken = await sha256Hex(`${slotId}.${now}.${user.id}`);
  const report = buildFullReport(body.analysisResult, { traceToken });
  return json({ report, slotId, fingerprint }, 200);
 } catch (e) {
  console.error('[generate-report]', e); // Supabase Edge Function logovi = error tracking (P0 8-1)
  return json({ error: 'internal' }, 500);
 }
}));
