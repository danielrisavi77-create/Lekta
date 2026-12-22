/**
 * MUTACIJE: rad se promijeni dok otkljucavanje, popravak ili lijeni kod jos traju.
 *
 * Mjeri se ponasanje prave stranice (`helpers/zastarjeli-rad.ts`): stvarni `app.ts` nema problema, a
 * kopija s vracenim starim kodom obara tocno svoj tok.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  otkljucavanje, provjeraLokalnogPopravka, provjeraServerskogPopravka, skokNaNalaz, slanjeMaknutog, trakaPreporuke,
  type Izmjena,
} from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const TOKOVI: ReadonlyArray<readonly [ime: string, tok: (i?: Izmjena) => Promise<string[]>, izmjena: Izmjena, problem: string]> = [
  ['otkljucani izvjestaj ostaje uz svoj rad', otkljucavanje,
    ["r.fullReport=out.report;r.fullReportSlotId=out.slotId||null;if(r===currentResult){renderResult(r);", 'currentResult.fullReport=out.report;currentResult.fullReportSlotId=out.slotId||null;if(currentResult){renderResult(currentResult);'],
    'izvjestaj prvoga rada prikazan uz drugi'],
  ['maknuti rad se ne salje na popravak', slanjeMaknutog,
    ['   if(r!==currentResult||selectedDocx!==file)return; // rad je u medjuvremenu maknut: ne salje se\n', ''],
    'maknuti rad je poslan na popravak'],
  ['serverski popravak se provjerava profilom svojeg izvjestaja', provjeraServerskogPopravka,
    ['analyzeDocxOffThread(f,analyzed,r.settings,()=>{},{skipFinalDelay:true})', 'analyzeDocxOffThread(f,analyzedProfile,r.settings,()=>{},{skipFinalDelay:true})'],
    'popravljeni rad provjeren tudjim profilom'],
  ['lokalni popravak se provjerava profilom svojeg izvjestaja', provjeraLokalnogPopravka,
    ['analyzeDocxOffThread(f,analyzed,r.settings,()=>{});', 'analyzeDocxOffThread(f,analyzedProfile,r.settings,()=>{});'],
    'lokalni popravak provjeren tudjim profilom'],
  ['traka preporuke pokazuje samo odgovor za sadasnji rezultat', trakaPreporuke,
    ["appBaseUrl:location.origin||'',mountEl:okvir,", "appBaseUrl:location.origin||'',mountEl:el,"],
    'traka sadrzi stari odgovor: odgovor 1;odgovor 2;'],
  ['skok na nalaz vrijedi samo za svoj pregled', skokNaNalaz,
    ["if(!doc||!ctx||_previewCtx!==ctx)return;", 'if(!doc||!ctx)return;'],
    'stari skok izveden je u novom pregledu'],
];

describe('rad se promijeni dok tok jos traje', () => {
  it.each(TOKOVI)('%s', async (_ime, tok, izmjena, problem) => {
    expect(await tok(), 'stvarni kod').toEqual([]);
    expect(await tok(izmjena), 'vracen stari kod').toEqual([problem]);
  }, 120_000);

  it('kontrola: bez promjene rada izvjestaj se prikaze, rad se posalje, a skok oznaci nalaz', async () => {
    expect(await otkljucavanje(undefined, false)).toEqual([]);
    expect(await slanjeMaknutog(undefined, false)).toEqual([]);
    expect(await skokNaNalaz(undefined, false)).toEqual([]);
  }, 120_000);
});
