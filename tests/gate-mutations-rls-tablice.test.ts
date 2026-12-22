// @vitest-environment node
/**
 * Opci gard: nijedna tablica iz migracija ne smije ostati bez RLS-a, uz mutacije koje ga obaraju.
 * Jedna baza za sve (sve migracije traju oko 6 s); mutacija je migracija dodana na kraj niza, sto je i
 * stvarni oblik kvara.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations, loadMigrations, rlsProblems, supabaseLikeDatabase, tablesWithRls } from './helpers/public-tables-rls';

let db: PGlite;

beforeAll(async () => {
  db = await supabaseLikeDatabase();
  await applyMigrations(db, loadMigrations());
}, 120_000);
afterAll(async () => { await db?.close(); });

describe('RLS na svakoj tablici iz migracija', () => {
  it('nakon svih migracija svaka tablica ima RLS (baseline)', async () => {
    const tables = await tablesWithRls(db);
    // Prazan ili krnji katalog ne smije proci kao cist.
    expect(tables.length).toBeGreaterThan(60);
    expect(tables.map((t) => t.table)).toEqual(expect.arrayContaining(['public.entitlements', 'public.repair_jobs', 'public.analytics_events']));
    expect(await rlsProblems(db)).toEqual([]);
  });

  it('mutacije: nova tablica bez RLS-a, i kad je stvori dinamicki SQL, te naknadno iskljucen RLS obaraju gard', async () => {
    await applyMigrations(db, [{ file: '9001_mutacija.sql', sql: `
      create table public.mutacija_nova (id int);
      do $$ begin execute format('create table public.%I (id int)', 'mutacija_dinamicka'); end $$;
      alter table public.repair_jobs disable row level security;` }]);
    expect(await rlsProblems(db)).toEqual([
      'public.mutacija_dinamicka: RLS nije ukljucen',
      'public.mutacija_nova: RLS nije ukljucen',
      'public.repair_jobs: RLS nije ukljucen',
    ]);
  });

  it('migracija koja se ne izvrsi obara mjerenje umjesto da se preskoci', async () => {
    await expect(applyMigrations(db, [{ file: '9002_kriva.sql', sql: 'alter table public.ne_postoji enable row level security;' }]))
      .rejects.toThrow(/^9002_kriva\.sql: /);
  });
});
