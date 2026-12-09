/**
 * Dorada popravka nakon audita placenog popravka (2026-12-09): rucni broj s tabulatorom, tekstualni
 * okviri u popravku naslova i polozaj obveznih dijelova. Helper vraca popis problema; prazan je
 * cisto. Koriste ga jedinicni test (baseline) i `tests/gate-mutations-repair-dorada.test.ts`
 * (mutant mora dati tocan popis).
 */
import { extractBodyParagraphs } from '../../src/analysis/typography-structure';
import type { analyzeRequiredSectionsStructure } from '../../src/analysis/required-sections-structure';
import type { requiredSectionFixer } from '../../src/repair/required-section-fixer';
import type { headingStyleFixer, DocxXmlParts } from '../../src/repair/fixers';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"';
const doc = (body: string) => `<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`;
const STYLES = `<w:styles ${NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
const NUMBERING = `<w:numbering ${NS}></w:numbering>`;
const NUMBERED = { numbering: { maxLevel: 3, format: 'decimal' as const, trailingDot: true } };

/** Odlomak; `\t` u tekstu postaje `<w:tab/>` u istom runu, kao u Wordovom zapisu. */
function para(text: string, pPr = '', extraRun = ''): string {
  const runs = text.split('\t').map((part, i) => `<w:r>${i ? '<w:tab/>' : ''}<w:t xml:space="preserve">${part}</w:t></w:r>`).join('');
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}${extraRun}</w:p>`;
}

