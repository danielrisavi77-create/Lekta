// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compileEffectiveRules } from '../src/profiles/rule-compiler';
import { bibliographyRepairableItem, citationBibliographySyncRepairableItem, legalFootnoteRepairableItem } from '../src/ui/repair-items';
import { analyzeBibliographyStructure } from '../src/analysis/bibliography-structure';

const syncResult = () => ({
  details: {
    citationBibliographySync: {
      citations: [{ id: 'c1', paragraphIndex: 1, start: 7, end: 18, rawText: 'Novak, 2022', author: 'Novak', year: '2022', anchorFingerprint: 'citation-x', confidence: 'high' }],
      links: [{ citationId: 'c1', status: 'missing', candidates: [], reason: 'nedostaje' }],
      missingEntries: [{ id: 'c1' }],
      duplicateCandidates: [],
      summary: { citations: 1, matched: 0, missing: 1, ambiguous: 0, pageIssues: 0 },
    },
    bibliographyStructure: { entries: [
      { id: 'bibliography-3', paragraphIndices: [3], anchorFingerprint: 'biblio-horvat', rawText: 'Horvat, I. (2020). Naslov.' },
      { id: 'bibliography-4', paragraphIndices: [4], anchorFingerprint: 'biblio-zoric', rawText: 'Zorić, P. (2021). Naslov.' },
    ] },
  },
});
const syncProfile = (value: Record<string, unknown>) => ({ ruleEntries: [{ checkId: 'citation-sync-rules', status: 'verified', sourceId: 's', sourcePage: '1', quote: 'pravilo', value }] });

