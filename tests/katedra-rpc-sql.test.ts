// @vitest-environment node
/** 0218 do 0228 nad oba pocetna stanja; negativne kontrole nad izvorom su u gate-mutations-katedra-rpc. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { katalogNakonNiza, pokreniKatedraRpcSmoke } from './helpers/katedra-rpc-sql';
import { ROK_SQL } from './helpers/monetizacija-mutations';

describe('Katedra RPC (0218 do 0228)', () => {
  it.each(['master', 'produkcija'] as const)('izvrseni smoke je cist i mjeri sve tvrdnje: %s', async (stanje) => {
    const tvrdnje = readFileSync('scripts/katedra-rpc-assertions.sql', 'utf8').match(/^(reset role; )?select pg_temp\.(eq|pada)\(/gm)?.length ?? 0;
    const ishod = await pokreniKatedraRpcSmoke(undefined, stanje);
    expect(ishod.greska).toBeNull();
    expect(tvrdnje).toBeGreaterThan(200);
    expect(ishod.tvrdnji).toBeGreaterThanOrEqual(tvrdnje);
  }, ROK_SQL);

  it('cista baza i produkcija zavrse na istom katalogu, a drugi prolaz ga ne mijenja', async () => {
    const [prvi, drugi] = await katalogNakonNiza('master', 2);
    const [produkcija] = await katalogNakonNiza('produkcija');
    expect(prvi!.length).toBeGreaterThan(300);
    expect(drugi).toEqual(prvi);
    expect(produkcija).toEqual(prvi);
  }, ROK_SQL);

  it('db-smoke vrti smoke i provjeru istodobnosti nad oba pocetna stanja', () => {
    const wf = readFileSync('.github/workflows/db-smoke.yml', 'utf8').replace(/\r/g, '');
    expect(wf).toMatch(/^\s+run: psql -v ON_ERROR_STOP=1 -f scripts\/katedra-rpc-smoke\.sql$/m);
    expect(wf).toMatch(/^\s+run: psql -v ON_ERROR_STOP=1 -f scripts\/katedra-rpc-smoke-produkcija\.sql$/m);
    expect(wf).toMatch(/^\s+run: bash scripts\/katedra-rpc-concurrency-check\.sh$/m);
    expect(wf).toMatch(/^\s+run: bash scripts\/katedra-rpc-concurrency-check\.sh scripts\/katedra-rpc-setup-produkcija\.sql$/m);
  });
});
