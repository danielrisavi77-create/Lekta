/**
 * MUTACIJA: popravak propadne nakon sto je isti rad analiziran po drugom studiju. Stari panel bi ga ponovno
 * poslao po starim pravilima. Zasebna datoteka jer svaki tok trajno trosi memoriju procesa (vidi `popravak-povratak`).
 */
import { describe, expect, it, vi } from 'vitest';
import { propaoPopravakDrugogProfila as tok } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

describe('propao popravak i promijenjen studij', () => {
  it.each(['500', '401', 'prekid veze'] as const)('%s: iz starog panela vise se ne salje', async (ishod) => {
    expect(await tok(undefined, ishod)).toEqual([]);
  }, 120_000);

  it('uz isti studij ponovni pokusaj radi iz istog panela', async () => {
    expect(await tok(undefined, '500', false)).toEqual([]);
  }, 120_000);

  it('bez zamjene panela stari ostaje i ne salje po novim pravilima', async () => {
    expect(await tok(["if(ishod==='failed'&&RP.repairSuperseded(poslan))noviPanel();", ''], '500')).not.toEqual([]);
  }, 120_000);
});
