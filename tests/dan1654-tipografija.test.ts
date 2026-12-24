// @vitest-environment node
/**
 * DAN-1654: popravak jednog nalaza tipografije (razmaci, navodnici) nad CoreDoc za Ductura editor.
 * Signali: (1) isti prijedlozi kao analiza .docx-a za isti tekst; (2) dvije primjene, druga no-op;
 * (3) povratak `invertEdits`; (4) navodnici samo uz profilno pravilo; (5) zastarjeli prijedlog baca.
 * Da analiza doista koristi detektore iz jezgre dokazuju mutacije u
 * tests/gate-mutations-repair-tipografija.test.ts i tests/gate-mutations-repair-dorada2.test.ts
 * (mutant jezgre mijenja ishod analize).
 */
import { describe, expect, it } from 'vitest';
import { analyzeTypographyStructure } from '../src/analysis/typography-structure';
import { croatianTypographyFixer } from '../src/repair/croatian-typography-fixer';
import { croatianTypographyRepairableItem } from '../src/ui/repair-items';
import { applyEdits, invertEdits, proposeTypographyFix, QUOTE_FIX_CATEGORIES, SPACING_FIX_CATEGORIES, type CoreEdit } from '../src/core/fix';
import type { CoreBlock, CoreDoc } from '../src/core/types';
import type { CroatianTypographyRules } from '../src/core/typography';
import { applyOnce, docXml, para, visibleBodyTexts } from './helpers/typography-contract';

const doc = (texts: readonly string[], kinds: Partial<Record<number, CoreBlock['kind']>> = {}): CoreDoc => ({
  blocks: texts.map((text, index) => ({ index, kind: kinds[index] ?? 'paragraph', text })),
});
const texts = (d: CoreDoc) => d.blocks.map((b) => b.text);

const QUOTES: CroatianTypographyRules = { quotationMarks: { primary: 'croatian', nested: 'croatian' } };

const SAMPLE = [
  'Rad  ima   dvostruke razmake .',
  'Zarez,bez razmaka i upitnik??',
  'Vrijednost je 1,5 posto, a d.o.o. ostaje.',
  'Rekao je "ovo" i \'ono\' u tekstu.',
  'Vidi https://primjer.hr  za  detalje.',
];

describe('isti prijedlozi kao analiza .docx-a', () => {
  for (const rules of [null, QUOTES]) {
    it(`za isti tekst (${rules ? 'uz pravilo o navodnicima' : 'bez profilnog pravila'})`, () => {
      const allowed = new Set([...SPACING_FIX_CATEGORIES, ...(rules ? QUOTE_FIX_CATEGORIES : [])]);
      const structure = analyzeTypographyStructure(docXml(SAMPLE.map((t) => para(t))), rules ? { rules, profileRulesVerified: true } : {});
      const fromXml = structure.occurrences
        .filter((o) => allowed.has(o.category))
        .map((o) => ({ block: o.paragraphIndex - 1, from: o.start, to: o.end, before: o.rawText, after: o.proposedText, category: o.category }));
      const fromCore = proposeTypographyFix(doc(SAMPLE), rules);
      expect(fromCore).toEqual(fromXml);
      expect(fromCore.length).toBeGreaterThan(4);
    });
  }

  it('isti vidljivi tekst kao XML fixer kad su odabrani svi razmaci', () => {
    const spacing = ['Rad  ima   dvostruke razmake .', 'Zarez,bez razmaka ; i kraj.'];
    const xml = applyOnce({ analyzeTypographyStructure, croatianTypographyFixer, croatianTypographyRepairableItem }, docXml(spacing.map((t) => para(t))), 'sve');
    const core = applyEdits(doc(spacing), proposeTypographyFix(doc(spacing), null));
    expect(texts(core)).toEqual(visibleBodyTexts(xml.xml));
    expect(texts(core)).not.toEqual(spacing);
  });
});

