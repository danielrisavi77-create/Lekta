// @vitest-environment node
/**
 * L1 (DAN-1629): identitet zajednicke jezgre s Lektinom .docx analizom. Jezgra (src/core) i analizatori
 * (src/analysis) dijele tekstna pravila iz src/core/text.ts; ovdje se na istim ulazima usporeduju odgovori.
 *
 * Dio slucajeva prenesen je iz Ducturina lekta-core/identity.test.ts. Golden dio vozi stvarne fixture kroz
 * analyzeFixture i usporeduje na STVARNIM odlomcima; gdje bi baseline bio trivijalno prazan, generator
 * (pomak razine, upisan sadrzaj) mora dokazano proizvesti ciljanu klasu ulaza.
 *
 * Razlika po dizajnu, izricito: jezgra vidi samo naslove koje dokument sam oznacava (stil, razina), a .docx
 * analiza dodaje i naslove pogodjene iz teksta. Zato obvezni dio koji analiza vidi kao dvojbu (vise mogucih
 * naslova) jezgra moze vidjeti kao prisutan; takvi slucajevi su popisani u EXPECTED_SECTION_DIFFS. Jedini
 * (ffzg, "Sažetak" pa "Ključne riječi: ...") nestao je 2026-12-31: oznaka u istom retku uz naslov nije dvojba.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { detectHeadingStructure, headingNumberPrefix as lektaPrefix } from '../src/analysis/heading-structure';
import { analyzeRequiredSectionsStructure } from '../src/analysis/required-sections-structure';
import { manualTocCandidates } from '../src/analysis/field-integrity';
import { checkHeadings, checkSections, coreDocFromParagraphs, headingNumberPrefix, levelWarnings, manualContents, matchesAlias, normalize } from '../src/core/index.ts';
import { aliasesOf } from '../src/core/sections.ts';

describe('jedan izvor tekstnih pravila', () => {
  it('headingNumberPrefix iz src/analysis je ista funkcija kao u jezgri', () => {
    expect(lektaPrefix).toBe(headingNumberPrefix);
  });
});

describe('razine naslova (Ductura identity)', () => {
  const SEQUENCES: number[][] = [[1, 2, 3], [1, 3], [2, 3, 1], [1, 2, 4, 4, 1], [3], [1, 1, 1], [2, 1, 2, 3, 5]];
  it.each(SEQUENCES.map((s) => [s.join(','), s] as const))('levelWarnings daje Lektina upozorenja za razine %s', (_name, levels) => {
    const paragraphs = levels.map((level, i) => ({ index: i + 1, text: `Naslov ${i + 1}`, headingLevel: level }));
    const lekta = detectHeadingStructure(paragraphs).warnings.map((w) => ({ kind: w.kind, index: w.paragraphIndex }));
    expect(levelWarnings(paragraphs.map((p) => ({ index: p.index, level: p.headingLevel })))).toEqual(lekta);
  });
});

const xmlOf = (headings: string[]) => `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${
  headings.map((t) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')}<w:sectPr/></w:body></w:document>`;
// [Lektin kljuc profila, vrsta koju Lekta prijavljuje, oznaka]
const KINDS: readonly (readonly [string, string, string])[] = [['summary-hr', 'summary-hr', 'Sažetak'], ['abstract', 'abstract', 'Abstract'], ['kljucne-rijeci', 'keywords-hr', 'Ključne riječi'], ['keywords-en', 'keywords-en', 'Keywords'], ['originality-statement', 'originality-statement', 'Izjava o izvornosti'], ['appendices', 'appendices', 'Prilozi']];

describe('obvezni dijelovi (Ductura identity)', () => {
  const DOCUMENTS: string[][] = [
    ['Sažetak', 'Uvod'], ['1. SAŽETAK', 'Uvod'], ['2.1 Sazetak'], ['I UVOD', 'II PREGLED LITERATURE'], ['Sažetak', 'Sažetak i ključne riječi'],
    ['Vidi prilog 3', 'Ili prilozi', 'Civil appendices'], ['Chapter 3 Abstract', 'Keywords'], ['Poglavlje 2. Ključne riječi', 'Prilozi', 'Prilog A'],
    ['Izjava o izvornosti', 'Izjava o akademskoj čestitosti'], ['Key words', 'Ključne rijeci'], [],
  ];
  it.each(DOCUMENTS.map((d) => [d.join(' | ') || '(prazno)', d] as const))('slaze se s Lektom za %s', (_name, headings) => {
    const lekta = analyzeRequiredSectionsStructure({
      documentXml: xmlOf(headings),
      paragraphs: headings.map((text, i) => ({ index: i + 1, text, headingLevel: 1 })),
      profileRequiredSections: KINDS.map(([key, , label]) => ({ key, label })),
    });
    const doc = { blocks: headings.map((text, index) => ({ index, kind: 'heading' as const, text, level: 1 })) };
    const mine = checkSections(doc, KINDS.map(([, , label]) => label));
    const notFound = new Set(mine.flatMap((f) => (f.id === 'sections-missing' ? String(f.values.names).split(', ') : f.id === 'section-doubt' ? [String(f.values.name)] : [])));
    for (const [, kind, label] of KINDS) {
      const present = lekta.candidates.find((c) => c.kind === kind)?.present;
      expect(!notFound.has(label), label).toBe(present);
    }
  });
  it('ugradjeni dijelovi koriste Lektine aliase', () => {
    expect(aliasesOf('Sažetak')).toEqual(expect.arrayContaining(['sazetak', 'summary']));
    expect(aliasesOf('Uvod')).toEqual(['uvod']);
  });
});

describe('upisan sadrzaj (Ductura identity)', () => {
  const CASES: { text: string; level?: number }[][] = [
    [{ text: 'Sadržaj' }, { text: '1. Uvod\t3' }, { text: '2. Metode ........ 5' }, { text: 'Uvod', level: 1 }],
    [{ text: 'Sadržaj' }, { text: 'Uvod' }, { text: 'Metode' }],
    [{ text: 'Contents:' }, { text: 'Methods…… 4' }, { text: 'Tekst' }, { text: 'Dalje\t7' }],
    [{ text: 'Sadržaj' }, { text: 'Uvod' }, { text: '1. Uvod\t3' }],
    [{ text: 'Tekst' }],
  ];
  it.each(CASES.map((c, i) => [`slucaj ${i + 1}`, c] as const))('slaze se s Lektom: %s', (_name, lines) => {
    const lekta = manualTocCandidates(lines.map((l, i) => ({ index: i + 1, text: l.text, headingLevel: l.level ?? null })));
    const mine = manualContents(coreDocFromParagraphs(lines.map((l, i) => ({ index: i + 1, text: l.text, headingLevel: l.level ?? null }))));
    expect(mine !== null).toBe(lekta.length > 0);
    // Lekta pokazuje na prvu stavku, jezgra na naslov sadrzaja, prije nje.
    if (mine && lekta[0]) expect(lekta[0].startParagraphIndex).toBeGreaterThan(mine.block);
  });
});

// ---- Golden: stvarni fixturei kroz analyzeFixture ----

const FIXTURE_DIR = resolve(import.meta.dirname, 'fixtures', 'docx');
/** Izbor: fixturei s obveznim dijelovima (prisutni, dvojba, nedostaju) i jedan velik neuredan dokument. */
const FIXTURES = ['ffzg-filozofija-diplomski', 'fpzg-novinarstvo-bibliografija', 'lo-fpzg-zavrsni-uskladjen', 'svjedok-effectus-diplomski', 'word-veliki-neuredan', 'mef-doktorski-disertacija'];
/** Razlike po dizajnu (vidi zaglavlje): fixture, vrsta dijela, stanje u analizi, stanje u jezgri. */
const EXPECTED_SECTION_DIFFS: readonly string[] = [];

