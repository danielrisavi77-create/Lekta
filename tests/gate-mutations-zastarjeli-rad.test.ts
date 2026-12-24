/**
 * MUTACIJE: rad se promijeni dok otkljucavanje, popravak ili lijeni kod jos traju.
 *
 * Mjeri se ponasanje prave stranice (`helpers/zastarjeli-rad.ts`): stvarni `app.ts` nema problema, a
 * kopija s vracenim starim kodom obara tocno svoj tok.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  otkljucavanje, otkljucavanjeIstogRada, popravakIstogRada, provjeraCekaAnalizu, provjeraLokalnogPopravka, provjeraServerskogPopravka, skokNaNalaz, slanjeMaknutog, slanjeUzAuth, trakaPreporuke,
  type Izmjena,
} from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const slanjeBezMreze = async (i?: Izmjena): Promise<string[]> => {
  const s = await slanjeUzAuth({ odgovor: () => { throw new TypeError('Failed to fetch'); } }, i);
  return s.prijavaOtvorena ? ['nedostupan posluzitelj prikazan kao potrebna prijava'] : [];
};

const TOKOVI: ReadonlyArray<readonly [ime: string, tok: (i?: Izmjena) => Promise<string[]>, izmjena: Izmjena, problem: string | string[]]> = [
  ['otkljucani izvjestaj ostaje uz svoj rad', otkljucavanje,
    ["r.fullReport=out.report;r.fullReportSlotId=out.slotId||null;if(r===currentResult&&$('#progressView').classList.contains('hidden')){renderResult(r);", 'currentResult.fullReport=out.report;currentResult.fullReportSlotId=out.slotId||null;if(currentResult){renderResult(currentResult);'],
    'izvjestaj prvoga rada prikazan uz drugi'],
  ['maknuti rad se ne salje na popravak', slanjeMaknutog,
    ['   if(poslan.result!==currentResult||selectedDocx!==poslan.file)return; // rad je u medjuvremenu maknut: ne salje se\n', ''],
    'maknuti rad je poslan na popravak'],
  ['otkljucani izvjestaj prelazi na novi rezultat istoga rada', otkljucavanjeIstogRada,
    ["m=n&&n!==r?await RP.takeUnlockedReport(n,resultFile):''", "m=''"],
    ['izvjestaj nije prikazan na novom rezultatu', 'nema poruke o otkljucanom izvjestaju']],
  ['otkljucani izvjestaj ceka novu analizu istoga rada', (i) => otkljucavanjeIstogRada(i, 'tijekom nove analize'),
    ['const otkljucan=await RP.takeUnlockedReport(result,docxFile);', "const otkljucan='';"],
    ['izvjestaj nije prikazan na novom rezultatu', 'nema poruke o otkljucanom izvjestaju']],
  ['isti rad ne dobiva drugi popravak dok prvi traje', popravakIstogRada,
    [' const poslan=r===currentResult?await RP.sentRepairFor<any,RepairPanelHandle>(selectedDocx):null;', ' const poslan: any=null;'],
    ['novi panel nudi slanje ispocetka']],
  ['popravak gotov tijekom nove analize ostaje dostupan', (i) => popravakIstogRada(i, 'tijekom nove analize'),
    ["RP.settleSentRepair(poslan,!repairOutcomeUnknown&&poslan.result===currentResult&&!$('#resultView').classList.contains('hidden'));", 'RP.settleSentRepair(poslan,true);'],
    ['novi panel nudi slanje ispocetka']],
  ['provjera popravka ne prekida glavnu analizu', provjeraCekaAnalizu,
    ['    await Promise.allSettled([_glavna,_spec.promise]); // ne prekidaj analizu koju korisnik ceka\n', ''],
    ['provjera popravka krenula je usred glavne analize']],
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
  ['prijava se otvara samo kad je potvrdjeno potrebna', slanjeBezMreze,
    ["if(failure==='sign_in_required'){openAuth(", 'if(failure){openAuth('],
    'nedostupan posluzitelj prikazan kao potrebna prijava'],
];

describe('rad se promijeni dok tok jos traje', () => {
  it.each(TOKOVI)('%s', async (_ime, tok, izmjena, problem) => {
    expect(await tok(), 'stvarni kod').toEqual([]);
    expect(await tok(izmjena), 'vracen stari kod').toEqual([problem].flat());
  }, 120_000);

  it('izvjestaj po drugim postavkama ne prelazi na novi rezultat, nego trazi novi klik', async () => {
    expect(await otkljucavanjeIstogRada(undefined, 'poslije nove analize', 'graduate')).toEqual([]);
    expect(await otkljucavanjeIstogRada(undefined, 'tijekom nove analize', 'graduate')).toEqual([]);
  }, 120_000);

  it('drugi rad ne dobiva tudji popravak, a prvi ga po povratku ima', async () => {
    expect(await popravakIstogRada(undefined, 'poslije nove analize', true)).toEqual([]);
  }, 120_000);

  it('kontrola: bez promjene rada izvjestaj se prikaze, rad se posalje, a skok oznaci nalaz', async () => {
    expect(await otkljucavanje(undefined, false)).toEqual([]);
    expect(await slanjeMaknutog(undefined, false)).toEqual([]);
    expect(await skokNaNalaz(undefined, false)).toEqual([]);
  }, 120_000);
});
