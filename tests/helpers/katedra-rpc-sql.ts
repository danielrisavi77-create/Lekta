/**
 * Migracije 0218 do 0225 IZVRSENE u stvarnom Postgresu (PGlite): isti smoke koji db-smoke vrti kroz psql
 * (scripts/katedra-rpc-smoke.sql), uz mogucnost da se izvor jedne migracije prije izvrsenja zamijeni.
 * Vraca broj potvrdenih tvrdnji ili poruku prve koja je pala.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SMOKE = 'scripts/katedra-rpc-smoke.sql';

export interface Zamjena { datoteka: string; iz: string; u: string }
export interface IshodSmokea { tvrdnji: number; greska: string | null }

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
