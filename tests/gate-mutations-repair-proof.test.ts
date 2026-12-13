// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { repairProofStatus, type ProofScore } from './helpers/repair-proof-status';

const source = readFileSync('tests/helpers/repair-proof-status.ts', 'utf8').replace(/\r\n/g, '\n');
const fail = { id: 'format.size.body', status: 'fail', earned: 1, max: 6 };
const pass = { ...fail, status: 'pass', earned: 6 };
const info = { ...fail, status: 'informational', earned: 0, max: 0 };
type Judge = typeof repairProofStatus;
const cases: [string, ProofScore | null, ProofScore | null, boolean, ReturnType<Judge>][] = [
  ['popravljeno', fail, pass, true, 'resolved'],
  ['bez mjerenja', null, pass, true, 'missing-before'],
  ['informativno', info, info, true, 'unscored'],
  ['vec ispravno', pass, pass, true, 'not-violated'],
  ['bez zahvata', fail, pass, false, 'not-applied'],
  ['nestalo', fail, null, true, 'different-check'],
  ['drugi ID', fail, { ...pass, id: 'format.font.dominant' }, true, 'different-check'],
  ['drugi maksimum', fail, { ...pass, max: 4, earned: 4 }, true, 'different-check'],
  ['manjak bodova', fail, { ...pass, earned: 5 }, true, 'unresolved'],
  ['upozorenje', fail, { ...pass, status: 'warn' }, true, 'unresolved'],
];

function problems(judge: Judge) {
  return cases.filter(([, before, after, applied, expected]) => judge(before, after, applied) !== expected)
    .map(([name]) => name);
}

// Uvijek isti primjeri i iste presude. Mijenja se samo izvor funkcije u privremenoj kopiji.
describe('dokaz popravka zahtijeva odstupanje, zahvat i puni prolaz istog ID-a', () => {
  it('stvarni kod prepoznaje sve pozitivne i negativne primjere', () => {
    expect(problems(repairProofStatus)).toEqual([]);
  });

  it('mutant bez poslužiteljske potvrde vrijednosti zaustavlja cijeli slučaj', async () => {
    vi.resetModules();
    vi.doMock('../src/repair/param-authority', () => ({
      resolveRequestParams: () => ({ source: 'client', params: {} }),
    }));
    try {
      const { proveProfileRepair } = await import('./helpers/profile-repair-proof');
      await expect(proveProfileRepair('fpzg-politologija-diplomski', 'graduate'))
        .rejects.toThrow('Nema potvrde poslužitelja za fpzg-politologija-diplomski--font');
    } finally {
      vi.doUnmock('../src/repair/param-authority');
      vi.resetModules();
    }
  });

  it.each([
    ['before.max <= 0', 'false', 'informativno'],
    ["before.earned >= before.max || !['fail', 'warn'].includes(before.status)", 'false', 'vec ispravno'],
    ['!changedByRule', 'false', 'bez zahvata'],
    ['after.id !== before.id', 'false', 'drugi ID'],
    ['after.max !== before.max', 'false', 'drugi maksimum'],
    ['after.earned === after.max', 'true', 'manjak bodova'],
    ["after.status === 'pass'", 'true', 'upozorenje'],
  ])('mutant %s = %s pada samo na %s', async (condition, replacement, name) => {
    expect(source.split(condition)).toHaveLength(2);
    const temp = mkdtempSync(join(tmpdir(), 'lekta-proof-'));
    try {
      const file = join(temp, 'judge.ts');
      writeFileSync(file, source.replace(condition, replacement));
      const mutant = await import(pathToFileURL(file).href);
      expect(problems(mutant.repairProofStatus)).toEqual([name]);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
