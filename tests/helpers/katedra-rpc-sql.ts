/**
 * Migracije 0218 do 0228 IZVRSENE u stvarnom Postgresu (PGlite): isti smoke koji db-smoke vrti kroz psql
 * (scripts/katedra-rpc-smoke.sql), uz mogucnost da se izvor jedne migracije prije izvrsenja zamijeni.
 * Vraca broj potvrdenih tvrdnji ili poruku prve koja je pala.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Zamjena { datoteka: string; iz: string; u: string }
export interface IshodSmokea { tvrdnji: number; greska: string | null }

/** Pocetna stanja: cista baza iz mastera i produkcija, koja vec ima 0104 do 0114 iz PR-a #57. */
export const POCETNA_STANJA = {
  master: { setup: 'scripts/katedra-rpc-setup.sql', smoke: 'scripts/katedra-rpc-smoke.sql' },
  produkcija: { setup: 'scripts/katedra-rpc-setup-produkcija.sql', smoke: 'scripts/katedra-rpc-smoke-produkcija.sql' },
} as const;
export type PocetnoStanje = keyof typeof POCETNA_STANJA;

/** Funkcije (tijelo, ovlasti, postavke), stupci, ogranicenja, indeksi, okidaci, politike i prava tablica. */
const KATALOG = `
  select 'fn ' || p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || p.prosecdef || ' ' || coalesce(p.proconfig::text, '') || ' ' || coalesce(p.proacl::text, '') || ' ' || pg_get_function_result(p.oid) as red
    from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  union all select 'stupac ' || a.attrelid::regclass || ' ' || a.attnum || ' ' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    from pg_attribute a join pg_class c on c.oid = a.attrelid and c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attnum > 0 and not a.attisdropped
  union all select 'ogranicenje ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'indeks ' || indexdef from pg_indexes where schemaname = 'public'
  union all select 'okidac ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'politika ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || permissive || ' ' || roles::text || ' ' || cmd || ' ' || coalesce(qual, '') || ' / ' || coalesce(with_check, '') from pg_policies
  union all select 'tablica ' || oid::regclass || ' ' || relrowsecurity || ' ' || coalesce(relacl::text, '') from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace
  order by 1`;

/**
 * Niz 0218 do 0228, svaka migracija u svojoj transakciji kao kod `supabase db push`, nad zadanim pocetnim
 * stanjem. Vraca katalog nakon svakog od `prolaza`.
 */
export async function katalogNakonNiza(stanje: PocetnoStanje, prolaza = 1, zamjena?: Zamjena): Promise<string[][]> {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try {
    await db.exec(`begin; ${ugradi(POCETNA_STANJA[stanje].setup)}; commit;`);
    const niz = readdirSync('supabase/migrations').filter((f) => f >= '0218_' && f < '0229_').sort();
    if (niz.length !== 11) throw new Error(`niz ima ${niz.length} migracija`);
    const katalozi: string[][] = [];
    for (let i = 0; i < prolaza; i += 1) {
      for (const f of niz) await db.exec(`begin; ${ugradi(`supabase/migrations/${f}`, zamjena)}; commit;`);
      katalozi.push((await db.query<{ red: string }>(KATALOG)).rows.map((r) => r.red));
    }
    return katalozi;
  } finally {
    await db.close();
  }
}

/** Tekst datoteke s ugradenim `\i` datotekama; psql naredba `\set` nema znacenje izvan psql-a. */
function ugradi(put: string, zamjena?: Zamjena): string {
  let tekst = readFileSync(join(process.cwd(), put), 'utf8').replace(/\r\n?/g, '\n');
  if (zamjena && put.endsWith(`/${zamjena.datoteka}`)) {
    if (tekst.split(zamjena.iz).length !== 2) throw new Error(`mutant: uzorak nije tocno jednom u ${zamjena.datoteka}`);
    tekst = tekst.replace(zamjena.iz, () => zamjena.u);
  }
  return tekst.replace(/^\\set .*$/gm, '').replace(/^\\i (\S+)$/gm, (_, dijete: string) => ugradi(dijete, zamjena));
}

export async function pokreniKatedraRpcSmoke(zamjena?: Zamjena, stanje: PocetnoStanje = 'master'): Promise<IshodSmokea> {
  const sql = ugradi(POCETNA_STANJA[stanje].smoke, zamjena);
  const db = await PGlite.create({ extensions: { pgcrypto } });
  let tvrdnji = 0;
  try {
    await db.exec(sql, { onNotice: (n) => { if (n.message?.startsWith('ok: ')) tvrdnji += 1; } });
    return { tvrdnji, greska: null };
  } catch (e) {
    return { tvrdnji, greska: e instanceof Error ? e.message : String(e) };
  } finally {
    await db.close();
  }
}
