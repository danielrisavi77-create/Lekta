/**
 * MUTACIJE: rad se promijeni dok otkljucavanje, popravak ili lijeni kod jos traju (analiza, traka i pregled).
 *
 * Mjeri se ponasanje prave stranice (`helpers/zastarjeli-rad.ts`): stvarni `app.ts` nema problema, a
 * kopija s vracenim starim kodom obara tocno svoj tok. Svaki tok iznova ucita cijeli `app.ts`, a proces
 * tu memoriju ne vraca: svi tokovi u jednoj datoteci probili su 2 GB (master 2026-12-24), zato su cetiri.
 */
import { describe, expect, it, vi } from 'vitest';
import { provjeraCekaAnalizu, skokNaNalaz, trakaPreporuke, type Izmjena } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const TOKOVI: ReadonlyArray<readonly [ime: string, tok: (i?: Izmjena) => Promise<string[]>, izmjena: Izmjena, problem: string | string[]]> = [
  ['provjera popravka ne prekida glavnu analizu', provjeraCekaAnalizu,
    ['    await Promise.allSettled([_glavna,_spec.promise]); // ne prekidaj analizu koju korisnik ceka\n', ''],
    ['provjera popravka krenula je usred glavne analize']],
  ['traka preporuke pokazuje samo odgovor za sadasnji rezultat', trakaPreporuke,
    ["appBaseUrl:location.origin||'',mountEl:okvir,", "appBaseUrl:location.origin||'',mountEl:el,"],
    'traka sadrzi stari odgovor: odgovor 1;odgovor 2;'],
  ['skok na nalaz vrijedi samo za svoj pregled', skokNaNalaz,
    ["if(!doc||!ctx||_previewCtx!==ctx)return;", 'if(!doc||!ctx)return;'],
    'stari skok izveden je u novom pregledu'],
];

describe('rad se promijeni dok tok jos traje: analiza, traka i pregled', () => {
  it.each(TOKOVI)('%s', async (_ime, tok, izmjena, problem) => {
    expect(await tok(), 'stvarni kod').toEqual([]);
    expect(await tok(izmjena), 'vracen stari kod').toEqual([problem].flat());
  }, 120_000);

  it('kontrola: bez promjene rada skok oznaci nalaz', async () => {
    expect(await skokNaNalaz(undefined, false)).toEqual([]);
  }, 120_000);
});