describe('bibliography repair profile gate', () => {
  it('compiler prenosi verificirano bibliography-rules pravilo', () => {
    const profile: any = {
      id: 'test',
      rules: {},
      ruleEntries: [{ ruleId: 'biblio', checkId: 'bibliography-rules', value: { sort: 'alphabetical' } }],
    };
    expect(compileEffectiveRules(profile).bibliographyRules).toEqual({ sort: 'alphabetical' });
  });

  it('ne nudi fixer bez verificiranog izvora', () => {
    const result = {
      details: {
        bibliographyStructure: {
          entries: [{ id: 'b-1', rawText: 'Horvat, I. (2020). Naslov.', paragraphIndices: [2], anchorFingerprint: 'x', confidence: 'high', fields: {}, evidence: [], flags: [] }],
          summary: { total: 1, highConfidence: 1, review: 0 },
        },
      },
    };
    expect(bibliographyRepairableItem(result, { bibliographyRules: { sort: 'alphabetical' }, ruleEntries: [] })).toEqual([]);
  });

  it('nudi fixer samo uz potpuno verificirano pravilo', () => {
    const result = {
      details: {
        bibliographyStructure: {
          entries: [{ id: 'b-1', rawText: 'Horvat, I. (2020). Naslov.', paragraphIndices: [2], anchorFingerprint: 'x', confidence: 'high', fields: {}, evidence: [], flags: [] }],
          summary: { total: 1, highConfidence: 1, review: 0 },
          duplicateGroups: [],
        },
      },
    };
    const items = bibliographyRepairableItem(result, { ruleEntries: [{ checkId: 'bibliography-rules', status: 'verified', sourceId: 's', sourcePage: '1', quote: 'pravilo', value: { sort: 'alphabetical' } }] });
    expect(items[0]?.fixerId).toBe('bibliography-repair-fixer');
  });

  it('abecedni redoslijed ne odvaja neodabran zapis s crticom od njegova autora', () => {
    const zapis = (id: string, mjesto: number, rawText: string, sortKey: string) => ({ id, rawText, sortKey, paragraphIndices: [mjesto], anchorFingerprint: id, confidence: 'high', fields: {}, evidence: [], flags: [] });
    const entries = [zapis('z', 2, 'Zec, Ivo. 2009. Prva.', 'zec'), zapis('k', 3, 'Kos, Ana. 2010. Druga.', 'kos'), zapis('d', 4, '———. 2012. Treća.', 'kos'), zapis('a', 5, 'Abel, Ivo. 2011. Četvrta.', 'abel')];
    const [item] = bibliographyRepairableItem({ details: { bibliographyStructure: { entries, summary: { total: 4 }, duplicateGroups: [] } } },
      { ruleEntries: [{ checkId: 'bibliography-rules', status: 'verified', sourceId: 's', sourcePage: '1', quote: 'pravilo', value: { sort: 'alphabetical' } }] });
    const form = item!.bibliographyForm!;
    expect((form.buildParams(form) as any).order).toEqual(['a', 'k', 'd', 'z']);
    form.entries[2].selected = false;
    expect((form.buildParams(form) as any).order).toEqual(['z', 'k', 'a']);
  });

  it('duplikat autora ostaje dok o njemu ovisi zapis s crticama', () => {
    const uklonjeni = (redovi: string[], bez: number[] = []) => {
      const bibliographyStructure = analyzeBibliographyStructure(['Literatura', ...redovi].map((text, i) => ({ text, index: i + 1 })));
      const [item] = bibliographyRepairableItem({ details: { bibliographyStructure } },
        { ruleEntries: [{ checkId: 'bibliography-rules', status: 'verified', sourceId: 's', sourcePage: '1', quote: 'pravilo', value: { sort: 'alphabetical' } }] });
      const form = item!.bibliographyForm!;
      for (const i of bez) form.entries[i].selected = false;
      return (form.buildParams(form) as any).entries.filter((e: any) => e.remove).map((e: any) => e.paragraphIndices[0] - 2);
    };
    const [K, D, Z] = ['Kos, Ana. 2010. Prva knjiga. Zagreb: Alfa.', '———. 2012. Druga knjiga. Zagreb: Alfa.', 'Zec, Ivo. 2009. Treća knjiga. Zagreb: Alfa.'];
    expect(uklonjeni([K, Z, K])).toEqual([2]);
    expect(uklonjeni([K, Z, K, '', D])).toEqual([]);
    expect(uklonjeni([K, K, D])).toEqual([1]);
    expect(uklonjeni([K, '', K, D])).toEqual([]);
    // Nakon slaganja su svi isti zapisi jedan do drugoga, pa crtica ostaje uz prvi.
    expect(uklonjeni([K, Z, K, D])).toEqual([2]);
    expect(uklonjeni([K, Z, K, K, D])).toEqual([2, 3]);
    expect(uklonjeni([K, D, Z, K, D])).toEqual([3, 4]);
    // Korisnik zadrzi drugu crticu: tada ostaje i njezin autor.
    expect(uklonjeni([K, D, Z, K, D], [4])).toEqual([]);
  });

  it('compiler prenosi citation-sync-rules i UI ostaje zatvoren bez verifikacije', () => {
    const profile: any = { id: 'test', rules: {}, ruleEntries: [{ ruleId: 'sync', checkId: 'citation-sync-rules', value: { mode: 'author-year' } }] };
    expect(compileEffectiveRules(profile).citationSyncRules).toEqual({ mode: 'author-year' });
    const result = { details: { citationBibliographySync: { citations: [{ id: 'c1', rawText: '(Horvat, 2022)', author: 'Horvat', year: '2022', confidence: 'high' }], links: [{ citationId: 'c1', status: 'missing', candidates: [], reason: 'nedostaje' }], missingEntries: [{ id: 'c1' }], duplicateCandidates: [], summary: { citations: 1, matched: 0, missing: 1, ambiguous: 0, pageIssues: 0 } }, bibliographyStructure: { entries: [] } } };
    expect(citationBibliographySyncRepairableItem(result, { citationSyncRules: { mode: 'author-year' }, ruleEntries: [] })).toEqual([]);
  });

  it('karakterizacija (Z36): uz dozvolu profila odabran zapis s tekstom daje add iza zadnjeg zapisa', () => {
    const result = syncResult();
    const [item] = citationBibliographySyncRepairableItem(result, syncProfile({ mode: 'author-year', allowMissingEntryInsertion: true }));
    const form = item!.citationBibliographySyncForm!;
    form.missingEntries[0].selected = true;
    form.missingEntries[0].text = 'Novak, N. (2022). Naslov.';
    const params = form.buildParams(form) as any;
    // Z36: jedina razlika od zatecenog oblika je otisak sidra umjesto praznog niza, jer ugovor zahtjeva
    // prazan otisak odbija (tekst, mjesto i sidro umetanja ostaju isti).
    expect(params.entries).toEqual([{ id: 'sync-entry-c1', paragraphIndices: [], anchorFingerprint: 'biblio-zoric', action: 'add', replacementText: 'Novak, N. (2022). Naslov.', insertionAnchor: { paragraphIndex: 4, anchorFingerprint: 'biblio-zoric' } }]);
    expect(params.citations).toEqual([{ id: 'c1', paragraphIndex: 1, start: 7, end: 18, anchorFingerprint: 'citation-x', replacementText: 'Novak, 2022', reason: 'citat uz dodani zapis literature' }]);
  });

  it('compiler prenosi legal-footnote-repair-rules', () => {
    const profile: any = { id: 'legal-test', rules: {}, ruleEntries: [{ ruleId: 'legal', checkId: 'legal-footnote-repair-rules', value: { mode: 'legal-notes' } }] };
    expect(compileEffectiveRules(profile).legalFootnoteRepairRules).toEqual({ mode: 'legal-notes' });
  });

  it('legal footnote repair ostaje zatvoren bez verificiranog pravila', () => {
    const result = { details: { legalFootnoteStructure: { candidates: [{ footnoteId: 1, rawText: 'Ibid.', type: 'ibid', confidence: 'high', evidence: [], operations: [{ id: 'op-1', kind: 'fix-ibid', before: 'ibid.', after: 'Ibid.', reason: 'case', confidence: 'high' }] }], markers: [], warnings: [], summary: { footnotes: 1, operations: 1 } } } };
    expect(legalFootnoteRepairableItem(result, { legalFootnoteRepairRules: { mode: 'legal-notes' }, ruleEntries: [] })).toEqual([]);
    expect(legalFootnoteRepairableItem(result, { ruleEntries: [{ checkId: 'legal-footnote-repair-rules', status: 'verified', sourceId: 's', sourcePage: '1', quote: 'pravilo', value: { mode: 'legal-notes' } }] })[0]?.fixerId).toBe('legal-footnote-repair-fixer');
  });
});
