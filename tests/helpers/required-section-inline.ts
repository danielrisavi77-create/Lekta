/**
 * Scenariji za obvezni dio napisan kao oznaka u istom retku ("Ključne riječi: more, otok").
 *
 * `uz` je drugi obvezni dio istog profila (susjed uz koji se dio umece). Svaki redak daje presudu ponude umetanja (`required-sections-structure`) i presudu bodovane provjere
 * (`scored-sections`) nad istim odlomcima. Helper vraca popis problema; prazan znaci cisto. Tekstovi su izmisljeni.
 */
import type { analyzeRequiredSectionsStructure } from '../../src/analysis/required-sections-structure';
import type { detectScoredSections } from '../../src/analysis/scored-sections';

type Row = [text: string, style?: string];
interface Scenario { name: string; rows: Row[]; key: string; label: string; terms: string[]; uz?: { key: string; label: string; terms: string[] }; offer: string; scored: boolean }

const TIJELO = 'Tijelo rada dovoljne duljine da nije naslov, sa zavrsnom tockom.';
const DUGO = 'izmisljeni otok, izmisljena luka, izmisljeni svjetionik, izmisljena jedrilica, izmisljeni ribari, izmisljena mreza';
const HR = { key: 'kljucne-rijeci', label: 'Ključne riječi', terms: ['ključne riječi'] };
const EN = { key: 'keywords-en', label: 'Keywords', terms: ['keywords', 'key words'] };
const OBA = { key: 'keywords', label: 'ključne riječi / keywords', terms: ['kljucne rijeci', 'keywords'] };
const SAZETAK = { key: 'sazetak', label: 'Sažetak', terms: ['sažetak'] };
const ABSTRACT = { key: 'abstract', label: 'Abstract', terms: ['abstract'] };
const IZJAVA = { key: 'izjava-o-izvornosti', label: 'Izjava o izvornosti', terms: ['izjava o izvornosti'] };
const PRILOZI = { key: 'prilozi', label: 'Prilozi', terms: ['prilozi'] };

/** Rad s uvodom kao trecim odlomkom: ponuda bez pronadjenog dijela sidri se na "3 before". */
const rad = (...rows: Row[]): Row[] => [['Izmisljeni rad'], ...rows, ['Uvod', 'Heading1'], [TIJELO]];

export const OZNAKA_U_RETKU: Scenario[] = [
  { name: 'duga oznaka s popisom', ...HR, rows: rad([`Ključne riječi: ${DUGO}`]), offer: 'postoji', scored: true },
  { name: 'kratka oznaka sa zavrsnom tockom', ...HR, rows: rad(['Ključne riječi: more, otok, brod.']), offer: 'postoji', scored: true },
  { name: 'kratka oznaka bez tocke', ...HR, rows: rad(['Ključne riječi: more, otok, brod']), offer: 'postoji', scored: true },
  { name: 'razmak ispred dvotocke', ...HR, rows: rad([`KLJUČNE RIJEČI : ${DUGO}`]), offer: 'postoji', scored: true },
  { name: 'engleska oznaka s crticom', ...EN, rows: rad([`Key words - ${DUGO}`]), offer: 'postoji', scored: true },
  { name: 'dva jezika u istom zahtjevu, kratko', ...OBA, rows: rad(['Ključne riječi: more, otok'], ['Keywords: sea, island']), offer: 'postoji', scored: true },
  { name: 'dva jezika u istom zahtjevu, dugo', ...OBA, rows: rad([`Ključne riječi: ${DUGO}`], [`Keywords: ${DUGO}`]), offer: 'postoji', scored: true },
  { name: 'naslov i oznaka ispod njega', ...HR, rows: rad(['Ključne riječi', 'Heading1'], ['Ključne riječi: more, otok']), offer: 'postoji', scored: true },
  { name: 'sazetak u istom retku', ...SAZETAK, rows: rad([`Sažetak: ${TIJELO}`]), offer: 'postoji', scored: true },
  { name: 'abstract u istom retku', ...ABSTRACT, rows: rad([`Abstract: ${TIJELO}`]), offer: 'postoji', scored: true },
  { name: 'izjava u istom retku', ...IZJAVA, rows: rad([`Izjava o izvornosti: ${TIJELO}`]), offer: 'postoji', scored: true },
  { name: 'recenica izjave bez naslova', ...IZJAVA, rows: rad(['Izjavljujem da sam ovaj izmisljeni rad izradila samostalno i uz navedenu literaturu.']), offer: 'postoji', scored: true },
  { name: 'oznaka je susjed dijelu koji nedostaje', ...SAZETAK, uz: HR, rows: rad([TIJELO], [`Ključne riječi: ${DUGO}`]), offer: '3 before', scored: false },
  // Susjedni oblici koji i dalje znace da dijela nema.
  { name: 'rad bez kljucnih rijeci', ...HR, rows: rad([TIJELO]), offer: '3 before', scored: false },
  { name: 'recenica koja pocinje oznakom', ...HR, rows: rad(['Ključne riječi ovog rada opisuju izmisljeni otok i njegove stanovnike.']), offer: '3 before', scored: false },
  { name: 'oznaka usred recenice', ...HR, rows: rad([`U radu se rabe ključne riječi: ${DUGO}`]), offer: '3 before', scored: false },
  { name: 'oznaka kao dio dulje rijeci', ...EN, rows: rad([`Keywordsi: ${DUGO}.`]), offer: '3 before', scored: false },
  { name: 'stavka rucnog sadrzaja', ...HR, rows: rad(['Ključne riječi: popis\t3']), offer: '3 before', scored: false },
  { name: 'jedan privitak nije dio Prilozi', ...PRILOZI, rows: rad([`Prilog: ${TIJELO}`]), offer: '4 after', scored: false },
  { name: 'dva naslova ostaju dvojba', ...HR, rows: rad(['Ključne riječi', 'Heading1'], ['Ključne riječi rada', 'Heading1']), offer: 'dvojba', scored: true },
];

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const parts = (rows: Row[]) => ({
  documentXml: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${rows.map(([text, style]) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${text.split('\t').map((part) => `<w:r><w:t xml:space="preserve">${esc(part)}</w:t></w:r>`).join('<w:r><w:tab/></w:r>')}</w:p>`).join('')}<w:sectPr/></w:body></w:document>`,
  paragraphs: rows.map(([text, style], i) => ({ index: i + 1, text, headingLevel: style ? Number(style.slice(-1)) : null })),
});

export function inlineLabelProblems(analyze: typeof analyzeRequiredSectionsStructure): string[] {
  return OZNAKA_U_RETKU.flatMap(({ name, rows, key, label, terms, uz, offer }) => {
    const candidate = analyze({ ...parts(rows), profileRequiredSections: [{ key, label, terms }, ...(uz ? [uz] : [])] }).candidates[0];
    const a = candidate?.insertionAnchor;
    const got = candidate?.present ? 'postoji' : a ? `${a.paragraphIndex} ${a.position}` : candidate?.warnings.includes('više mogućih sidara') ? 'dvojba' : 'bez mjesta';
    return got === offer ? [] : [`${name}: ${got}`];
  });
}

export function inlineScoredProblems(detect: typeof detectScoredSections): string[] {
  return OZNAKA_U_RETKU.flatMap(({ name, rows, label, terms, scored }) => {
    const found = detect(parts(rows).paragraphs, 'hr', [{ label, terms }]).required[0]?.found;
    return found === scored ? [] : [`${name}: ${found}`];
  });
}
