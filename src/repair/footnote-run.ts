/**
 * Citanje runova fusnota za izravni upis u odlomke stranog stila (`patchForeignStyledFootnotes`).
 * Zasebno, jer obje odluke imaju vlastiti gard i mutaciju
 * (tests/helpers/footnote-foreign-style.ts, tests/gate-mutations-repair-fusnote.test.ts).
 */
import { readRunProperty } from './run-level.ts';

/**
 * Par `<w:r ...>...</w:r>`. Samozatvoreni `<w:r .../>` NIJE pocetak runa: inace bi regex progutao
 * i sljedeci run, a novi `w:rPr` bi zavrsio izravno pod `w:p` (neispravan OOXML) dok tekstni run
 * ostaje nepopravljen (Codex, PR #405).
 */
export function footnoteRunPattern(): RegExp {
  return /<w:r(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:r>/g;
}

/**
 * Latinicni font koji Word STVARNO prikazuje iz `w:rFonts` u `xml` (run, `w:rPr` stila ili
 * `docDefaults`). `w:asciiTheme` po shemi ima prednost pred doslovnim `w:ascii` na istom elementu,
 * pa se tada vraca `theme:<ime>` (nepoznata vrijednost), ne doslovno ime koje Word ne koristi.
 */
export function displayedLatinFont(xml: string): string | null {
  const rFonts = /<w:rFonts\b[^>]*>/.exec(xml)?.[0];
  const theme = rFonts ? /\sw:asciiTheme="([^"]*)"/.exec(rFonts)?.[1] : undefined;
  return theme ? `theme:${theme}` : readRunProperty(xml, 'font');
}
