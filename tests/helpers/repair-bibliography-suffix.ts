/**
 * Gard sufiksa a/b/c u `bibliography-repair-fixer` (audit placenog popravka, 2026-12-09).
 *
 * Vraca popis problema nad tablicom scenarija; prazan popis je cisto. Mutacije u
 * `tests/gate-mutations-repair-fixeri.test.ts` tvrde tocan popis koji mutant izaziva.
 *
 * Ugovor koji se provjerava:
 *   - sufiks samo kad nakon uklanjanja duplikata ostanu barem dva zapisa istog autora i godine;
 *   - sufiks ide uz GODINU IZDANJA iz parsiranog zapisa, ne uz prvu godinu u odlomku;
 *   - kad citat u tekstu spominje autora i godinu, sufiks se ne dodaje (fixer citat ne azurira);
 *   - slova idu bez rupe redom kojim zapisi stoje nakon popravka;
 *   - druga primjena istog zahtjeva na izlaz ne mijenja dokument.
 */
import { bibliographyAnchorFingerprint } from '../../src/analysis/bibliography-structure';
import type { BibliographyRepairParams } from '../../src/repair/bibliography-repair-fixer';
import type { DocxXmlParts, FixerOutput } from '../../src/repair/fixers';

export type BibliographyFixer = (parts: DocxXmlParts, params: BibliographyRepairParams) => FixerOutput;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const SPLIT_PREFIX = '\u0000split:';

function blockFor(text: string): string {
  // Zapis s dva <w:t> (naslov kurzivom): fixer ne zna koji cvor nosi godinu.
  if (!text.startsWith(SPLIT_PREFIX)) return paragraph(text);
  const [head, tail] = text.slice(SPLIT_PREFIX.length).split('|');
  return `<w:p><w:r><w:t xml:space="preserve">${head}</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>${tail}</w:t></w:r></w:p>`;
}

