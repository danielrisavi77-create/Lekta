/**
 * Migracije 0218 do 0227 IZVRSENE u stvarnom Postgresu (PGlite): isti smoke koji db-smoke vrti kroz psql
 * (scripts/katedra-rpc-smoke.sql), uz mogucnost da se izvor jedne migracije prije izvrsenja zamijeni.
 * Vraca broj potvrdenih tvrdnji ili poruku prve koja je pala.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SMOKE = 'scripts/katedra-rpc-smoke.sql';

export interface Zamjena { datoteka: string; iz: string; u: string }
export interface IshodSmokea { tvrdnji: number; greska: string | null }

/**
 * Baza koja vec ima siri agentni ugovor (#57): sve migracije niza redom, svaka u svojoj transakciji kao kod
 * `supabase db push`. Vraca poruku prve koja padne i javljaju li se tragovi niza u bazi.
 */
export async function primijeniNadSirimUgovorom(): Promise<{ pala: string; greska: string; tragovi: number }> {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try {
    await db.exec(`begin; ${ugradi('scripts/katedra-rpc-setup.sql')}; commit; alter table public.agent_runs add column snapshot_consent_version text;`);
    const niz = readdirSync('supabase/migrations').filter((f) => f >= '0218_' && f < '0228_').sort();
    if (niz.length !== 10) throw new Error(`niz ima ${niz.length} migracija`);
    for (const f of niz) {
      try {
        await db.exec(`begin; ${readFileSync(join('supabase/migrations', f), 'utf8')}; commit;`);
      } catch (e) {
        await db.exec('rollback');
        const r = await db.query<{ n: number }>("select count(*)::int as n from pg_proc where proname in ('katedra_request_role', 'katedra_revoke_pass', 'reserve_material_payload')");
        return { pala: f, greska: e instanceof Error ? e.message : String(e), tragovi: r.rows[0]?.n ?? -1 };
      }
    }
    return { pala: '', greska: '', tragovi: -1 };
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

export async function pokreniKatedraRpcSmoke(zamjena?: Zamjena): Promise<IshodSmokea> {
  const sql = ugradi(SMOKE, zamjena);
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
