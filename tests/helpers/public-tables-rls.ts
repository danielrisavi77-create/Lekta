/**
 * Svaka tablica koju Lektine migracije stvore mora imati ukljucen RLS.
 *
 * Supabase sve tablice sheme public izlaze kroz REST s anon kljucem i zadanim privilegijama za `anon` i
 * `authenticated`, pa je tablica bez RLS-a javno citljiva i pisiva. Mjeri se KATALOG baze nakon svih
 * migracija izvrsenih redom u PGliteu, ne tekst: tekst ne vidi `execute format(...)`, preimenovanje ni
 * kasniji `disable row level security`.
 *
 * Migracija koja se ne izvrsi obara mjerenje (nema preskakanja). Zamjene okoline su samo ono sto
 * Supabase daje, a PGlite nema: sheme auth/storage/cron, uloge, te ekstenzije `vector` i `pg_cron`
 * (nijedna tablica nema stupac tipa `vector`; da ga dobije, migracija bi ovdje pala).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export interface Migration { file: string; sql: string }

const MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', 'supabase', 'migrations');

/** Sheme okoline; tablice u njima stvara Supabase (ovdje zamjena), ne Lektine migracije. */
const ENV_SCHEMAS = ['auth', 'storage', 'cron', 'extensions'];

const SUPABASE_ENV = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema extensions;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, is_anonymous boolean default false, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create function auth.role() returns text language sql stable as $$ select null::text $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  create function storage.allow_any_operation(expected_operations text[]) returns boolean language sql stable as $$ select false $$;
  create schema cron;
  create table cron.job (jobid bigint, jobname text, schedule text, command text);
  create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
  create function cron.unschedule(a text) returns boolean language sql as $$ select true $$;
`;

function forPglite(sql: string): string {
  return sql
    .replace(/if not exists \(\s*select 1 from pg_extension where extname = 'pg_cron'\s*\) then/g, 'if false then')
    .replace(/create extension if not exists (?:pg_cron|vector)\b[^;]*;/gi, '');
}

export function loadMigrations(): Migration[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
    .map((file) => ({ file, sql: readFileSync(join(MIGRATIONS_DIR, file), 'utf8').replace(/\r\n?/g, '\n') }));
}

export async function supabaseLikeDatabase(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  await db.exec(SUPABASE_ENV);
  return db;
}

export async function applyMigrations(db: PGlite, migrations: readonly Migration[]): Promise<void> {
  for (const m of migrations) {
    try {
      await db.exec(forPglite(m.sql));
    } catch (e) {
      throw new Error(`${m.file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/** Tablice izvan shema okoline, s podatkom je li RLS ukljucen. */
export async function tablesWithRls(db: PGlite): Promise<{ table: string; rls: boolean }[]> {
  const r = await db.query<{ table: string; rls: boolean }>(
    `select n.nspname || '.' || c.relname as "table", c.relrowsecurity as rls
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and n.nspname <> 'information_schema' and n.nspname not like 'pg\\_%'
        and n.nspname <> all ($1) order by 1`,
    [ENV_SCHEMAS],
  );
  return r.rows;
}

export async function rlsProblems(db: PGlite): Promise<string[]> {
  return (await tablesWithRls(db)).filter((t) => !t.rls).map((t) => `${t.table}: RLS nije ukljucen`);
}
