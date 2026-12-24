/**
 * MUTACIJE: rad se promijeni dok otkljucavanje, popravak ili lijeni kod jos traju (otkljucani izvjestaj).
 *
 * Mjeri se ponasanje prave stranice (`helpers/zastarjeli-rad.ts`): stvarni `app.ts` nema problema, a
 * kopija s vracenim starim kodom obara tocno svoj tok. Svaki tok iznova ucita cijeli `app.ts`, a proces
 * tu memoriju ne vraca: svi tokovi u jednoj datoteci probili su 2 GB (master 2026-12-24), zato su cetiri.
 */
import { describe, expect, it, vi } from 'vitest';
import { otkljucavanje, otkljucavanjeIstogRada, type Izmjena } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const TOKOVI: ReadonlyArray<readonly [ime: string, tok: (i?: Izmjena) => Promise<string[]>, izmjena: Izmjena, problem: string | string[]]> = [
  ['otkljucani izvjestaj ostaje uz svoj rad', otkljucavanje,
    ["r.fullReport=out.report;r.fullReportSlotId=out.slotId||null;if(r===currentResult&&$('#progressView').classList.contains('hidden')){renderResult(r);", 'currentResult.fullReport=out.report;currentResult.fullReportSlotId=out.slotId||null;if(currentResult){renderResult(currentResult);'],
    'izvjestaj prvoga rada prikazan uz drugi'],
  ['otkljucani izvjestaj prelazi na novi rezultat istoga rada', otkljucavanjeIstogRada,
    ["m=n&&n!==r?await RP.takeUnlockedReport(n,resultFile):''", "m=''"],
    ['izvjestaj nije prikazan na novom rezultatu', 'nema poruke o otkljucanom izvjestaju']],
  ['otkljucani izvjestaj ceka novu analizu istoga rada', (i) => otkljucavanjeIstogRada(i, 'tijekom nove analize'),
    ['const otkljucan=await RP.takeUnlockedReport(result,docxFile);', "const otkljucan='';"],
    ['izvjestaj nije prikazan na novom rezultatu', 'nema poruke o otkljucanom izvjestaju']],
];

describe('rad se promijeni dok tok jos traje: otkljucani izvjestaj', () => {
  it.each(TOKOVI)('%s', async (_ime, tok, izmjena, problem) => {
    expect(await tok(), 'stvarni kod').toEqual([]);
    expect(await tok(izmjena), 'vracen stari kod').toEqual([problem].flat());
  }, 120_000);

  it('izvjestaj po drugim postavkama ne prelazi na novi rezultat, nego trazi novi klik', async () => {
    expect(await otkljucavanjeIstogRada(undefined, 'poslije nove analize', 'graduate')).toEqual([]);
    expect(await otkljucavanjeIstogRada(undefined, 'tijekom nove analize', 'graduate')).toEqual([]);
  }, 120_000);

  it('kontrola: bez promjene rada izvjestaj se prikaze', async () => {
    expect(await otkljucavanje(undefined, false)).toEqual([]);
  }, 120_000);
});
