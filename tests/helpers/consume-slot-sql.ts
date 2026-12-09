/**
 * L2 (audit naplate 2026-12): consume_slot_and_bind iz 0211 IZVRSEN u stvarnom Postgresu (PGlite) nad
 * bazom iz stvarnih migracija (BASE_MIGRATIONS + 0207). Mjeri: pravo jedne vrste rada ne veze slot druge
 * vrste (ni NULL vrste), ista vrsta i dalje trosi tocno jedan slot, vlasnik SECURITY DEFINER funkcije
 * je `postgres` i kad migraciju primijeni druga uloga, search_path je prazan, javne uloge nemaju
 * EXECUTE, a drugi prolaz migracije ne mijenja stanje. Vraca popis problema; prazan je cisto.
 */
import type { PGlite } from '@electric-sql/pglite';
import { USER_A, V1_MIGRATION, baseDatabase, readMigration } from './monetizacija-v1-sql';

export const CONSUME_SLOT_MIGRATION = '0211_consume_slot_work_type.sql';

type Row = Record<string, unknown>;

async function one(db: PGlite, sql: string, params: unknown[] = []): Promise<Row | undefined> {
  return (await db.query<Row>(sql, params)).rows[0];
}

async function pravo(db: PGlite, workType: string, order: string): Promise<string> {
  const r = await one(db, `insert into public.entitlements (user_id, work_type, slots_total, order_id, provider, purchase_expires_at, product_id)
                           values ($1, $2, 1, $3, 'stripe', now() + interval '60 days', $4) returning id`, [USER_A, workType, order, `slot_${workType}`]);
  return String(r?.id);
}

/** Poziv RPC-a; vraca 'ok:<work_type slota>' ili poruku greske. */
async function trosi(db: PGlite, entitlementId: string, workType: string | null): Promise<string> {
  try {
    const r = await one(db, `select (s).work_type as wt from (select public.consume_slot_and_bind($1::uuid, $2::uuid, $3::text, '{"titleNorm":"rad"}'::jsonb, 'rad', now() + interval '14 days') as s) x`,
      [entitlementId, USER_A, workType]);
    return `ok:${String(r?.wt)}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function iskoristeno(db: PGlite, id: string): Promise<number> {
  return Number((await one(db, 'select slots_used from public.entitlements where id = $1', [id]))?.slots_used);
}

export async function consumeSlotProblems(sql: string = readMigration(CONSUME_SLOT_MIGRATION)): Promise<string[]> {
  const problems: string[] = [];
  const db = await baseDatabase();
  try {
    await db.query('insert into auth.users (id) values ($1)', [USER_A]);
    await db.exec(readMigration(V1_MIGRATION));
    // Funkcija iz 0007 pripada DRUGOJ ulozi i tu migraciju primjenjuje ta uloga: `create or replace`
    // cuva vlasnika, pa se izricit vlasnik tek tada razlikuje od slucajnog.
    await db.exec(`create role lekta_tudji_migrator superuser nologin;
      alter function public.consume_slot_and_bind(uuid, uuid, text, jsonb, text, timestamptz, text, smallint) owner to lekta_tudji_migrator;
      set role lekta_tudji_migrator;`);
    const prije = await one(db, `select pg_get_userbyid(proowner) as vlasnik from pg_proc where proname = 'consume_slot_and_bind'`);
    if (prije?.vlasnik !== 'lekta_tudji_migrator') problems.push(`generator: funkcija prije 0211 pripada ${String(prije?.vlasnik)}, ne tudjoj ulozi`);
    await db.exec(sql);
    await db.exec(sql); // drugi prolaz: idempotencija
    await db.exec('reset role');

    const seminarsko = await pravo(db, 'seminarski', 'pi_sem');
    const doktorsko = await pravo(db, 'doktorski', 'pi_dok');

    const krivaVrsta = await trosi(db, seminarsko, 'doktorski');
    if (krivaVrsta !== 'no_slot_available') problems.push(`seminarsko pravo za doktorski slot: ${krivaVrsta}, ocekivano no_slot_available`);
    if ((await iskoristeno(db, seminarsko)) !== 0) problems.push('seminarsko pravo potroseno za doktorski slot');
    const bezVrste = await trosi(db, seminarsko, null);
    if (bezVrste !== 'no_slot_available') problems.push(`NULL vrsta rada: ${bezVrste}, ocekivano no_slot_available`);

    // Kontrola: ista vrsta i dalje trosi tocno jedan slot (gard ne prolazi tako da odbija sve).
    const ista = await trosi(db, doktorsko, 'doktorski');
    if (ista !== 'ok:doktorski') problems.push(`ista vrsta rada: ${ista}, ocekivano ok:doktorski`);
    if ((await iskoristeno(db, doktorsko)) !== 1) problems.push('ista vrsta rada nije potrosila tocno jedan slot');
    const drugiPut = await trosi(db, doktorsko, 'doktorski');
    if (drugiPut !== 'no_slot_available') problems.push(`potroseno pravo: ${drugiPut}, ocekivano no_slot_available`);

    const f = (await db.query<Row>(`select pg_get_userbyid(p.proowner) as vlasnik, p.prosecdef, p.proconfig
                                      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                     where n.nspname = 'public' and p.proname = 'consume_slot_and_bind'`)).rows;
    if (f.length !== 1) {
      problems.push(`consume_slot_and_bind: ocekivana tocno jedna funkcija, nadjeno ${f.length}`);
    } else {
      if (f[0].vlasnik !== 'postgres') problems.push(`consume_slot_and_bind: vlasnik je ${String(f[0].vlasnik)}, ne postgres`);
      if (f[0].prosecdef !== true) problems.push('consume_slot_and_bind: nije SECURITY DEFINER');
      const config = Array.isArray(f[0].proconfig) ? (f[0].proconfig as string[]) : [];
      if (!config.includes('search_path=""')) problems.push(`consume_slot_and_bind: search_path nije izricito prazan (${JSON.stringify(f[0].proconfig)})`);
    }
    for (const uloga of ['anon', 'authenticated', 'public']) {
      const r = await one(db, `select has_function_privilege($1, 'public.consume_slot_and_bind(uuid, uuid, text, jsonb, text, timestamptz, text, smallint)', 'EXECUTE') as moze`, [uloga]);
      if (r?.moze !== false) problems.push(`consume_slot_and_bind: ${uloga} ima EXECUTE`);
    }
  } finally {
    await db.close();
  }
  return problems;
}
