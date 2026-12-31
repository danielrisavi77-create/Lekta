/**
 * GOLDEN: sidro za umetanje obveznog dijela na dvije fixture s rucnim sadrzajem.
 *
 * Sidro odreduje gdje `required-section-fixer` umece VIDLJIVI naslov u studentov rad, pa se
 * biljezi doslovno: indeks odlomka, normalizirani sidreni tekst i polozaj. Audit placenog
 * popravka (2026-12-09) nasao je sidro na stavci rucnog sadrzaja ("1 uvod 3", "1 uvod 1"):
 * naslov bi se umetnuo u sadrzaj umjesto ispred stvarnog uvoda. Nakon popravka sidro je stvarni
 * naslov uvoda (odlomak 6 u `manual-toc`), polozaj ispred njega.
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
      // Do 2026-12-31 nudilo se umetanje, iako fixture ima "Ključne riječi: ..." i "Keywords: ..." u istom retku.
      { kind: 'keywords-en', present: true, confidence: 'high', anchor: null },
    ]);
  }, 60_000);

  // Jedini `authored` rad kojem kljucne rijeci stvarno nedostaju; bez te ponude `repair-net` nema sto umetnuti.
  it('fpzg--final--prijediplomski--bez-kljucnih', async () => {
    expect(await sidra('tests/fixtures/docx-authored/fpzg--final--prijediplomski--bez-kljucnih.docx', 'fpzg-novinarstvo-zavrsni-tekst')).toEqual([
      { kind: 'abstract', present: false, confidence: 'low', anchor: null },
      { kind: 'keywords-en', present: false, confidence: 'medium', anchor: { paragraphIndex: 23, anchorText: '1 uvod', position: 'before' } },
    ]);
  }, 60_000);

  it('manual-toc', async () => {
    expect(await sidra('tests/fixtures/docx-word/manual-toc.docx', 'fpzg-politologija-diplomski')).toEqual([
      { kind: 'abstract', present: false, confidence: 'medium', anchor: { paragraphIndex: 6, anchorText: '1 uvod', position: 'before' } },
      { kind: 'keywords-en', present: false, confidence: 'medium', anchor: { paragraphIndex: 6, anchorText: '1 uvod', position: 'before' } },
    ]);
  }, 60_000);
});

/**
 * Isporuka na `manual-toc`: `required-section-fixer` sam, nad sidrom iz analize. Naslovi idu
 * ISPRED stvarnog uvoda, sadrzaj ostaje netaknut, a drugi prolaz (ponovna analiza) je no-op.
 */
describe('isporuka: obvezni dio se umece ispred stvarnog uvoda, ne u sadrzaj', () => {
  const PROFILE_ID = 'fpzg-politologija-diplomski';

  async function prolaz(bytes: Uint8Array) {
    const { resolveProfile } = await import('../src/analysis/golden-entry');
    const { requiredSectionsRepairableItem } = await import('../src/ui/repair-items');
    const { applyFixers } = await import('../src/repair/apply-fixers');
    const base = resolveProfile(PROFILE_ID) as Record<string, unknown> & { ruleEntries?: unknown[] };
    const profile = { ...base, ruleEntries: [...(base.ruleEntries ?? []), { checkId: 'required-section-rules', status: 'verified', sourceId: 'test-synthetic', sourcePage: '1', quote: 'sinteticko pravilo za test', value: { placeholderText: {}, addComment: false } }] };
    const result = await analyzeFixture(new File([bytes], 'rad.docx', { type: DOCX_MIME }), { profileId: PROFILE_ID, profile } as never);
    const items = requiredSectionsRepairableItem(result, profile);
    return applyFixers(bytes, items.map((item) => ({ fixerId: item.fixerId, ruleId: item.ruleId, params: item.params })) as never);
  }

  async function odlomci(bytes: Uint8Array): Promise<string[]> {
    const { readZip } = await import('../src/repair/zip-codec');
    const doc = (await readZip(bytes)).find((entry) => entry.name === 'word/document.xml');
    const xml = new TextDecoder().decode(doc!.data).replace(/\r\n/g, '\n');
    return (xml.match(/<w:p(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:p>/g) ?? [])
      .map((p) => [...p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>/g)].map((m) => (m[1] === undefined ? '\t' : m[1])).join(''));
  }

  it('manual-toc: Abstract i Keywords stoje izmedju sadrzaja i naslova uvoda; drugi prolaz je no-op', async () => {
    const ulaz = new Uint8Array(readFileSync('tests/fixtures/docx-word/manual-toc.docx'));
    const prvi = await prolaz(ulaz);
    expect(prvi.integrityFailure ?? null).toBeNull();
    expect(prvi.changelog.length).toBeGreaterThan(0);
    const poslije = await odlomci(prvi.docxBytes);
    // Sadrzaj netaknut, pa dva umetnuta naslova (oznake iz profila), pa stvarni uvod. Medjusobni
    // redoslijed umetnutih je stvar `required-section-fixer`a (PR #428), pa se ovdje ne pribija.
    expect(poslije.slice(0, 5)).toEqual(['Sadrzaj', '1. Uvod\t1', '2. Pregled literature\t3', '2.1. Metode\t7', '3. Zakljucak\t21']);
    expect([...poslije.slice(5, 7)].sort()).toEqual(['ključne riječi / keywords', 'sažetak / abstract']);
    expect(poslije[7]).toBe('1.\tUvod');
    const drugi = await prolaz(prvi.docxBytes);
    expect(drugi.integrityFailure ?? null).toBeNull();
    expect(drugi.changelog).toEqual([]);
  }, 60_000);
});
