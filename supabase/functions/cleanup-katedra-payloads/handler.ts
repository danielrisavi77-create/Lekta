/**
 * Fizicko brisanje isteklih i povucenih Katedrinih privremenih kopija (0225).
 *
 * Redoslijed je ugovor: baza prvo zatvori pristup (deleted_at), zatim Storage API brise datoteke, a baza
 * potvrduje samo ono cega u storage.objects vise nema. Pad bilo kojeg koraka ostavlja redak u redu.
 */
export interface PayloadRow {
  manifest_id: string;
  storage_bucket: string;
  storage_path: string;
  manifest_path: string;
}

export interface CleanupClient {
  rpc(name: string, params: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  storage: { from(bucket: string): { remove(paths: string[]): PromiseLike<{ error: unknown }> } };
}

export interface CleanupResult {
  ok: boolean;
  listed: number;
  deleted: number;
  error?: 'list_failed' | 'remove_failed' | 'finalize_failed';
}

const BUCKET = 'katedra-temporary-materials';
const BATCH = 500;
const MAX_ROUNDS = 10;

export async function cleanupKatedraPayloads(db: CleanupClient): Promise<CleanupResult> {
  let listed = 0;
  let deleted = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const pending = await db.rpc('list_pending_agent_payload_deletions', {});
    if (pending.error || !Array.isArray(pending.data)) return { ok: false, listed, deleted, error: 'list_failed' };
    const rows = pending.data as PayloadRow[];
    if (rows.length === 0) break;
    listed += rows.length;

    // Drugi bucket u ovoj tablici ne postoji; redak koji ga ipak ima ne smije dovesti do tudeg brisanja.
    if (rows.some((r) => r.storage_bucket !== BUCKET)) return { ok: false, listed, deleted, error: 'remove_failed' };
    const removed = await db.storage.from(BUCKET).remove(rows.flatMap((r) => [r.storage_path, r.manifest_path]));
    if (removed.error) return { ok: false, listed, deleted, error: 'remove_failed' };

    const done = await db.rpc('finalize_agent_payload_deletions', { p_manifest_ids: rows.map((r) => r.manifest_id) });
    const n = Array.isArray(done.data) ? Number((done.data[0] as { deleted?: unknown } | undefined)?.deleted) : NaN;
    if (done.error || !Number.isFinite(n)) return { ok: false, listed, deleted, error: 'finalize_failed' };
    deleted += n;
    // Storage je javio uspjeh, a datoteka je ostala: ne tvrdi uspjeh i ne vrti se u krug.
    if (n < rows.length) return { ok: false, listed, deleted, error: 'finalize_failed' };
    if (rows.length < BATCH) break;
  }
  return { ok: true, listed, deleted };
}
