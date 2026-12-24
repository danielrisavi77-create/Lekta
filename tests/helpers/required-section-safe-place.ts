/**
 * Scenariji za sigurno mjesto obveznog dijela: bez dokaza se ne nudi nista (odluka 2026-12-24).
 *
 * Helper vraca popis problema; prazan popis znaci cisto. Svi su tekstovi izmisljeni.
 */
import type { analyzeRequiredSectionsStructure } from '../../src/analysis/required-sections-structure';

type Analyze = typeof analyzeRequiredSectionsStructure;
type Row = [text: string, style?: string];

const TIJELO = 'Tijelo rada dovoljne duljine da nije naslov, sa zavrsnom tockom.';
const LITERATURA: Row[] = [['Literatura', 'Heading1'], ['Anic, A. (2020). Uvod u izmisljenu politologiju. Zagreb.'], ['Babic, B. (2021). Izmisljena knjiga. Zagreb.']];
const SADRZAJ: Row[] = [['Sadržaj'], ['1. Uvod u problematiku\t2'], ['2. Metode\t4']];
export const NEMA_UVODA = 'u radu nije prepoznat naslov „Uvod” ni susjedni obvezni dio, pa mjesto umetanja nije sigurno; dodaj ovaj dio ručno';
export const VISE_UVODA = 'u radu je više naslova „Uvod”, pa mjesto umetanja nije sigurno; dodaj ovaj dio ručno';

/** `expect`: sidro "indeks polozaj" ili razlog koji korisnik vidi umjesto ponude. */
export const SIGURNO_MJESTO: Array<{ name: string; rows: Row[]; kind?: 'abstract' | 'appendices'; expect: string }> = [
  { name: 'rad bez uvoda, uvod samo u zapisu literature', rows: [['Naslovnica'], ['Rasprava', 'Heading1'], [TIJELO], ...LITERATURA], expect: NEMA_UVODA },
  { name: 'recenica s rijeci uvod nije uvod', rows: [['Uvod donosi pregled rasprave koja slijedi u radu.'], ['Rasprava', 'Heading1'], [TIJELO]], expect: NEMA_UVODA },
  { name: 'naslov rada "Uvod u ..." i pravi uvod', rows: [['Uvod u izmisljenu politologiju'], ['Diplomski rad'], ['Zagreb, 2026.'], ['Uvod', 'Heading1'], [TIJELO]], expect: '4 before' },
  { name: 'naslov rada "Uvod u ..." bez uvoda', rows: [['Uvod u izmisljenu politologiju', 'Heading1'], ['Diplomski rad'], ['Rasprava', 'Heading1'], [TIJELO]], expect: NEMA_UVODA },
  { name: 'prvo poglavlje "Uvod u ..." iza sadrzaja', rows: [['Izmisljeni rad'], ...SADRZAJ, ['1. Uvod u problematiku', 'Heading1'], [TIJELO], ['2. Metode', 'Heading1']], expect: '5 before' },
  { name: 'isti tekst na naslovnici i iza sadrzaja je dvojba', rows: [['Uvod u problematiku'], ['Sadržaj'], ['Uvod u problematiku', 'Heading1'], [TIJELO]], expect: NEMA_UVODA },
  { name: '"Uvod u ..." iza sadrzaja bez stila naslova', rows: [['Sadržaj'], ['Uvod u problematiku'], [TIJELO]], expect: NEMA_UVODA },
  { name: '"Uvod u ..." iza sadrzaja kao podnaslov', rows: [['Sadržaj'], ['Uvod u problematiku', 'Heading2'], [TIJELO]], expect: NEMA_UVODA },
  { name: '"Uvod u ..." iza drugog poglavlja nije pocetak', rows: [['Sadržaj'], ['Metode', 'Heading1'], [TIJELO], ['Uvod u raspravu', 'Heading1'], [TIJELO]], expect: NEMA_UVODA },
  ...['1. Uvod', 'I. UVOD', '1.Uvod', 'Uvod.', 'Introduction', 'Poglavlje 1. Uvod'].map((naslov) => ({ name: `oblik ${naslov}`, rows: [['Izmisljeni rad'], [naslov, 'Heading1'], [TIJELO]] as Row[], expect: '2 before' })),
  { name: 'uvod bez stila naslova', rows: [['Izmisljeni rad'], ['Uvod'], [TIJELO]], expect: '2 before' },
  { name: 'potpoglavlje 2.1. Uvod nije uvod rada', rows: [['Metode', 'Heading1'], ['2.1. Uvod', 'Heading2'], [TIJELO]], expect: NEMA_UVODA },
  { name: 'uvod prve razine ispred uvoda u potpoglavlju', rows: [['Uvod', 'Heading1'], [TIJELO], ['Metode', 'Heading1'], ['Uvod', 'Heading2'], [TIJELO]], expect: '1 before' },
  { name: 'dva ravnopravna uvoda', rows: [['Uvod', 'Heading1'], [TIJELO], ['Uvod', 'Heading1'], [TIJELO]], expect: VISE_UVODA },
  { name: 'prilozi bez uvoda idu na kraj rada', kind: 'appendices', rows: [['Rasprava', 'Heading1'], [TIJELO], ...LITERATURA], expect: '5 after' },
];

export function safePlaceProblems(analyze: Analyze): string[] {
  const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return SIGURNO_MJESTO.flatMap(({ name, rows, kind = 'abstract', expect }) => {
    const body = rows.map(([text, style]) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${text.split('\t').map((part) => `<w:r><w:t xml:space="preserve">${esc(part)}</w:t></w:r>`).join('<w:r><w:tab/></w:r>')}</w:p>`).join('');
    const candidate = analyze({
      documentXml: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`,
      paragraphs: rows.map(([text, style], i) => ({ index: i + 1, text, headingLevel: style ? Number(style.slice(-1)) : null })),
      profileRequiredSections: [{ key: kind, label: kind === 'abstract' ? 'Abstract' : 'Prilozi' }],
    }).candidates[0];
    const a = candidate?.insertionAnchor;
    const got = a ? `${a.paragraphIndex} ${a.position}` : `${candidate?.confidence === 'low' ? '' : 'nije low: '}${candidate?.warnings.join('; ')}`;
    return got === expect ? [] : [`${name}: ${got}`];
  });
}
