// @vitest-environment node
/** 0218 do 0227: baseline smokea; negativne kontrole nad izvorom su u gate-mutations-katedra-rpc. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pokreniKatedraRpcSmoke, primijeniNadSirimUgovorom } from './helpers/katedra-rpc-sql';
import { ROK_SQL } from './helpers/monetizacija-mutations';

describe('Katedra RPC (0218 do 0227)', () => {
  it('izvrseni smoke je cist i mjeri sve tvrdnje', async () => {
    const tvrdnje = readFileSync('scripts/katedra-rpc-assertions.sql', 'utf8').match(/^select pg_temp\.(eq|pada)\(/gm)?.length ?? 0;
    const ishod = await pokreniKatedraRpcSmoke();
    expect(ishod.greska).toBeNull();
    expect(tvrdnje).toBeGreaterThan(80);
    expect(ishod.tvrdnji).toBeGreaterThanOrEqual(tvrdnje);
  }, ROK_SQL);

  it('baza sa sirim agentnim ugovorom (#57) staje na 0218, bez ijednog traga', async () => {
    const ishod = await primijeniNadSirimUgovorom();
    expect(ishod.pala).toBe('0218_katedra_uloga_poziva.sql');
    expect(ishod.greska).toContain('KATEDRA_0218');
    expect(ishod.tragovi).toBe(0);
  }, ROK_SQL);

  it('db-smoke vrti smoke i provjeru istodobnosti', () => {
    const wf = readFileSync('.github/workflows/db-smoke.yml', 'utf8').replace(/\r/g, '');
    expect(wf).toMatch(/^\s+run: psql -v ON_ERROR_STOP=1 -f scripts\/katedra-rpc-smoke\.sql$/m);
    expect(wf).toMatch(/^\s+run: bash scripts\/katedra-rpc-concurrency-check\.sh$/m);
  });
});
