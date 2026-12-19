// @vitest-environment node
/** DAN-1654: popravak stila naslova nad CoreDoc. Mijenja vrstu bloka i razinu, nikad tekst. */
import { describe, expect, it } from 'vitest';
import { applyBlockEdits, blockTextsPreserved, invertBlockEdits, proposeHeadingFix } from '../src/core/index.ts';
import type { CoreBlock, CoreBlockEdit, CoreDoc } from '../src/core/index.ts';
import { once, withMutants } from './helpers/source-mutant';

const h = (index: number, text: string, level: number): CoreBlock => ({ index, kind: 'heading', text, level });
const p = (index: number, text: string): CoreBlock => ({ index, kind: 'paragraph', text });
const docOf = (...blocks: CoreBlock[]): CoreDoc => ({ blocks });
const texts = (d: CoreDoc) => d.blocks.map((b) => b.text);

describe('promocija odlomka u naslov', () => {
  it('numerirani odlomak "2. Metode" postaje naslov razine 1', () => {
    const doc = docOf(h(0, '1. Uvod', 1), p(1, 'Tijelo.'), p(2, '2. Metode'));
    const edits = proposeHeadingFix(doc, { block: 2 });
    expect(edits).toEqual([{ block: 2, before: { kind: 'paragraph' }, after: { kind: 'heading', level: 1 }, reason: 'promote-to-heading' }]);
  });
  it('razina iz "2.1" je 2', () => {
    const doc = docOf(h(0, '2. Metode', 1), p(1, '2.1 Uzorak ispitanika'));
    expect(proposeHeadingFix(doc, { block: 1 })[0]?.after).toEqual({ kind: 'heading', level: 2 });
  });
  it('razina se ne penje iznad prethodni+1', () => {
    const doc = docOf(h(0, '1. Uvod', 1), p(1, '2.1.1 Duboko'));
    expect(proposeHeadingFix(doc, { block: 1 })[0]?.after.level).toBe(2);
  });
  it('poznati naslov bez broja je razina 1', () => {
    expect(proposeHeadingFix(docOf(p(0, 'Zaključak')), { block: 0 })[0]?.after).toEqual({ kind: 'heading', level: 1 });
  });
});

describe('preskocena razina', () => {
  it('naslov razine 3 iza razine 1 dobiva 2', () => {
    const doc = docOf(h(0, '1. Uvod', 1), h(1, '1.1.1 Duboko', 3));
    const edits = proposeHeadingFix(doc, { block: 1 });
    expect(edits).toEqual([{ block: 1, before: { kind: 'heading', level: 3 }, after: { kind: 'heading', level: 2 }, reason: 'level' }]);
  });
  it('ispravan naslov se ne dira', () => {
    expect(proposeHeadingFix(docOf(h(0, '1. Uvod', 1), h(1, '1.1 Cilj', 2)), { block: 1 })).toEqual([]);
  });
});

describe('ugovor popravka', () => {
  const doc = docOf(h(0, '1. Uvod', 1), p(1, 'Tijelo.'), p(2, '2. Metode'), p(3, '2.1 Uzorak'), h(4, '2.1.1.1 Predaleko', 4));
  const edits = [...proposeHeadingFix(doc, { block: 2 }), ...proposeHeadingFix(doc, { block: 3 }), ...proposeHeadingFix(doc, { block: 4 })];

  it('predlaze sva tri popravka', () => expect(edits.map((e) => e.block)).toEqual([2, 3, 4]));
  it('dvije primjene: nadrezultat nema prijedloga, a ponovni apply je no-op', () => {
    const once = applyBlockEdits(doc, edits);
    expect(once).not.toEqual(doc);
    for (const b of [2, 3, 4]) expect(proposeHeadingFix(once, { block: b })).toEqual([]);
    expect(applyBlockEdits(once, edits)).toBe(once);
  });
  it('apply(invert(edits)) vraca izvorni doc', () => {
    expect(applyBlockEdits(applyBlockEdits(doc, edits), invertBlockEdits(edits))).toEqual(doc);
  });
  it('tekst svakog bloka je identican prije i poslije', () => {
    const after = applyBlockEdits(doc, edits);
    expect(texts(after)).toEqual(texts(doc));
    expect(blockTextsPreserved(doc, after)).toBe(true);
  });
  it('before koji ne odgovara bloku: doc ostaje isti objekt', () => {
    const bad: CoreBlockEdit = { block: 2, before: { kind: 'paragraph', level: 5 }, after: { kind: 'heading', level: 1 }, reason: 'promote-to-heading' };
    expect(applyBlockEdits(doc, [bad])).toBe(doc);
    const good = edits[0] as CoreBlockEdit;
    expect(applyBlockEdits(doc, [good, { ...bad, block: 1 }])).toBe(doc);
    expect(applyBlockEdits(doc, [{ ...good, block: 99 }])).toBe(doc);
  });
});

