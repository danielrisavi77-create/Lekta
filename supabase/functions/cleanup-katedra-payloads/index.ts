// Lekta Edge Function: cleanup-katedra-payloads (Deno, Supabase).
// Brise istekle (najkasnije 72 sata) i povucene Katedrine privremene kopije iz Storagea i to potvrduje u
// bazi. Okida je pg_cron (raspored je u komentaru migracije 0225). verify_jwt=false; stiti je dedicirana
// tajna KATEDRA_PAYLOAD_CLEANUP_CRON_SECRET, fail-closed, nikad service role kljuc.
import { createClient } from 'npm:@supabase/supabase-js@2.110.2';
import { isCronAuthorized } from '../_shared/cron-auth.ts';
import { cleanupKatedraPayloads, type CleanupClient } from './handler.ts';

const CRON_SECRET = Deno.env.get('KATEDRA_PAYLOAD_CLEANUP_CRON_SECRET');

Deno.serve(async (req: Request) => {
  const json = (body: unknown, status: number): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!isCronAuthorized(req, CRON_SECRET)) return json({ error: 'unauthorized' }, 401);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const result = await cleanupKatedraPayloads(admin as unknown as CleanupClient);
    if (!result.ok) console.error('[cleanup-katedra-payloads]', result.error, result.listed, result.deleted, result.orphans);
    return json(result, result.ok ? 200 : 502);
  } catch (e) {
    console.error('[cleanup-katedra-payloads]', e instanceof Error ? e.name : 'unknown');
    return json({ error: 'internal' }, 500);
  }
});
