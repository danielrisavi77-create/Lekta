/**
 * Strana umetanja prema profilu (B7, odluka 2026-12-24): "kraj" ne ide uz prednjeg susjeda, prednji ne ide uz
 * straznjeg, a dio izmedju zakljucka i literature se bez istovrsnog susjeda ne nudi. Radovi i profil su izmisljeni.
 *
 * Helper vraca popis problema; prazan popis znaci cisto.
 */
import { BEFORE_REFERENCES, NO_PLACE, type analyzeRequiredSectionsStructure, type RequiredSectionKind, type SectionPlaces } from '../../src/analysis/required-sections-structure';

type Row = [text: string, style?: string];

const T: Row = ['Izmisljeno tijelo odlomka koje je dovoljno dugo da ga ni analiza ni popravak ne procitaju kao naslov, uz zavrsnu tocku na kraju.'];
const part = (title: string): Row[] => [[title, 'Heading1'], T];
const BODY: Row[] = [...part('Uvod'), ...part('Rasprava'), ...part('Zaključak')];
const REFS: Row[] = part('Literatura');
const LABELS: Partial<Record<RequiredSectionKind, string>> = {
  'originality-statement': 'Izjava o autorstvu', 'summary-hr': 'Sažetak', 'keywords-hr': 'Ključne riječi', abstract: 'Abstract', 'keywords-en': 'Keywords',
  'figure-list': 'Popis slika', 'abbreviation-list': 'Popis kratica', appendices: 'Prilozi',
};
/** Profil oblika FPZG: izjava sprijeda, sazeci i kljucne rijeci na kraju, prilozi ispred njih. */
export const FPZG_SHAPE: RequiredSectionKind[] = ['originality-statement', 'appendices', 'summary-hr', 'keywords-hr', 'abstract', 'keywords-en'];
export const FPZG_PLACES: SectionPlaces = { 'summary-hr': 'end', 'keywords-hr': 'end', abstract: 'end', 'keywords-en': 'end' };
const LISTS: RequiredSectionKind[] = ['figure-list', 'abbreviation-list', 'summary-hr'];
const LIST_PLACES: SectionPlaces = { 'figure-list': 'before-references', 'abbreviation-list': 'before-references', 'summary-hr': 'end' };

export const profileSections = (kinds: readonly RequiredSectionKind[]) => kinds.map((kind) => ({ key: kind === 'keywords-hr' ? 'kljucne-rijeci' : kind, label: LABELS[kind]! }));
export const structureRules = (kinds: readonly RequiredSectionKind[]) => ({ order: [...kinds], labels: LABELS });