describe('sto se NE smije predloziti', () => {
  const none = (text: string, prev: CoreBlock[] = [h(0, '1. Uvod', 1)]) => expect(proposeHeadingFix(docOf(...prev, p(1, text)), { block: 1 })).toEqual([]);
  it('dugi odlomak', () => none('2. ' + 'rijec '.repeat(40).trim()));
  it('recenica sa zavrsnom tockom', () => none('Ovo je kratka recenica.'));
  it('numerirana recenica sa zavrsnom tockom', () => none('2. Ovo je kratka recenica.'));
  it('stavka sadrzaja s brojem stranice (tabulator)', () => none('2. Metode\t12'));
  it('stavka sadrzaja s tockicama i brojem stranice', () => none('2. Metode ........ 12'));
  it('stavka sadrzaja samo s razmakom i brojem', () => none('2. Metode 12'));
  it('naslov slike', () => none('Slika 3 Shema sustava'));
  it('stavka popisa', () => none('- prva stavka'));
  it('obican kratki odlomak bez broja', () => none('Kratki odlomak'));
  it('rimski broj / rijec koja samo lici na njega', () => none('Mi smo to napravili'));
  it('stavka popisa u kodu: broj bez slova iza', () => none('2.1 12'));
});

// Gard "tekst se nikad ne mijenja": cisti baseline i mutacija koja mijenja tekst mora pasti.
describe('gard ocuvanja teksta: baseline i mutacija', () => {
  const doc = docOf(h(0, '1. Uvod', 1), p(1, '2. Metode'));
  const edits = proposeHeadingFix(doc, { block: 1 });
  const mutantApply = (d: CoreDoc, es: readonly CoreBlockEdit[]): CoreDoc => {
    const real = applyBlockEdits(d, es);
    return { ...real, blocks: real.blocks.map((b) => (b.kind === 'heading' ? { ...b, text: b.text.toUpperCase() } : b)) };
  };
  it('baseline: stvarni applyBlockEdits cuva tekst', () => {
    expect(edits).toHaveLength(1);
    expect(blockTextsPreserved(doc, applyBlockEdits(doc, edits))).toBe(true);
  });
  it('MUTACIJA: applyBlockEdits koji mijenja tekst pada na gardu', () => {
    expect(blockTextsPreserved(doc, mutantApply(doc, edits))).toBe(false);
  });
  it('MUTACIJA IZVORA: stvarni applyBlockEdits koji mijenja tekst naslova pada na gardu', async () => {
    const MJESTO = "{ index: b.index, kind: 'heading', text: b.text, level";
    await withMutants([{ relative: 'src/core/heading-fix.ts', mutate: (src: string) => once(src, MJESTO, "{ index: b.index, kind: 'heading', text: b.text.toUpperCase(), level") }],
      (mod: { applyBlockEdits: typeof applyBlockEdits }) => {
        expect(blockTextsPreserved(doc, mod.applyBlockEdits(doc, edits))).toBe(false);
      });
  });
  it('MUTACIJA: izgubljen blok pada na gardu', () => {
    expect(blockTextsPreserved(doc, { blocks: doc.blocks.slice(1) })).toBe(false);
  });
});