/** Tekstualni okvir (VML) s jednim odlomkom i izravnim fontom i velicinom. */
const textBox = (text: string) => `<w:r><w:pict><v:shape style="width:100pt;height:40pt"><v:textbox><w:txbxContent><w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/></w:rPr><w:t>${text}</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;

/** Odlomci na razini tijela s vlastitim vidljivim tekstom (tabulator kao `\t`, bez okvira). */
function ownTexts(documentXml: string): string[] {
  return extractBodyParagraphs(documentXml).map((range) => {
    const own = range.xml.replace(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g, '');
    return [...own.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>/g)].map((m) => (m[1] === undefined ? '\t' : m[1])).join('');
  });
}

const boxes = (xml: string) => xml.match(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g) ?? [];

type HeadingFixer = typeof headingStyleFixer;
type HeadingTargets = Parameters<HeadingFixer>[1];

interface HeadingScenario {
  name: string;
  body: string;
  targets: HeadingTargets;
  /** Ocekivani vlastiti tekst odlomaka tijela nakon prve primjene. */
  texts?: string[];
  /** Fixer ne smije primijeniti nista (meta je u okviru). */
  notApplied?: string;
  /** Tab-stop u w:pPr mora prezivjeti. */
  keepsTabStop?: boolean;
}

export const HEADING_SCENARIOS: HeadingScenario[] = [
  {
    name: 'rucni broj s tabulatorom',
    body: para('1.\tUvod') + para('Tijelo rada.'),
    targets: [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }],
    texts: ['Uvod', 'Tijelo rada.'],
  },
  {
    name: 'viserazinski rucni broj s tabulatorom',
    body: para('2.1.\tMetode') + para('Tijelo rada.'),
    targets: [{ paragraphIndex: 1, level: 2, numbered: true, removeManualNumbering: true }],
    texts: ['Metode', 'Tijelo rada.'],
  },
  {
    name: 'tab-stop u svojstvima odlomka ostaje',
    body: para('1.\tUvod', '<w:tabs><w:tab w:val="left" w:pos="567"/></w:tabs>') + para('Tijelo rada.'),
    targets: [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }],
    texts: ['Uvod', 'Tijelo rada.'],
    keepsTabStop: true,
  },
  // Susjedni oblici koje popravak ne smije dirati drukcije nego prije.
  {
    name: 'rucni broj s razmakom',
    body: para('1. Uvod') + para('Tijelo rada.'),
    targets: [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }],
    texts: ['Uvod', 'Tijelo rada.'],
  },
  {
    name: 'tabulator usred naslova bez rucnog broja',
    body: para('Uvod\ti cilj') + para('Tijelo rada.'),
    targets: [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true }],
    texts: ['Uvod\ti cilj', 'Tijelo rada.'],
  },
  {
    name: 'meta je odlomak unutar tekstualnog okvira',
    body: para('Naslovnica', '', textBox('1. Okvir')) + para('1. Uvod'),
    targets: [{ paragraphIndex: 2, level: 1, numbered: true, removeManualNumbering: true, clearDirectFont: true, clearDirectSize: true }],
    notApplied: 'unsupported-structure',
  },
  {
    name: 'meta sidri tekstualni okvir',
    body: para('1.\tUvod', '', textBox('2. Okvir')) + para('Tijelo rada.'),
    targets: [{ paragraphIndex: 1, level: 1, numbered: true, removeManualNumbering: true, clearDirectFont: true, clearDirectSize: true }],
    texts: ['Uvod', 'Tijelo rada.'],
  },
];

/** Problemi popravka naslova: tekst, okviri, tab-stop i idempotencija dvama prolazima. */
export function headingDoradaProblems(fixer: HeadingFixer): string[] {
  const problems: string[] = [];
  for (const s of HEADING_SCENARIOS) {
    const parts: DocxXmlParts = { documentXml: doc(s.body), stylesXml: STYLES, numberingXml: NUMBERING };
    const first = fixer(parts, s.targets, NUMBERED);
    const out = first.parts.documentXml;
    if (s.notApplied) {
      if (first.applied || first.reason !== s.notApplied) problems.push(`${s.name}: primijenjeno ili krivi razlog (${first.applied ? 'primijenjeno' : first.reason})`);
      if (out !== parts.documentXml) problems.push(`${s.name}: dokument je izmijenjen`);
      continue;
    }
    if (!first.applied) { problems.push(`${s.name}: fixer nije primijenjen (${first.reason})`); continue; }
    if (s.texts && JSON.stringify(ownTexts(out)) !== JSON.stringify(s.texts)) problems.push(`${s.name}: tekst ${JSON.stringify(ownTexts(out))}`);
    if (JSON.stringify(boxes(out)) !== JSON.stringify(boxes(parts.documentXml))) problems.push(`${s.name}: tekstualni okvir je izmijenjen`);
    if (s.keepsTabStop && !out.includes('<w:tab w:val="left" w:pos="567"/>')) problems.push(`${s.name}: tab-stop je uklonjen`);
    const second = fixer(first.parts, s.targets, NUMBERED);
    if (second.applied || second.parts.documentXml !== out) problems.push(`${s.name}: druga primjena mijenja dokument`);
  }
  return problems;
}

type Analyze = typeof analyzeRequiredSectionsStructure;
type SectionFixer = typeof requiredSectionFixer;

const h = (text: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

interface PlacementScenario {
  name: string;
  blocks: string[];
  profile: Array<{ key: string; label: string }>;
  expected: string[];
}

export const PLACEMENT_SCENARIOS: PlacementScenario[] = [
  {
    name: 'dio ide ispred sljedeceg dijela iz reda profila',
    blocks: [h('Sažetak'), p('Tijelo sazetka.'), h('Ključne riječi'), p('a, b'), h('Uvod'), p('Tijelo uvoda.'), h('Prilozi'), p('Prilog 1.')],
    profile: [{ key: 'sazetak', label: 'Sažetak' }, { key: 'abstract', label: 'Abstract' }, { key: 'kljucne-rijeci', label: 'Ključne riječi' }, { key: 'prilozi', label: 'Prilozi' }],
    expected: ['Sažetak', 'Tijelo sazetka.', 'Abstract', 'Ključne riječi', 'a, b', 'Uvod', 'Tijelo uvoda.', 'Prilozi', 'Prilog 1.'],
  },
  {
    name: 'dio ide iza prethodnog dijela iz reda profila i kad je on na kraju rada',
    blocks: [h('Uvod'), p('Tijelo uvoda.'), h('Zaključak'), p('Tijelo zakljucka.'), h('Sažetak'), p('Tijelo sazetka.')],
    profile: [{ key: 'sazetak', label: 'Sažetak' }, { key: 'kljucne-rijeci', label: 'Ključne riječi' }],
    expected: ['Uvod', 'Tijelo uvoda.', 'Zaključak', 'Tijelo zakljucka.', 'Sažetak', 'Tijelo sazetka.', 'Ključne riječi'],
  },
  {
    name: 'prilozi idu na kraj rada, ne iza sazetka',
    blocks: [h('Sažetak'), p('Tijelo sazetka.'), h('Uvod'), p('Tijelo uvoda.'), h('Literatura'), p('Zapis literature, 2020.')],
    profile: [{ key: 'sazetak', label: 'Sažetak' }, { key: 'prilozi', label: 'Prilozi' }],
    expected: ['Sažetak', 'Tijelo sazetka.', 'Uvod', 'Tijelo uvoda.', 'Literatura', 'Zapis literature, 2020.', 'Prilozi'],
  },
  {
    name: 'prilozi idu iza zadnjeg odlomka s tekstom',
    blocks: [h('Uvod'), p('Tijelo uvoda.'), h('Literatura'), p('Zapis literature, 2020.')],
    profile: [{ key: 'prilozi', label: 'Prilozi' }],
    expected: ['Uvod', 'Tijelo uvoda.', 'Literatura', 'Zapis literature, 2020.', 'Prilozi'],
  },
  {
    name: 'kljuc profila keywordsEn je engleske kljucne rijeci',
    blocks: [h('Sažetak'), p('Tijelo sazetka.'), h('Uvod'), p('Tijelo uvoda.')],
    profile: [{ key: 'sazetak', label: 'Sažetak' }, { key: 'keywordsEn', label: 'keywords' }],
    expected: ['Sažetak', 'Tijelo sazetka.', 'keywords', 'Uvod', 'Tijelo uvoda.'],
  },
  // Susjedni oblik koji se ne smije promijeniti: bez ijednog postojeceg dijela sidro je uvod.
  {
    name: 'bez postojeceg dijela oba dijela idu ispred uvoda redom profila',
    blocks: [h('Uvod'), p('Tijelo uvoda.')],
    profile: [{ key: 'abstract', label: 'Abstract' }, { key: 'keywords', label: 'Keywords' }],
    expected: ['Abstract', 'Keywords', 'Uvod', 'Tijelo uvoda.'],
  },
];

function bodyTexts(documentXml: string): string[] {
  return extractBodyParagraphs(documentXml).map((r) => [...r.xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(''));
}

function plan(analyze: Analyze, documentXml: string, profile: PlacementScenario['profile']) {
  const ranges = extractBodyParagraphs(documentXml);
  const paragraphs = bodyTexts(documentXml).map((text, i) => ({ index: i + 1, text, headingLevel: /w:val="Heading1"/.test(ranges[i].xml) ? 1 : null }));
  const structure = analyze({ documentXml, paragraphs, profileRequiredSections: profile });
  return structure.candidates.filter((c) => !c.present && c.insertionAnchor).map((c) => ({
    id: c.id, kind: c.kind, label: c.label, insertionAnchor: c.insertionAnchor!, headingLevel: 1, numbered: false, confirmed: true as const,
  }));
}

/** Analiza pa `required-section-fixer`, dvaput; drugi prolaz (ponovna analiza) mora biti no-op. */
export function placementProblems(analyze: Analyze, fixer: SectionFixer): string[] {
  const problems: string[] = [];
  for (const s of PLACEMENT_SCENARIOS) {
    const documentXml = doc(s.blocks.join(''));
    const sections = plan(analyze, documentXml, s.profile);
    const first = fixer({ documentXml, stylesXml: STYLES }, { version: 1, sections });
    const texts = bodyTexts(first.parts.documentXml);
    if (JSON.stringify(texts) !== JSON.stringify(s.expected)) problems.push(`${s.name}: ${JSON.stringify(texts)}`);
    const again = plan(analyze, first.parts.documentXml, s.profile);
    if (again.length) problems.push(`${s.name}: drugi prolaz opet umece ${again.map((x) => x.label).join(', ')}`);
  }
  return problems;
}