type Paragraph = { index: number; text: string; headingLevel: number | null };
type Golden = { name: string; paragraphs: Paragraph[]; result: any };

async function loadGolden(): Promise<Golden[]> {
  const out: Golden[] = [];
  for (const name of FIXTURES) {
    const meta = JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.json`), 'utf8')) as { profileId?: string };
    const file = new File([readFileSync(join(FIXTURE_DIR, `${name}.docx`))], `${name}.docx`);
    const result: any = await analyzeFixture(file, { profileId: meta.profileId });
    out.push({ name, paragraphs: result.preview.paragraphs, result });
  }
  return out;
}

const headingLevelsOf = (structure: any) => [...structure.existingHeadings, ...structure.candidates]
  .sort((a: any, b: any) => a.paragraphIndex - b.paragraphIndex)
  .map((c: any) => ({ index: c.paragraphIndex as number, level: (c.proposedLevel ?? c.level) as number }));

describe('golden: identitet na stvarnim fixtureima', () => {
  let golden: Golden[] = [];
  beforeAll(async () => {
    golden = await loadGolden();
  }, 300000);
  it('ucitava fixture (bez skracenog pregleda)', () => {
    expect(golden.map((g) => g.name)).toEqual(FIXTURES);
    for (const g of golden) expect(g.result.preview.truncated, g.name).toBe(false);
  });

  it('razine: levelWarnings nad Lektinim naslovima daje Lektina upozorenja, i na pomaknutoj razini', () => {
    let generated = 0;
    for (const g of golden) {
      const base = detectHeadingStructure(g.paragraphs);
      expect(levelWarnings(headingLevelsOf(base)), g.name).toEqual(base.warnings.map((w) => ({ kind: w.kind, index: w.paragraphIndex })));
      // Generator: drugi oznaceni naslov spusti za dvije razine; mora nastati preskocena razina.
      const styled = g.paragraphs.filter((p) => typeof p.headingLevel === 'number');
      const target = styled[1];
      if (!target) continue;
      const shifted = g.paragraphs.map((p) => (p === target ? { ...p, headingLevel: (styled[0]?.headingLevel ?? 1) + 2 } : p));
      const lekta = detectHeadingStructure(shifted);
      const lektaWarnings = lekta.warnings.map((w) => ({ kind: w.kind, index: w.paragraphIndex }));
      expect(lektaWarnings.some((w) => w.kind === 'skipped-level' && w.index === target.index), `${g.name}: generator nije proizveo preskocenu razinu`).toBe(true);
      expect(levelWarnings(headingLevelsOf(lekta)), g.name).toEqual(lektaWarnings);
      expect(checkHeadings(coreDocFromParagraphs(shifted)).some((f) => f.id === 'skipped-level' && f.block === target.index), g.name).toBe(true);
      generated += 1;
    }
    expect(generated).toBeGreaterThanOrEqual(4);
  });

  it('upisan sadrzaj: oboje prazno na izvorniku, oboje nalaze umetnuti sadrzaj', () => {
    expect(golden).toHaveLength(FIXTURES.length);
    for (const g of golden) {
      expect(manualTocCandidates(g.paragraphs), g.name).toEqual([]);
      expect(manualContents(coreDocFromParagraphs(g.paragraphs)), g.name).toBeNull();
      const shifted = g.paragraphs.map((p) => ({ ...p, index: p.index + 3 }));
      const withToc: Paragraph[] = [{ index: 1, text: 'Sadržaj', headingLevel: null }, { index: 2, text: '1. Uvod\t3', headingLevel: null }, { index: 3, text: '2. Metode ........ 5', headingLevel: null }, ...shifted];
      const lekta = manualTocCandidates(withToc);
      const mine = manualContents(coreDocFromParagraphs(withToc));
      expect(lekta.length, g.name).toBe(1);
      expect(mine, g.name).toEqual({ block: 1, entries: 2 });
      expect(lekta[0]?.startParagraphIndex).toBe(2);
    }
  });

  it('obvezni dijelovi: stanje analize i jezgre se slazu osim popisanih razlika po dizajnu', () => {
    const diffs: string[] = [];
    let compared = 0;
    for (const g of golden) {
      const headings = coreDocFromParagraphs(g.paragraphs).blocks.filter((b) => b.kind === 'heading');
      for (const c of g.result.details.requiredSectionsStructure?.candidates ?? []) {
        const lekta = c.present ? 'present' : (c.warnings ?? []).includes('više mogućih sidara') ? 'doubt' : 'missing';
        const found = headings.filter((h) => matchesAlias(h.text, (c.aliases as string[]).map(normalize))).length;
        const core = found === 1 ? 'present' : found > 1 ? 'doubt' : 'missing';
        compared += 1;
        if (lekta !== core) diffs.push(`${g.name} ${c.kind} lekta=${lekta} core=${core}`);
      }
    }
    expect(compared).toBeGreaterThanOrEqual(8);
    expect(diffs).toEqual(EXPECTED_SECTION_DIFFS);
  });
});
