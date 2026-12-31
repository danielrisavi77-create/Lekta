import { describe, expect, it } from 'vitest';
import { bibliographyAnchorFingerprint } from '../analysis/bibliography-structure';
import { bibliographyRepairFixer, type BibliographyRepairParams } from './bibliography-repair-fixer';

const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('bibliographyRepairFixer', () => {
  it('primjenjuje hanging indent, normalizira zapis i sortira odabrane odlomke', () => {
    const first = 'Zupan, I. (2020). Zapis. https://example.org/a.';
    const second = 'Anić, A. (2019). Drugi zapis. doi:10.1234/abc';
    const parts = {
      documentXml: `<w:document><w:body>${paragraph('Literatura')}${paragraph(first)}${paragraph(second)}<w:sectPr/></w:body></w:document>`,
      stylesXml: '',
      documentRelsXml: '<Relationships></Relationships>',
    };
    const params: BibliographyRepairParams = {
      version: 1,
      entries: [
        { id: 'z', paragraphIndices: [2], anchorFingerprint: bibliographyAnchorFingerprint([2], first), normalizeText: true, hyperlink: 'url' },
        { id: 'a', paragraphIndices: [3], anchorFingerprint: bibliographyAnchorFingerprint([3], second), normalizeText: true, hyperlink: 'doi' },
      ],
      order: ['a', 'z'],
      options: { hangingIndentTwips: 709, stripUrlTerminalPunctuation: true },
    };
    const result = bibliographyRepairFixer(parts, params);
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml.indexOf('Drugi zapis')).toBeLessThan(result.parts.documentXml.indexOf('Zapis.'));
    expect(result.parts.documentXml).toContain('w:hanging="709"');
    expect(result.parts.documentRelsXml).toContain('hyperlink');
  });

  it('odbija promijenjeni anchor i ne mijenja dokument', () => {
    const parts = { documentXml: `<w:document><w:body>${paragraph('Literatura')}${paragraph('Horvat, I. (2020). Naslov.')}</w:body></w:document>`, stylesXml: '' };
    const result = bibliographyRepairFixer(parts, {
      version: 1,
      entries: [{ id: 'x', paragraphIndices: [2], anchorFingerprint: 'biblio-stale', normalizeText: true }],
    });
    expect(result.applied).toBe(false);
    /**
     * `stale-anchor`, ispravljeno 2026-08-31. Tvrdnja je dotad glasila `invalid-params`, sto je
     * proturjecilo IMENU ovog testa: ulaz je zahtjev s promijenjenim sidrom, a ne neispravan
     * zahtjev.
     *
     * Nije rijec o relaksiranju garda nego o ispravku dijagnostike. Kriva oznaka je izmjerena kao
     * stvarna steta: fixer je na 8 od 38 stvarnih radova odbijao zahtjev uz `invalid-params`, pa je
     * trazenje uzroka dalo dvije krive hipoteze (brojanje odlomaka u tablicama, pa validaciju
     * parametara), obje odbacene tek mjerenjem. Tvrdnja "ne mijenja dokument" ostaje netaknuta.
     */
    expect(result.reason).toBe('stale-anchor');
    expect(result.parts.documentXml).toBe(parts.documentXml);
  });

  it('drugu primjenu istog plana prepoznaje kao already-ok', () => {
    const text = 'Horvat, I. (2020). Naslov.';
    const parts = { documentXml: `<w:document><w:body>${paragraph('Literatura')}${paragraph(text)}</w:body></w:document>`, stylesXml: '' };
    const params: BibliographyRepairParams = { version: 1, entries: [{ id: 'x', paragraphIndices: [2], anchorFingerprint: bibliographyAnchorFingerprint([2], text), normalizeText: true }], options: { hangingIndentTwips: 709 } };
    const first = bibliographyRepairFixer(parts, params);
    const second = bibliographyRepairFixer(first.parts, params);
    expect(first.applied).toBe(true);
    expect(second.applied).toBe(false);
    expect(second.reason).toBe('already-ok');
  });

  it('prepoznaje already-ok nakon potvrđene zamjene teksta', () => {
    const text = 'Horvat, I. (2020). Naslov.';
    const replacementText = 'Horvat, I. (2020). Naslov rada.';
    const parts = { documentXml: `<w:document><w:body>${paragraph('Literatura')}${paragraph(text)}</w:body></w:document>`, stylesXml: '' };
    const params: BibliographyRepairParams = {
      version: 1,
      entries: [{ id: 'x', paragraphIndices: [2], anchorFingerprint: bibliographyAnchorFingerprint([2], text), replacementText }],
    };
    const first = bibliographyRepairFixer(parts, params);
    const second = bibliographyRepairFixer(first.parts, params);
    expect(first.applied).toBe(true);
    expect(second.applied).toBe(false);
    expect(second.reason).toBe('already-ok');
  });

  describe('uklonjen duplikat uz zadan redoslijed', () => {
    const [ABEL, KOS, ZEC] = ['Abel, I. (2011). Prva.', 'Kos, A. (2010). Druga.', 'Zec, I. (2009). Treća.'];
    /** `redovi` su odlomci iza naslova popisa; `red` su njihovi redni brojevi, `van` nisu dio plana. */
    const popravi = (redovi: string[], red: number[], ukloni: number, van: number[] = []) => {
      const parts = { documentXml: `<w:document><w:body>${['Literatura', ...redovi].map(paragraph).join('')}</w:body></w:document>`, stylesXml: '' };
      const entries = redovi.map((text, i) => ({ id: String(i), paragraphIndices: [i + 2], anchorFingerprint: bibliographyAnchorFingerprint([i + 2], text), ...(i === ukloni ? { remove: true } : {}) })).filter((_e, i) => !van.includes(i));
      const out = bibliographyRepairFixer(parts, { version: 1, entries, order: red.map(String) });
      return [...out.parts.documentXml.matchAll(/<w:t>([^<]*)<\/w:t>/g)].map((m) => m[1]).slice(1);
    };
    it.each(['Pravni akti', '', 'Neodabran zapis (2001).'])('ne povlaci zapise preko odlomka "%s"', (granica) => {
      expect(popravi([ABEL, ABEL, KOS, granica, ZEC], [0, 1, 2, 4], 1, [3])).toEqual([ABEL, KOS, granica, ZEC]);
      expect(popravi([KOS, ABEL, ABEL, granica, ZEC, KOS], [1, 2, 0, 5, 4], 2, [3])).toEqual([ABEL, KOS, granica, KOS, ZEC]);
    });
    it('unutar neprekinutog niza mjesto se popunjava', () => {
      expect(popravi([ZEC, KOS, KOS, ABEL], [3, 1, 2, 0], 2)).toEqual([ABEL, KOS, ZEC]);
    });
  });

  // Sufiksi a/b/c (kada se dodaju, uz koju godinu i kada se uskracuju) dokazuje
  // `bibliography-repair-fixer.suffix.test.ts`; samotni zapis od 2026-12-09 ne dobiva "2020a".
});
