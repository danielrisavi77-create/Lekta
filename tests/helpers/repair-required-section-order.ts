/**
 * Polozaj i redoslijed dijelova koje umece `required-section-fixer` (audit placenog popravka,
 * 2026-12-09). Sinteticki dokumenti s poznatim sidrom; vraca popis problema, prazan je cisto.
 *
 * Dva izmjerena kvara:
 *   1. sidro je naslov "Sazetak" s polozajem `after`, a novi dio je zavrsavao izmedju naslova i
 *      njegova tijela (fpzg-novinarstvo-bibliografija);
 *   2. dva dijela na istom sidru umetala su se obrnutim redom: "kljucne rijeci / keywords" ispred
 *      "sazetak / abstract" (synthetic-libreoffice, anchor-cases, manual-toc, word-veliki-neuredan).
 */
import { extractBodyParagraphs } from '../../src/analysis/typography-structure';
import type { RequiredSectionFixParams } from '../../src/repair/required-section-fixer';
import type { DocxXmlParts, FixerOutput } from '../../src/repair/fixers';

export type RequiredSectionFixer = (parts: DocxXmlParts, params: RequiredSectionFixParams) => FixerOutput;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const h = (text: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const doc = (blocks: string[]) => `<w:document ${W}><w:body>${blocks.join('')}<w:sectPr/></w:body></w:document>`;

const visible = (xml: string) => extractBodyParagraphs(xml).map((r) => [...r.xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(''));

interface OrderScenario {
  name: string;
  blocks: string[];
  sections: Array<{ kind: RequiredSectionFixParams['sections'][number]['kind']; label: string; anchor: number; position: 'before' | 'after' }>;
  expected: string[];
}

export const ORDER_SCENARIOS: OrderScenario[] = [
  {
    name: 'sidro je naslov sazetka, polozaj after',
    blocks: [h('Sazetak'), p('Tijelo sazetka.'), h('1. Uvod'), p('Tijelo uvoda.')],
    sections: [{ kind: 'keywords-hr', label: 'Ključne riječi', anchor: 1, position: 'after' }],
    expected: ['Sazetak', 'Tijelo sazetka.', 'Ključne riječi', '1. Uvod', 'Tijelo uvoda.'],
  },
  {
    name: 'sidro je zadnji naslov, polozaj after',
    blocks: [h('1. Uvod'), p('Tijelo uvoda.'), h('Abstract'), p('Abstract body.')],
    sections: [{ kind: 'keywords-en', label: 'Keywords', anchor: 3, position: 'after' }],
    expected: ['1. Uvod', 'Tijelo uvoda.', 'Abstract', 'Abstract body.', 'Keywords'],
  },
  {
    name: 'sidro je odlomak tijela, polozaj after',
    blocks: [h('1. Uvod'), p('Tijelo uvoda.'), p('Zavrsni odlomak.')],
    sections: [{ kind: 'abstract', label: 'Abstract', anchor: 2, position: 'after' }],
    expected: ['1. Uvod', 'Tijelo uvoda.', 'Abstract', 'Zavrsni odlomak.'],
  },
  {
    name: 'dva dijela na istom sidru before',
    blocks: [h('Uvod'), p('Tijelo uvoda.')],
    sections: [
      { kind: 'abstract', label: 'sažetak / abstract', anchor: 1, position: 'before' },
      { kind: 'keywords-en', label: 'ključne riječi / keywords', anchor: 1, position: 'before' },
    ],
    expected: ['sažetak / abstract', 'ključne riječi / keywords', 'Uvod', 'Tijelo uvoda.'],
  },
];

export function runOrderScenario(fixer: RequiredSectionFixer, s: OrderScenario) {
  const documentXml = doc(s.blocks);
  const ranges = extractBodyParagraphs(documentXml);
  const params: RequiredSectionFixParams = {
    version: 1,
    sections: s.sections.map((x) => ({
      id: x.kind, kind: x.kind, label: x.label,
      insertionAnchor: { paragraphIndex: x.anchor, anchorFingerprint: ranges[x.anchor - 1].fingerprint, position: x.position },
      headingLevel: 1, numbered: false, confirmed: true as const,
    })),
  };
  const parts = { documentXml, stylesXml: `<w:styles ${W}></w:styles>` };
  const first = fixer(parts, params);
  const second = fixer(first.parts, params);
  return { first, second, texts: visible(first.parts.documentXml) };
}

export function requiredSectionOrderProblems(fixer: RequiredSectionFixer): string[] {
  const problems: string[] = [];
  for (const s of ORDER_SCENARIOS) {
    const { first, second, texts } = runOrderScenario(fixer, s);
    if (JSON.stringify(texts) !== JSON.stringify(s.expected)) problems.push(`${s.name}: ocekivano ${JSON.stringify(s.expected)}, dobiveno ${JSON.stringify(texts)}`);
    if (second.applied || second.parts.documentXml !== first.parts.documentXml) problems.push(`${s.name}: druga primjena mijenja dokument`);
  }
  return problems;
}
