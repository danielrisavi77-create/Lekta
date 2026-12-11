// @vitest-environment node
/**
 * Mutacije garda migracije 0214 (sigurnost zapisa potvrde mentorova dopustenja). Svaki mutant
 * mijenja IZVOR migracije u privremenoj kopiji i gard mora javiti tocno ocekivani problem.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiAckGuardProblems } from './helpers/katedra-ai-ack-guard';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const izvor = readFileSync(join(root, 'supabase', 'migrations', '0214_katedra_ai_ack_guard.sql'), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'katedra-ai-ack-mut-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function mutiraj(ime: string, iz: string, u: string): string {
  if (izvor.split(iz).length !== 2) throw new Error(`mutant ${ime}: uzorak nije u izvoru tocno jednom`);
  const put = join(dir, `${ime}.sql`);
  writeFileSync(put, izvor.replace(iz, u));
  return readFileSync(put, 'utf8');
}

const mutanti: Array<[string, string, string, string[]]> = [
  ['bez-definera', 'security definer\nset search_path = public, pg_temp\nas $$\ndeclare\n  uid', 'security invoker\nas $$\ndeclare\n  uid', ['definer']],
  ['bez-trajnog', 'if uid is null or not public.academic_suite_is_permanent_user() then', 'if uid is null then', ['trajni racun']],
  ['bez-verzije', "if p_statement_version is distinct from 'mentor-ai-v1' then", 'if false then', ['verzija izjave']],
  ['bez-vlasnika', 'where k.user_id = uid and (k.project_id = p_project_id', 'where (k.project_id = p_project_id', ['vlasnik']],
  ['klijentsko-vrijeme', "'at', to_char(now() at time zone 'utc'", "'at', to_char(clock_timestamp() at time zone 'utc'", ['posluziteljsko vrijeme']],
  ['guc-ne-resetira', "perform set_config('katedra.ai_ack_writer', '', true);", 'perform 1;', ['guc']],
  ['anon-execute', 'text[], text) to authenticated;', 'text[], text) to authenticated, anon;', ['anon execute']],
  ['postgres-zaobilazi', "or current_user = 'service_role' then", "or current_user in ('service_role', 'postgres') then", ['iznimka okidaca']],
  ['okidac-definer', 'returns trigger\nlanguage plpgsql\n', 'returns trigger\nlanguage plpgsql\nsecurity definer\n', ['okidac definer']],
  ['upsert-bez-usporedbe', 'where k.user_id = new.user_id and k.guest_project_id = new.guest_project_id;', 'where false;', ['upsert usporedba']],
  ['samo-update', 'before insert or update on public.katedra_projects', 'before update on public.katedra_projects', ['registracija okidaca']],
];

describe('mutacije: katedra_ai_ack_guard', () => {
  it.each(mutanti)('%s', (ime, iz, u, ocekivano) => {
    expect(aiAckGuardProblems(mutiraj(ime, iz, u))).toEqual(ocekivano);
  });
});
