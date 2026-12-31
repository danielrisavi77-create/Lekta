/**
 * Rucni prijelom stranice napravljen praznim odlomcima (2026-12-31). Popis problema nad tablicom
 * scenarija: prazan popis znaci da `stripOrphanedEmptyParagraphs` cuva nizove koji guraju dio na novu
 * stranicu, a visak medju obicnim odlomcima i dalje sazima. Svi tekstovi su izmisljeni.
 */
import type { ParagraphCleanupResult } from '../../src/repair/paragraph-cleanup';

type Cleanup = (documentXml: string, stylesXml?: string) => ParagraphCleanupResult;

export const text = (t: string, pPr = '', rPr = '') =>
  `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t>${t}</w:t></w:r></w:p>`;
export const empty = (n: number) => '<w:p/>'.repeat(n);
const PROSE = text('Obična rečenica izmišljenog odlomka koja ne počinje nijedan dio rada.');
const STYLED = '<w:pStyle w:val="Heading1"/>';
const BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
const WORD_BREAK = '<w:p><w:r><w:lastRenderedPageBreak/><w:t>Odlomak koji je Word zatekao na vrhu stranice.</w:t></w:r></w:p>';
/** Naslov iza kojeg vise nema zastite naslovnice (`frontMatterRange`), pa scenarij mjeri samo novi gard. */
const START = text('Prvo poglavlje', STYLED) + PROSE;
/** Kraj odjeljka u odlomku; tip prijelaza nosi tek SLJEDECI `w:sectPr`, ovdje zavrsni. */
const SECTION_END = '<w:p><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr></w:p>';
const CONTINUOUS = '<w:sectPr><w:type w:val="continuous"/></w:sectPr>';

export const COVER_WITHOUT_HEADINGS =
  text('Izmišljeno sveučilište', '<w:jc w:val="center"/>') + empty(3) + text('Izmišljeni naslov', '<w:jc w:val="center"/>')
  + empty(3) + text('Mentor: Izmišljena osoba') + empty(2) + text('Uvod') + PROSE + empty(9) + text('LITERATURA') + PROSE;

/** [ime, tijelo, koliko se praznih odlomaka smije obrisati] */
export const SCENARIOS: ReadonlyArray<readonly [string, string, number]> = [
  // Cuva se: niz je rucni prijelom.
  ['naslov dijela sa stilom', START + empty(4) + text('Drugo poglavlje', STYLED), 0],
  ['naslov dijela bez stila', START + empty(4) + text('Literatura'), 0],
  ['numerirani naslov bez stila', START + empty(4) + text('2. Razrada'), 0],
  ['natpis tablice', START + empty(4) + text('Tablica 3. Izmišljeni podaci'), 0],
  ['podebljan redak', START + empty(4) + text('Izmišljeni podnaslov', '', '<w:b/>'), 0],
  ['sredisnje poravnat redak', START + empty(4) + text('Izmišljeni podnaslov', '<w:jc w:val="center"/>'), 0],
  ['Word je zabiljezio novu stranicu', START + empty(4) + WORD_BREAK, 0],
  ['dug niz pred obicnim odlomkom', START + empty(8) + PROSE, 0],
  ['raniji niz na istoj stranici', START + empty(3) + PROSE + empty(9) + text('Literatura'), 0],
  ['neprekinuti odjeljak nije prijelom', START + empty(3) + SECTION_END + PROSE + empty(4) + text('Literatura') + CONTINUOUS, 0],
  ['naslovnica bez stila naslova i bez prijeloma', COVER_WITHOUT_HEADINGS, 0],
  // Sazima se: visak ne gura nista (negativna kontrola).
  ['niz medju obicnim odlomcima', START + empty(4) + PROSE, 3],
  ['recenica koja pocinje rijecju literatura', START + empty(4) + text(`Literatura o temi ${'je izmišljena i '.repeat(10)}duga.`), 3],
  ['ugasena podebljanost', START + empty(4) + text('Obična rečenica bez masnih slova.', '', '<w:b w:val="0"/>'), 3],
  ['niz ispred tvrdog prijeloma', START + empty(9) + BREAK + text('Literatura'), 8],
  ['niz prije tvrdog prijeloma, guranje iza njega', START + empty(3) + PROSE + BREAK + PROSE + empty(9) + text('Literatura'), 2],
  ['niz prije odjeljka na novoj stranici', START + empty(3) + SECTION_END + PROSE + empty(4) + text('Literatura'), 2],
  ['niz iza zadnjeg guranja', START + empty(9) + text('Literatura') + PROSE + empty(3) + PROSE, 2],
];

export function manualPageBreakProblems(cleanup: Cleanup): string[] {
  const problems: string[] = [];
  for (const [name, body, removable] of SCENARIOS) {
    const xml = `<w:body>${body}</w:body>`;
    const first = cleanup(xml);
    if (first.paragraphsRemoved !== removable) problems.push(`${name}: obrisano ${first.paragraphsRemoved}, ocekivano ${removable}`);
    if (cleanup(first.xml).xml !== first.xml) problems.push(`${name}: drugi prolaz nije no-op`);
  }
  return problems;
}
