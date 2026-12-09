// @vitest-environment node
/**
 * Mutacije garda L2 (audit naplate 2026-12): 0211 se mijenja u memoriji i izvrsava u PGliteu; svaka
 * mutacija mora oboriti gard tocnim problemom. Baseline je u tests/consume-slot-sql.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { CONSUME_SLOT_MIGRATION, consumeSlotProblems } from './helpers/consume-slot-sql';
import { readMigration } from './helpers/monetizacija-v1-sql';
import { ROK_SQL } from './helpers/monetizacija-mutations';

function mutiraj(od: string, u: string): string {
  const sql = readMigration(CONSUME_SLOT_MIGRATION);
  const mutated = sql.replace(od, u);
  expect(mutated, `mutacija nije primijenjena: ${od.slice(0, 60)}`).not.toBe(sql);
  return mutated;
}

describe('mutacije: 0211 consume_slot_and_bind', () => {
  it('bez uvjeta vrste rada (stanje 0007) obara gard', async () => {
    expect(await consumeSlotProblems(mutiraj('     and work_type = p_work_type\n', ''))).toEqual([
      'seminarsko pravo za doktorski slot: ok:doktorski, ocekivano no_slot_available',
      'seminarsko pravo potroseno za doktorski slot',
    ]);
  }, ROK_SQL);

  it('bez izricitog vlasnika obara gard', async () => {
    const p = await consumeSlotProblems(mutiraj('alter function public.consume_slot_and_bind(uuid, uuid, text, jsonb, text, timestamptz, text, smallint)\n  owner to postgres;\n', ''));
    expect(p).toEqual(['consume_slot_and_bind: vlasnik je lekta_tudji_migrator, ne postgres']);
  }, ROK_SQL);
});