describe('primjena', () => {
  it('dvije primjene: druga ne nalazi nista i applyEdits je no-op', () => {
    for (const rules of [null, QUOTES]) {
      const first = applyEdits(doc(SAMPLE), proposeTypographyFix(doc(SAMPLE), rules));
      const again = proposeTypographyFix(first, rules);
      expect(again).toEqual([]);
      expect(applyEdits(first, again)).toBe(first);
    }
  });

  it('povratak: apply(invert(edits)) vraca izvorni tekst', () => {
    for (const rules of [null, QUOTES]) {
      const original = doc(SAMPLE);
      const edits = proposeTypographyFix(original, rules);
      const fixed = applyEdits(original, edits);
      expect(texts(applyEdits(fixed, invertEdits(edits)))).toEqual(SAMPLE);
      expect(invertEdits(invertEdits(edits))).toEqual(edits);
    }
  });

  it('ulaz se ne mijenja (cista funkcija)', () => {
    const original = doc(SAMPLE);
    const snapshot = JSON.stringify(original);
    applyEdits(original, proposeTypographyFix(original, QUOTES));
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});

describe('opseg prijedloga', () => {
  it('navodnici se bez profilnog pravila ne nude', () => {
    const d = doc(['Rekao je "ovo" i \'ono\'.']);
    expect(proposeTypographyFix(d, null)).toEqual([]);
    expect(proposeTypographyFix(d, {}).map((e) => e.category)).toEqual([]);
    expect(proposeTypographyFix(d, QUOTES).map((e) => e.category)).toEqual(['quotation-marks', 'quotation-marks', 'nested-quotes']);
  });

  it('target suzava na blok i kategoriju', () => {
    expect(new Set(proposeTypographyFix(doc(SAMPLE), null, { block: 0 }).map((e) => e.block))).toEqual(new Set([0]));
    expect(proposeTypographyFix(doc(SAMPLE), null, { category: 'multiple-spaces' }).every((e) => e.category === 'multiple-spaces')).toBe(true);
    expect(proposeTypographyFix(doc(SAMPLE), null, { block: 99 })).toEqual([]);
  });

  it('tablica i slika se preskacu kao u analizi; uz poveznicu se popravlja samo visestruki razmak', () => {
    expect(proposeTypographyFix(doc(['A  b', 'C  d', 'E  f'], { 0: 'table', 1: 'figure' }), null).map((e) => e.block)).toEqual([2]);
    const linked = doc(['Vidi,ovo  www.primjer.hr/a,b??c  ovdje , "da".']);
    const edits = proposeTypographyFix(linked, QUOTES);
    expect(edits.map((e) => e.category)).toEqual(['multiple-spaces', 'multiple-spaces']);
    expect(texts(applyEdits(linked, edits))).toEqual(['Vidi,ovo www.primjer.hr/a,b??c ovdje , "da".']);
  });

  it('preklapanja: od dva kandidata na istom mjestu ostaje raniji, kao u analizi', () => {
    // `upitnik ??` daje i razmak ispred interpunkcije i ponovljeni znak na preklopljenom rasponu.
    const edits = proposeTypographyFix(doc(['Pitanje ??']), null);
    expect(edits).toEqual([{ block: 0, from: 7, to: 9, before: ' ?', after: '?', category: 'punctuation-spacing' }]);
  });
});

describe('zastarjeli i neispravni popisi', () => {
  const edit: CoreEdit = { block: 0, from: 3, to: 5, before: '  ', after: ' ', category: 'multiple-spaces' };

  it('tekst se promijenio: baca, ne primjenjuje djelomicno', () => {
    expect(() => applyEdits(doc(['Rad je izmijenjen']), [edit])).toThrow(/vise nije/);
  });

  it('preklopljene izmjene bacaju', () => {
    expect(() => applyEdits(doc(['Rad   x']), [edit, { ...edit, from: 4, to: 6 }])).toThrow(/preklapaju/);
  });

  it('nepostojeci blok baca', () => {
    expect(() => applyEdits(doc(['Rad  x']), [{ ...edit, block: 7 }])).toThrow(/ne postoji/);
  });
});
