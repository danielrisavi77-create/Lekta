// @vitest-environment node
/**
 * Ugovor migracije 0213: sinkronizacija Katedrinog rukopisa. RLS ukljucen, klijent nema izravan
 * insert ni update (upis samo kroz RPC s optimisticnom konkurentnoscu), RPC je security definer
 * s fiksnim search_path, bez execute za anon i public, a brisanje racuna kaskadno brise kopije.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manuscriptSyncProblems } from './helpers/katedra-manuscript-sync';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = readFileSync(join(root, 'supabase', 'migrations', '0213_katedra_manuscript_sync.sql'), 'utf8');

describe('0213 katedra_manuscript_sync', () => {
  it('cisti baseline: nema problema', () => {
    expect(manuscriptSyncProblems(sql)).toEqual([]);
  });

  it('negativna kontrola: zakomentiran RLS ne prolazi', () => {
    const mutant = sql.replace('alter table public.katedra_manuscript_sync enable row level security;',
      '-- alter table public.katedra_manuscript_sync enable row level security;');
    expect(manuscriptSyncProblems(mutant)).toEqual(['rls']);
  });
});
