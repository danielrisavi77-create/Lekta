/**
 * GOLDEN: sidro za umetanje obveznog dijela na dvije fixture s rucnim sadrzajem.
 *
 * Sidro odreduje gdje `required-section-fixer` umece VIDLJIVI naslov u studentov rad, pa se
 * biljezi doslovno: indeks odlomka, normalizirani sidreni tekst i polozaj. Audit placenog
 * popravka (2026-12-09) nasao je sidro na stavci rucnog sadrzaja ("1 uvod 3", "1 uvod 1"):
 * naslov bi se umetnuo u sadrzaj umjesto ispred stvarnog uvoda.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyzeFixture } from '../src/analysis/golden-entry';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function sidra(path: string, profileId: string) {
  const result = (await analyzeFixture(new File([readFileSync(path)], 'rad.docx', { type: DOCX_MIME }), { profileId })) as {
    details: { requiredSectionsStructure: { candidates: Array<{ kind: string; present: boolean; confidence: string; insertionAnchor?: { paragraphIndex: number; anchorText?: string; position: string } }> } };
  };
  return result.details.requiredSectionsStructure.candidates.map((c) => ({
    kind: c.kind,
    present: c.present,
    confidence: c.confidence,
    anchor: c.insertionAnchor ? { paragraphIndex: c.insertionAnchor.paragraphIndex, anchorText: c.insertionAnchor.anchorText, position: c.insertionAnchor.position } : null,
  }));
}

describe('golden: sidro obveznog dijela uz rucni sadrzaj', () => {
  it('fpzg--final--prijediplomski--neuredan', async () => {
    expect(await sidra('tests/fixtures/docx-authored/fpzg--final--prijediplomski--neuredan.docx', 'fpzg-novinarstvo-zavrsni-tekst')).toEqual([
      { kind: 'abstract', present: false, confidence: 'low', anchor: null },
      { kind: 'keywords-en', present: false, confidence: 'medium', anchor: { paragraphIndex: 2, anchorText: '1 uvod 3', position: 'before' } },
    ]);
  }, 60_000);

  it('manual-toc', async () => {
    expect(await sidra('tests/fixtures/docx-word/manual-toc.docx', 'fpzg-politologija-diplomski')).toEqual([
      { kind: 'abstract', present: false, confidence: 'medium', anchor: { paragraphIndex: 2, anchorText: '1 uvod 1', position: 'before' } },
      { kind: 'keywords-en', present: false, confidence: 'medium', anchor: { paragraphIndex: 2, anchorText: '1 uvod 1', position: 'before' } },
    ]);
  }, 60_000);
});
