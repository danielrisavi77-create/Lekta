/**
 * MUTACIJE: rad se promijeni dok otkljucavanje, popravak ili lijeni kod jos traju (slanje i provjera popravka).
 *
 * Mjeri se ponasanje prave stranice (`helpers/zastarjeli-rad.ts`): stvarni `app.ts` nema problema, a
 * kopija s vracenim starim kodom obara tocno svoj tok. Svaki tok iznova ucita cijeli `app.ts`, a proces
 * tu memoriju ne vraca: svi tokovi u jednoj datoteci probili su 2 GB (master 2026-12-24), zato su cetiri.
 */
import { describe, expect, it, vi } from 'vitest';
import { provjeraLokalnogPopravka, provjeraServerskogPopravka, slanjeMaknutog, type Izmjena } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const TOKOVI: ReadonlyArray<readonly [ime: string, tok: (i?: Izmjena) => Promise<string[]>, izmjena: Izmjena, problem: string | string[]]> = [
  ['maknuti rad se ne salje na popravak', slanjeMaknutog,
    ['   if(poslan.result!==currentResult||selectedDocx!==poslan.file||RP.repairSuperseded(poslan))return; // maknut rad ili druge postavke: ne salje se\n', ''],
    'maknuti rad je poslan na popravak'],
  ['serverski popravak se provjerava profilom svojeg izvjestaja', provjeraServerskogPopravka,
    ['type:DOCX_MIME});const res: any=await analyzeDocxOffThread(f,analyzed,r.settings', 'type:DOCX_MIME});const res: any=await analyzeDocxOffThread(f,analyzedProfile,r.settings'],
    'popravljeni rad provjeren tudjim profilom'],
  ['lokalni popravak se provjerava profilom svojeg izvjestaja', provjeraLokalnogPopravka,
    ['analyzeDocxOffThread(f,analyzed,r.settings,()=>{});return res?', 'analyzeDocxOffThread(f,analyzedProfile,r.settings,()=>{});return res?'],
    'lokalni popravak provjeren tudjim profilom'],
];

describe('rad se promijeni dok tok jos traje: slanje i provjera popravka', () => {
  it.each(TOKOVI)('%s', async (_ime, tok, izmjena, problem) => {
    expect(await tok(), 'stvarni kod').toEqual([]);
    expect(await tok(izmjena), 'vracen stari kod').toEqual([problem].flat());
  }, 120_000);

  it('kontrola: bez promjene rada rad se posalje', async () => {
    expect(await slanjeMaknutog(undefined, false)).toEqual([]);
  }, 120_000);
});
