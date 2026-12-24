/**
 * Scenariji za sidro obveznog dijela uz sadrzaj (audit placenog popravka, 2026-12-09).
 *
 * Helper vraca popis problema; prazan popis znaci cisto. Koriste ga jedinicni test (baseline) i
 * `tests/gate-mutations-repair-sidro.test.ts` (mutant mora dati tocan popis).
 */
import type { analyzeRequiredSectionsStructure } from '../../src/analysis/required-sections-structure';
import { NEMA_UVODA } from './required-section-safe-place';

type Analyze = typeof analyzeRequiredSectionsStructure;

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const doc = (body: string) => `<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`;
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** Odlomak; `\t` u tekstu postaje `<w:tab/>`, kao u pravom Wordovom zapisu. */
function para(text: string, style?: string): string {
  const runs = text.split('\t').map((part) => `<w:r><w:t xml:space="preserve">${esc(part)}</w:t></w:r>`).join('<w:r><w:tab/></w:r>');
  return `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${runs}</w:p>`;
}

interface Row { text: string; style?: string; level?: number }
interface Scenario {
  name: string;
  rows: Row[];
  profile: Array<{ key: string; label: string }>;
  /** Ocekivano sidro za nedostajuci dio, ili ocekivana presuda za postojeci. */
  expect: { kind: string; reason: string } | { kind: string; anchor: { paragraphIndex: number; anchorText: string; position: 'before' | 'after' } } | { kind: string; present: true; confidence: 'high' };
}

const TIJELO = 'Tijelo rada dovoljne duljine da nije naslov, sa zavrsnom tockom.';
const ABSTRACT = [{ key: 'abstract', label: 'Abstract' }];

export const SIDRO_SCENARIJI: Scenario[] = [
  {
    name: 'rucni sadrzaj s tabulatorom',
    rows: [{ text: 'Sadrzaj' }, { text: '1. Uvod\t1' }, { text: '2. Metode\t3' }, { text: '1.\tUvod', style: 'Heading1', level: 1 }, { text: TIJELO }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 4, anchorText: '1 uvod', position: 'before' } },
  },
  {
    name: 'rucni sadrzaj nakon zamjene tabulatora razmakom',
    rows: [{ text: 'Sadrzaj' }, { text: '1. Uvod 1' }, { text: '2. Metode 3' }, { text: '1. Uvod', style: 'Heading1', level: 1 }, { text: TIJELO }, { text: '2. Metode', style: 'Heading1', level: 1 }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 4, anchorText: '1 uvod', position: 'before' } },
  },
  {
    name: 'vodilica od tocaka',
    rows: [{ text: 'Uvod ........ 1' }, { text: 'Uvod', style: 'Heading1', level: 1 }, { text: TIJELO }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 2, anchorText: 'uvod', position: 'before' } },
  },
  {
    name: 'Wordov stil stavke sadrzaja',
    rows: [{ text: 'Uvod', style: 'TOC1' }, { text: 'Uvod', style: 'Heading1', level: 1 }, { text: TIJELO }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 2, anchorText: 'uvod', position: 'before' } },
  },
  {
    name: 'stavka sadrzaja ne udvostrucuje postojeci dio',
    rows: [{ text: 'Sažetak\t2' }, { text: 'Sažetak', style: 'Heading1', level: 1 }, { text: TIJELO }],
    profile: [{ key: 'summary-hr', label: 'Sažetak' }],
    expect: { kind: 'summary-hr', present: true, confidence: 'high' },
  },
  // Susjedni oblici koje popravak NE smije dirati.
  {
    name: 'naslov koji zavrsava brojem nije stavka sadrzaja',
    rows: [{ text: 'Sažetak 2026', style: 'Heading1', level: 1 }, { text: TIJELO }],
    profile: [{ key: 'summary-hr', label: 'Sažetak' }],
    expect: { kind: 'summary-hr', present: true, confidence: 'high' },
  },
  {
    name: 'rad bez sadrzaja sidri na uvod',
    rows: [{ text: 'Uvod', style: 'Heading1', level: 1 }, { text: TIJELO }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 1, anchorText: 'uvod', position: 'before' } },
  },
  {
    name: 'rad bez uvoda sa stavkom popisa na kraju',
    rows: [{ text: TIJELO }, { text: 'Slika prva ........ 3' }],
    profile: ABSTRACT,
    // Do 2026-12-24 sidro je bilo iza zadnjeg odlomka teksta; bez uvoda i susjeda ne nudi se nista.
    expect: { kind: 'abstract', reason: NEMA_UVODA },
  },
  {
    name: 'prilozi ne idu iza stavke popisa na kraju',
    rows: [{ text: TIJELO }, { text: 'Slika prva ........ 3' }],
    profile: [{ key: 'appendices', label: 'Prilozi' }],
    expect: { kind: 'appendices', anchor: { paragraphIndex: 1, anchorText: 'tijelo rada dovoljne duljine da nije naslov sa zavrsnom tockom', position: 'after' } },
  },
  {
    name: 'stavka sadrzaja uz uvod bez stila naslova',
    rows: [{ text: 'Uvod', style: 'TOC1' }, { text: 'Uvod' }, { text: TIJELO }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 2, anchorText: 'uvod', position: 'before' } },
  },
  {
    name: 'numerirani naslov bez broja stranice',
    rows: [{ text: '1. Uvod', style: 'Heading1', level: 1 }, { text: TIJELO }, { text: '2. Metode', style: 'Heading1', level: 1 }],
    profile: ABSTRACT,
    expect: { kind: 'abstract', anchor: { paragraphIndex: 1, anchorText: '1 uvod', position: 'before' } },
  },
];

export function requiredSectionAnchorProblems(analyze: Analyze): string[] {
  const problems: string[] = [];
  for (const scenario of SIDRO_SCENARIJI) {
    const result = analyze({
      documentXml: doc(scenario.rows.map((row) => para(row.text, row.style)).join('')),
      paragraphs: scenario.rows.map((row, i) => ({ index: i + 1, text: row.text, headingLevel: row.level ?? null })),
      profileRequiredSections: scenario.profile,
    });
    const candidate = result.candidates.find((c) => c.kind === scenario.expect.kind);
    if (!candidate) { problems.push(`${scenario.name}: nema kandidata ${scenario.expect.kind}`); continue; }
    if ('present' in scenario.expect) {
      if (!candidate.present || candidate.confidence !== 'high') problems.push(`${scenario.name}: ${scenario.expect.kind} present=${candidate.present} confidence=${candidate.confidence}`);
      continue;
    }
    const a = candidate.insertionAnchor;
    if ('reason' in scenario.expect) {
      if (a || candidate.confidence !== 'low' || !candidate.warnings.includes(scenario.expect.reason)) problems.push(`${scenario.name}: ${a ? `sidro ${a.paragraphIndex}` : 'nema razloga'}, ocekivan razlog`);
      continue;
    }
    const got = a ? `${a.paragraphIndex} "${a.anchorText}" ${a.position}` : 'bez sidra';
    const want = `${scenario.expect.anchor.paragraphIndex} "${scenario.expect.anchor.anchorText}" ${scenario.expect.anchor.position}`;
    if (got !== want) problems.push(`${scenario.name}: sidro ${got}, ocekivano ${want}`);
  }
  return problems;
}
