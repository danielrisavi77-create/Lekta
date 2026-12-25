import { describe, expect, it } from 'vitest';
import { captionOwners, isPlainCaption, type BodyItem } from './caption-owner';

const S: BodyItem = { element: 'figure' };
const N: BodyItem = { caption: 'figure' };
const T: BodyItem = { element: 'table' };
const NT: BodyItem = { caption: 'table' };
const parovi = (...items: BodyItem[]) => [...captionOwners(items)].sort((a, b) => a[0] - b[0]);

describe('vlasnik natpisa', () => {
  it('svaki natpis ima jednog vlasnika, na strani koju rad koristi', () => {
    expect(parovi(S, N, S, N)).toEqual([[0, 1], [2, 3]]);
    expect(parovi(T, NT, T, NT)).toEqual([[0, 1], [2, 3]]);
    expect(parovi(NT, T, NT, T)).toEqual([[1, 0], [3, 2]]);
    expect(parovi(S, N, S)).toEqual([[0, 1]]);
  });

  it('natpis s poljem, fusnotom, oznakom ili kurzivom na dijelu ne ispisuje se iznova', () => {
    const p = (inner: string) => `<w:p>${inner}</w:p>`;
    const r = (t: string, rPr = '') => `<w:r><w:rPr>${rPr}</w:rPr><w:t>${t}</w:t></w:r>`;
    expect(isPlainCaption(p(r('Slika 1. ') + r('Opis')))).toBe(true);
    expect(isPlainCaption(p(r('Slika ') + '<w:r><w:instrText> SEQ Slika </w:instrText></w:r>' + r('1. Opis')))).toBe(false);
    expect(isPlainCaption(p(r('Slika 1. Opis') + '<w:r><w:footnoteReference w:id="2"/></w:r>'))).toBe(false);
    expect(isPlainCaption(p('<w:bookmarkStart w:id="1" w:name="_Ref1"/>' + r('Slika 1. Opis')))).toBe(false);
    expect(isPlainCaption(p(r('Slika 1. ') + r('Homo sapiens', '<w:i/>')))).toBe(false);
  });
});
