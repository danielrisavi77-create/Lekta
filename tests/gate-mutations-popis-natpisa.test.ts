// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { planCaptionList, type CaptionRow } from '../src/analysis/caption-lists';
import { once, withMutants } from './helpers/source-mutant';

const row = (tag: string, text = '', over: Partial<CaptionRow> = {}): CaptionRow => ({
  tag, pieces: text ? [text] : [], nested: [], style: '', drawing: false, instructions: [], fieldDelta: 0, blocked: false, breaks: false, section: false, bookmarks: [], ...over,
});
/** Radovi kojima bi Word pri osvjezavanju promijenio broj natpisa, ili bi popis bio nepotpun. */
const NESIGURNI: Array<[string, CaptionRow[]]> = [
  ['preskocen broj', [row('p', 'Tablica 1. A'), row('tbl'), row('p', 'Tablica 3. B'), row('tbl')]],
  ['natpis izvan elementa', [row('p', 'Tablica 1. A'), row('tbl'), row('p', 'Tekst'), row('p', 'Tablica 2. B'), row('p', 'Tekst')]],
  ['broj pod uputom', [row('p', 'Tablica 1. A', { bookmarks: ['x'] }), row('tbl')]],
];
const problemi = (plan: typeof planCaptionList): string[] => NESIGURNI.filter(([, rows]) => plan({ rows, referenced: new Set(['x']) }, 'table').state !== 'unsupported').map(([ime]) => ime);
const mutirano = (from: string, to: string) => withMutants([{ relative: 'src/analysis/caption-lists.ts', mutate: (src) => once(src, from, to) }], (mod) => problemi(mod.planCaptionList));

describe('mutacije: popis se ne umece kad bi Word promijenio broj natpisa', () => {
  it('baseline: svi nesigurni radovi se odbijaju, a uredan prolazi', () => {
    expect(problemi(planCaptionList)).toEqual([]);
    expect(planCaptionList({ rows: [row('p', 'Tablica 1. A'), row('tbl')], referenced: new Set() }, 'table').state).toBe('ready');
  });
  it('otkriva ukinutu provjeru niza 1..n', async () => {
    expect(await mutirano('caption.value !== String(index + 1) ||', '')).toEqual(['preskocen broj']);
  });
  it('otkriva ukinutu provjeru da je natpis uz element', async () => {
    expect(await mutirano('if (!beside || !phrase', 'if (!phrase')).toEqual(['natpis izvan elementa']);
  });
  it('otkriva ukinutu provjeru sidra na koje rad upucuje', async () => {
    expect(await mutirano(' || row.bookmarks.some((name) => referenced.has(name))', '')).toEqual(['broj pod uputom']);
  });
});