/** `at`: po nedostajucem dijelu "tekst sidra | polozaj" ili razlog. */
const CASES: Array<{ name: string; kinds: RequiredSectionKind[]; places?: SectionPlaces; rows: Row[]; tail?: string; at: Partial<Record<RequiredSectionKind, string>> }> = [
  { name: 'kraj uz izjavu sprijeda', kinds: ['originality-statement', 'summary-hr'], places: FPZG_PLACES, rows: [...part('Izjava o autorstvu'), ...BODY, ...REFS], at: { 'summary-hr': '10 after' } },
  { name: 'bez podatka ostaje uz izjavu', kinds: ['originality-statement', 'summary-hr'], rows: [...part('Izjava o autorstvu'), ...BODY, ...REFS], at: { 'summary-hr': '1 after' } },
  { name: 'kraj uz istovrsni dio sprijeda', kinds: ['summary-hr', 'keywords-hr'], places: FPZG_PLACES, rows: [...part('Sažetak'), ...BODY, ...REFS], at: { 'keywords-hr': '10 after' } },
  { name: 'kraj uz susjede na kraju', kinds: ['summary-hr', 'keywords-hr', 'abstract'], places: FPZG_PLACES, rows: [...BODY, ...REFS, ...part('Ključne riječi')], at: { 'summary-hr': '9 before', abstract: '9 after' } },
  { name: 'prednji uz straznjeg', kinds: ['originality-statement', 'summary-hr'], places: FPZG_PLACES, rows: [...BODY, ...REFS, ...part('Sažetak')], at: { 'originality-statement': '1 before' } },
  { name: 'prednji bez uvoda', kinds: ['originality-statement', 'summary-hr'], places: FPZG_PLACES, rows: [...part('Rasprava'), ...part('Sažetak')], at: { 'originality-statement': NO_PLACE } },
  { name: 'prednji uz priloge kad stranu nista ne dokazuje', kinds: ['originality-statement', 'appendices', 'summary-hr'], places: FPZG_PLACES, rows: [...part('Rasprava'), ...part('Prilozi'), ...part('Sažetak')], at: { 'originality-statement': NO_PLACE } },
  { name: 'kraj bez uvoda', kinds: ['summary-hr'], places: FPZG_PLACES, rows: [...part('Rasprava'), ...REFS], at: { 'summary-hr': '4 after' } },
  { name: 'bez uvoda stranu dokazuje literatura', kinds: ['summary-hr', 'keywords-hr'], places: FPZG_PLACES, rows: [...part('Rasprava'), ...REFS, ...part('Ključne riječi')], at: { 'summary-hr': '5 before' } },
  { name: 'kraj ne ide ispred literature uz popis', kinds: LISTS, places: LIST_PLACES, rows: [...BODY, ...part('Popis slika'), ...part('Popis kratica'), ...REFS], at: { 'summary-hr': '12 after' } },
  { name: 'kraj uz priloge ispred literature', kinds: ['appendices', 'summary-hr'], places: FPZG_PLACES, rows: [...BODY, ...part('Prilozi'), ...REFS], at: { 'summary-hr': '10 after' } },
  { name: 'izmedju zakljucka i literature bez susjeda', kinds: LISTS, places: LIST_PLACES, rows: [...BODY, ...REFS, ...part('Sažetak')], at: { 'figure-list': BEFORE_REFERENCES, 'abbreviation-list': BEFORE_REFERENCES } },
  { name: 'izmedju zakljucka i literature uz istovrsnog susjeda', kinds: LISTS, places: LIST_PLACES, rows: [...BODY, ...part('Popis kratica'), ...REFS, ...part('Sažetak')], at: { 'figure-list': '7 before' } },
  { name: 'istovrsni susjed ispred uvoda ne vrijedi', kinds: LISTS, places: LIST_PLACES, rows: [...part('Popis kratica'), ...BODY, ...REFS, ...part('Sažetak')], at: { 'figure-list': BEFORE_REFERENCES } },
  { name: 'iza zadnjeg teksta stoji tablica', kinds: ['summary-hr'], places: FPZG_PLACES, rows: [...BODY, ...REFS], tail: '<w:tbl><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>', at: { 'summary-hr': 'nije pronađeno sigurno body-level sidro za umetanje' } },
  { name: 'iza naslova na kraju stoji slika', kinds: ['summary-hr'], places: FPZG_PLACES, rows: [...BODY, ...REFS, ['Prilozi', 'Heading1']], tail: '<w:p><w:r><w:drawing/></w:r></w:p>', at: { 'summary-hr': '9 after' } },
];

export function sectionPlaceProblems(analyze: typeof analyzeRequiredSectionsStructure): string[] {
  return CASES.flatMap(({ name, kinds, places, rows, tail = '', at }) => {
    const body = rows.map(([text, style]) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`).join('');
    const { candidates } = analyze({
      documentXml: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}${tail}<w:sectPr/></w:body></w:document>`,
      paragraphs: rows.map(([text, style], i) => ({ index: i + 1, text, headingLevel: style ? 1 : null })),
      rules: structureRules(kinds),
      ...(places ? { places } : {}),
    });
    const got = Object.fromEntries(candidates.filter((c) => !c.present).map((c) => [c.kind, c.insertionAnchor ? `${c.insertionAnchor.paragraphIndex} ${c.insertionAnchor.position}` : c.warnings.join('; ')]));
    return [...new Set([...Object.keys(at), ...Object.keys(got)])].filter((k) => got[k] !== at[k as RequiredSectionKind]).map((k) => `${name}: ${k} ${got[k] ?? 'postoji'}`);
  });
}
