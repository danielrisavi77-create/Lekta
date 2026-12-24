// @vitest-environment node
/** Edge funkcija cleanup-katedra-payloads: redoslijed baza, Storage, potvrda i nijedan lazni uspjeh. */
import { describe, expect, it } from 'vitest';
import { cleanupKatedraPayloads, type CleanupClient } from '../supabase/functions/cleanup-katedra-payloads/handler';

const red = (i: number, bucket = 'katedra-temporary-materials') =>
  ({ manifest_id: `m${i}`, storage_bucket: bucket, storage_path: `p${i}`, manifest_path: `p${i}.manifest.json` });

function klijent(opt: { redovi?: ReturnType<typeof red>[]; storageGreska?: boolean; ostaje?: boolean; listGreska?: boolean; siroce?: string[]; sirocadOstaje?: boolean }) {
  const pozivi: string[] = [];
  const zapisi: Record<string, unknown>[] = [];
  let uRedu = opt.redovi ?? [];
  let siroce = opt.siroce ?? [];
  const db: CleanupClient = {
    rpc: async (ime, p) => {
      pozivi.push(ime);
      if (ime === 'list_pending_agent_payload_deletions') return { data: uRedu, error: opt.listGreska ? {} : null };
      if (ime === 'find_orphan_katedra_payload_objects') return { data: siroce.map((n) => ({ object_name: n })), error: null };
      if (ime === 'record_agent_payload_deletion_failure') { zapisi.push(p); return { data: null, error: null }; }
      const ids = p.p_manifest_ids as string[];
      if (!opt.ostaje) uRedu = uRedu.filter((r) => !ids.includes(r.manifest_id));
      return { data: [{ deleted: opt.ostaje ? 0 : ids.length }], error: null };
    },
    storage: { from: () => ({ remove: async (putevi) => { pozivi.push(`remove:${putevi.join(',')}`); if (!opt.sirocadOstaje) siroce = siroce.filter((n) => !putevi.includes(n)); return { error: opt.storageGreska ? {} : null }; } }) },
  };
  return { db, pozivi, zapisi };
}

describe('cleanup-katedra-payloads', () => {
  it('brise tijelo i manifest, pa tek onda potvrduje', async () => {
    const { db, pozivi } = klijent({ redovi: [red(1)] });
    expect(await cleanupKatedraPayloads(db)).toEqual({ ok: true, listed: 1, deleted: 1, orphans: 0 });
    expect(pozivi).toEqual(['list_pending_agent_payload_deletions', 'remove:p1,p1.manifest.json', 'finalize_agent_payload_deletions', 'find_orphan_katedra_payload_objects']);
  });
  it('prazan red ne dira Storage', async () => {
    const { db, pozivi } = klijent({});
    expect(await cleanupKatedraPayloads(db)).toEqual({ ok: true, listed: 0, deleted: 0, orphans: 0 });
    expect(pozivi.some((x) => x.startsWith('remove'))).toBe(false);
  });
  it('pad Storagea ne potvrduje brisanje', async () => {
    const { db, pozivi } = klijent({ redovi: [red(1)], storageGreska: true });
    expect(await cleanupKatedraPayloads(db)).toMatchObject({ ok: false, error: 'remove_failed', deleted: 0 });
    expect(pozivi).not.toContain('finalize_agent_payload_deletions');
  });
  it('datoteka koja je ostala nije uspjeh i ne vrti petlju', async () => {
    const { db, pozivi } = klijent({ redovi: [red(1)], ostaje: true });
    expect(await cleanupKatedraPayloads(db)).toMatchObject({ ok: false, error: 'finalize_failed' });
    expect(pozivi.filter((x) => x === 'list_pending_agent_payload_deletions')).toHaveLength(1);
  });
  it('tvrdokoran redak ne sprjecava ciscenje datoteka bez retka, a ishod ostaje neuspjeh', async () => {
    for (const [opt, error] of [[{ ostaje: true }, 'finalize_failed'], [{ redovi: [red(1, 'repair')] }, 'remove_failed']] as const) {
      const { db, pozivi, zapisi } = klijent({ redovi: [red(1)], siroce: ['a/b/x'], ...opt, ...('redovi' in opt ? { redovi: [...opt.redovi] } : {}) });
      expect(await cleanupKatedraPayloads(db)).toEqual({ ok: false, listed: 1, deleted: 0, orphans: 1, error });
      expect(pozivi).toContain('remove:a/b/x');
      expect(zapisi).toEqual([{ p_manifest_ids: ['m1'], p_error_code: error }]);
    }
  });
  it('datoteke bez retka brise, a tvrdokornu ne proglasava obrisanom', async () => {
    const { db, pozivi } = klijent({ siroce: ['a/b/x', 'a/b/y'] });
    expect(await cleanupKatedraPayloads(db)).toEqual({ ok: true, listed: 0, deleted: 0, orphans: 2 });
    expect(pozivi).toContain('remove:a/b/x,a/b/y');
    expect(await cleanupKatedraPayloads(klijent({ siroce: ['a/b/x'], sirocadOstaje: true }).db))
      .toEqual({ ok: false, listed: 0, deleted: 0, orphans: 0, error: 'orphan_remove_failed' });
  });
  it('nedostupan red i tudi bucket padaju zatvoreno', async () => {
    expect(await cleanupKatedraPayloads(klijent({ listGreska: true }).db)).toMatchObject({ ok: false, error: 'list_failed' });
    const tudi = klijent({ redovi: [red(1, 'repair')] });
    expect(await cleanupKatedraPayloads(tudi.db)).toMatchObject({ ok: false });
    expect(tudi.pozivi.some((x) => x.startsWith('remove'))).toBe(false);
  });
});
