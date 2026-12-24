/**
 * Fizicko brisanje isteklih i povucenih Katedrinih privremenih kopija (0225).
 *
 * Redoslijed je ugovor: baza prvo zatvori pristup (deleted_at), zatim Storage API brise datoteke, a baza
 * potvrduje samo ono cega u storage.objects vise nema. Pad bilo kojeg koraka ostavlja redak u redu.
 * Zatim nestaju datoteke bez zivog retka (obrisan projekt ili korisnik, ostaci prije 0224).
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
  orphans: number;
  error?: 'list_failed' | 'remove_failed' | 'finalize_failed' | 'orphan_list_failed' | 'orphan_remove_failed';
}

const BUCKET = 'katedra-temporary-materials';
const BATCH = 500;
const MAX_ROUNDS = 10;

type Counts = Pick<CleanupResult, 'listed' | 'deleted' | 'orphans'>;
type CleanupError = NonNullable<CleanupResult['error']>;

/**
 * Oba dijela uvijek rade: redak cija datoteka ne da obrisati ne smije zauvijek zaustaviti ciscenje datoteka
 * bez retka. Greska se pamti (prva) i cijeli prolaz se na kraju javlja neuspjesnim.
 */
export async function cleanupKatedraPayloads(db: CleanupClient): Promise<CleanupResult> {
  const counts: Counts = { listed: 0, deleted: 0, orphans: 0 };
  const pendingError = await cleanupPending(db, counts);
  const orphanError = await cleanupOrphans(db, counts);
  const error = pendingError ?? orphanError;
  return error ? { ok: false, ...counts, error } : { ok: true, ...counts };
}

/** Upisuje deletion_error na retke koji jos nisu potvrdeni, da se tvrdokoran redak moze naci. Pad zapisa ne mijenja ishod. */
async function noteFailure(db: CleanupClient, ids: string[], code: CleanupError): Promise<CleanupError> {
  try {
    await db.rpc('record_agent_payload_deletion_failure', { p_manifest_ids: ids, p_error_code: code });
  } catch { /* ishod ostaje neuspjeh */ }
  return code;
}

async function cleanupPending(db: CleanupClient, counts: Counts): Promise<CleanupError | undefined> {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const pending = await db.rpc('list_pending_agent_payload_deletions', {});
    if (pending.error || !Array.isArray(pending.data)) return 'list_failed';
    const rows = pending.data as PayloadRow[];
    if (rows.length === 0) return undefined;
    counts.listed += rows.length;
    const ids = rows.map((r) => r.manifest_id);

    // Drugi bucket u ovoj tablici ne postoji; redak koji ga ipak ima ne smije dovesti do tudeg brisanja.
    if (rows.some((r) => r.storage_bucket !== BUCKET)) return noteFailure(db, ids, 'remove_failed');
    const removed = await db.storage.from(BUCKET).remove(rows.flatMap((r) => [r.storage_path, r.manifest_path]));
    if (removed.error) return noteFailure(db, ids, 'remove_failed');

    const done = await db.rpc('finalize_agent_payload_deletions', { p_manifest_ids: ids });
    const n = Array.isArray(done.data) ? Number((done.data[0] as { deleted?: unknown } | undefined)?.deleted) : NaN;
    if (done.error || !Number.isFinite(n)) return noteFailure(db, ids, 'finalize_failed');
    counts.deleted += n;
    // Storage je javio uspjeh, a datoteka je ostala: ne tvrdi uspjeh i ne vrti se u krug.
    if (n < rows.length) return noteFailure(db, ids, 'finalize_failed');
    if (rows.length < BATCH) return undefined;
  }
  return undefined;
}

async function cleanupOrphans(db: CleanupClient, counts: Counts): Promise<CleanupError | undefined> {
  let previous = new Set<string>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const found = await db.rpc('find_orphan_katedra_payload_objects', { p_limit: BATCH });
    if (found.error || !Array.isArray(found.data)) return 'orphan_list_failed';
    const names = (found.data as Array<{ object_name?: unknown }>).map((r) => r.object_name).filter((n): n is string => typeof n === 'string');
    // Ista datoteka nakon javljenog uspjeha znaci da nije obrisana.
    const stuck = names.filter((n) => previous.has(n)).length;
    if (stuck > 0) {
      counts.orphans -= stuck;
      return 'orphan_remove_failed';
    }
    if (names.length === 0) return undefined;
    const removed = await db.storage.from(BUCKET).remove(names);
    if (removed.error) return 'orphan_remove_failed';
    counts.orphans += names.length;
    previous = new Set(names);
  }
  return undefined;
}