export function visibleTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)]
    .map((m) => [...m[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join(''));
}

export interface SuffixScenario {
  name: string;
  body: string[];
  entries: Array<{ index: number; id: string; remove?: boolean }>;
  suffixes: Array<{ entryId: string; suffix: string }>;
  order?: string[];
  expected: string[];
}

export const SUFFIX_SCENARIOS: SuffixScenario[] = [
  {
    name: 'S1 duplikat uklonjen, ostaje jedan zapis',
    body: ['Uvod (Antić, 2020).', 'Literatura', 'Antić, A. (2020). Naslov.', 'Antić, A. (2020). Naslov.'],
    entries: [{ index: 3, id: 'a1' }, { index: 4, id: 'a2', remove: true }],
    suffixes: [{ entryId: 'a1', suffix: 'a' }, { entryId: 'a2', suffix: 'b' }],
    expected: ['Uvod (Antić, 2020).', 'Literatura', 'Antić, A. (2020). Naslov.'],
  },
  {
    name: 'S2 dva zapisa, citat u tekstu',
    body: ['Kako navodi (Antić, 2021), tako je.', 'Literatura', 'Antić, A. (2021). Prvi naslov.', 'Antić, A. (2021). Drugi naslov.'],
    entries: [{ index: 3, id: 'b1' }, { index: 4, id: 'b2' }],
    suffixes: [{ entryId: 'b1', suffix: 'a' }, { entryId: 'b2', suffix: 'b' }],
    expected: ['Kako navodi (Antić, 2021), tako je.', 'Literatura', 'Antić, A. (2021). Prvi naslov.', 'Antić, A. (2021). Drugi naslov.'],
  },
  {
    name: 'S3 godina iz naslova ispred godine izdanja, bez citata',
    body: ['Uvod bez citata.', 'Literatura', 'Antić, Ana. Rat 1991. Zagreb: Školska knjiga, 2021.', 'Antić, Ana. Mir. Zagreb: Školska knjiga, 2021.'],
    entries: [{ index: 3, id: 'c1' }, { index: 4, id: 'c2' }],
    suffixes: [{ entryId: 'c1', suffix: 'a' }, { entryId: 'c2', suffix: 'b' }],
    expected: ['Uvod bez citata.', 'Literatura', 'Antić, Ana. Rat 1991. Zagreb: Školska knjiga, 2021a.', 'Antić, Ana. Mir. Zagreb: Školska knjiga, 2021b.'],
  },
  {
    name: 'S4 tri zapisa, srednji je duplikat, bez citata',
    body: ['Uvod bez citata.', 'Literatura', 'Babić, B. (2019). Alfa.', 'Babić, B. (2019). Alfa.', 'Babić, B. (2019). Beta.'],
    entries: [{ index: 3, id: 'd1' }, { index: 4, id: 'd2', remove: true }, { index: 5, id: 'd3' }],
    suffixes: [{ entryId: 'd1', suffix: 'a' }, { entryId: 'd2', suffix: 'b' }, { entryId: 'd3', suffix: 'c' }],
    expected: ['Uvod bez citata.', 'Literatura', 'Babić, B. (2019a). Alfa.', 'Babić, B. (2019b). Beta.'],
  },
  {
    name: 'S5 jedan clan grupe ima dva <w:t>, bez citata',
    body: ['Uvod bez citata.', 'Literatura', 'Bagić, Dragan (2011) Prvi naslov. Zagreb: FPZG.', `${SPLIT_PREFIX}Bagić, Dragan (2011) |Drugi naslov. Zagreb: FPZG.`],
    entries: [{ index: 3, id: 'e1' }, { index: 4, id: 'e2' }],
    suffixes: [{ entryId: 'e1', suffix: 'a' }, { entryId: 'e2', suffix: 'b' }],
    expected: ['Uvod bez citata.', 'Literatura', 'Bagić, Dragan (2011) Prvi naslov. Zagreb: FPZG.', 'Bagić, Dragan (2011) Drugi naslov. Zagreb: FPZG.'],
  },
  {
    name: 'S6 dva zapisa, citat s drugom godinom istog autora',
    body: ['Kako navodi (Antić, 2018), tako je.', 'Literatura', 'Antić, A. (2021). Prvi naslov.', 'Antić, A. (2021). Drugi naslov.'],
    entries: [{ index: 3, id: 'f1' }, { index: 4, id: 'f2' }],
    suffixes: [{ entryId: 'f1', suffix: 'a' }, { entryId: 'f2', suffix: 'b' }],
    expected: ['Kako navodi (Antić, 2018), tako je.', 'Literatura', 'Antić, A. (2021a). Prvi naslov.', 'Antić, A. (2021b). Drugi naslov.'],
  },
  {
    // Kao S1, ali bez citata: jedini razlog da sufiksa nema je samotni zapis.
    name: 'S7 duplikat uklonjen, ostaje jedan zapis, bez citata',
    body: ['Uvod bez citata.', 'Literatura', 'Antić, A. (2020). Naslov.', 'Antić, A. (2020). Naslov.'],
    entries: [{ index: 3, id: 'g1' }, { index: 4, id: 'g2', remove: true }],
    suffixes: [{ entryId: 'g1', suffix: 'a' }, { entryId: 'g2', suffix: 'b' }],
    expected: ['Uvod bez citata.', 'Literatura', 'Antić, A. (2020). Naslov.'],
  },
];

export function runSuffixScenario(fixer: BibliographyFixer, s: SuffixScenario) {
  const plain = (text: string) => text.startsWith(SPLIT_PREFIX) ? text.slice(SPLIT_PREFIX.length).replace('|', '') : text;
  const documentXml = `<w:document ${W}><w:body>${s.body.map(blockFor).join('')}<w:sectPr/></w:body></w:document>`;
  const params: BibliographyRepairParams = {
    version: 1,
    entries: s.entries.map((e) => ({
      id: e.id,
      paragraphIndices: [e.index],
      anchorFingerprint: bibliographyAnchorFingerprint([e.index], plain(s.body[e.index - 1])),
      ...(e.remove ? { remove: true } : {}),
    })),
    suffixes: s.suffixes,
    ...(s.order ? { order: s.order } : {}),
  };
  const first = fixer({ documentXml, stylesXml: '' }, params);
  const second = fixer(first.parts, params);
  return { first, second, texts: visibleTexts(first.parts.documentXml) };
}

export function bibliographySuffixProblems(fixer: BibliographyFixer): string[] {
  const problems: string[] = [];
  for (const s of SUFFIX_SCENARIOS) {
    const { first, second, texts } = runSuffixScenario(fixer, s);
    if (JSON.stringify(texts) !== JSON.stringify(s.expected)) problems.push(`${s.name}: ocekivano ${JSON.stringify(s.expected)}, dobiveno ${JSON.stringify(texts)}`);
    if (second.applied || second.parts.documentXml !== first.parts.documentXml) problems.push(`${s.name}: druga primjena mijenja dokument`);
  }
  return problems;
}
