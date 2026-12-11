// @vitest-environment node
/**
 * Mutacije garda migracije 0213 (privatnost rukopisa). Svaki mutant mijenja IZVOR migracije
 * u privremenoj kopiji i gard mora javiti tocno ocekivani problem.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manuscriptSyncProblems } from './helpers/katedra-manuscript-sync';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const izvor = readFileSync(join(root, 'supabase', 'migrations', '0213_katedra_manuscript_sync.sql'), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'katedra-sync-mut-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function mutiraj(ime: string, iz: string, u: string): string {
  if (!izvor.includes(iz)) throw new Error(`mutant ${ime}: uzorak ne postoji u izvoru`);
  const put = join(dir, `${ime}.sql`);
  writeFileSync(put, izvor.replace(iz, u));
  return readFileSync(put, 'utf8');
}

const mutanti: Array<[string, string, string, string[]]> = [
  ['izravni-update', 'grant select, delete on table public.katedra_manuscript_sync to authenticated;',
    'grant select, insert, update, delete on table public.katedra_manuscript_sync to authenticated;', ['izravni upis']],
  ['anon-execute', 'text, text, text, timestamptz) to authenticated;', 'text, text, text, timestamptz) to authenticated, anon;', ['anon execute']],
  ['bez-definera', 'security definer\nset search_path = public, pg_temp', 'security invoker', ['definer']],
  ['bez-trajnog', 'if uid is null or not public.academic_suite_is_permanent_user() then', 'if uid is null then', ['trajni racun']],
  ['bez-konflikta', 'if current_row.revision <> p_base_revision then', 'if false then', ['konflikt']],
  ['bez-brisanja-racuna', "'repair_attempt_log', 'katedra_manuscript_sync', 'katedra_manuscript_sync_optout'", "'repair_attempt_log', 'katedra_manuscript_sync_optout'", ['brisanje racuna']],
  ['bez-brisanja-odjave', ", 'katedra_manuscript_sync_optout'\n", "\n", ['brisanje odjave']],
  ['bez-odjave', 'o.opted_out_at >= p_consent_at', 'false', ['odjava']],
  ['bez-granice', ">= 50 then", ">= 50000000 then", ['granica redaka']],
  ['revizija-od-1', 'values (uid, p_project_key, (extract(epoch from clock_timestamp()) * 1000)::bigint,', 'values (uid, p_project_key, 1,', ['revizija pri ponovnom stvaranju']],
  ['bez-kaskade', 'references auth.users(id) on delete cascade', 'references auth.users(id)', ['kaskada brisanja']],
];

describe('mutacije: katedra_manuscript_sync', () => {
  it.each(mutanti)('%s', (ime, iz, u, ocekivano) => {
    expect(manuscriptSyncProblems(mutiraj(ime, iz, u))).toEqual(ocekivano);
  });
});
