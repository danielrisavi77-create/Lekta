/**
 * MUTACIJE: rad se promijeni dok otkljucavanje, popravak ili lijeni kod jos traju (popravak istoga rada).
 *
 * Mjeri se ponasanje prave stranice (`helpers/zastarjeli-rad.ts`): stvarni `app.ts` nema problema, a
 * kopija s vracenim starim kodom obara tocno svoj tok. Svaki tok iznova ucita cijeli `app.ts`, a proces
 * tu memoriju ne vraca: svi tokovi u jednoj datoteci probili su 2 GB (master 2026-12-24), zato su cetiri.
 */
import { describe, expect, it, vi } from 'vitest';
import { popravakIstogRada, type Izmjena } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const TOKOVI: ReadonlyArray<readonly [ime: string, tok: (i?: Izmjena) => Promise<string[]>, izmjena: Izmjena, problem: string | string[]]> = [
  ['isti rad ne dobiva drugi popravak dok prvi traje', popravakIstogRada,
    [' const poslan=r===currentResult?await RP.sentRepairFor<any,RepairPanelHandle>(selectedDocx):null;', ' const poslan: any=null;'],
    ['novi panel nudi slanje ispocetka']],
  ['popravak gotov tijekom nove analize ostaje dostupan', (i) => popravakIstogRada(i, 'tijekom nove analize'),
    ["RP.settleSentRepair(poslan,!repairOutcomeUnknown&&poslan.result===currentResult&&!$('#resultView').classList.contains('hidden'));", 'RP.settleSentRepair(poslan,true);'],
    ['novi panel nudi slanje ispocetka']],
];

describe('rad se promijeni dok tok jos traje: popravak istoga rada', () => {
  it.each(TOKOVI)('%s', async (_ime, tok, izmjena, problem) => {
    expect(await tok(), 'stvarni kod').toEqual([]);
    expect(await tok(izmjena), 'vracen stari kod').toEqual([problem].flat());
  }, 120_000);

  it('drugi rad ne dobiva tudji popravak, a prvi ga po povratku ima', async () => {
    expect(await popravakIstogRada(undefined, 'poslije nove analize', true)).toEqual([]);
  }, 120_000);
});
