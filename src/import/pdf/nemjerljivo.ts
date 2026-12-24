/** Provjere koje iz PDF-a nemaju smisla. PDF cuva sliku stranice, ne nacin na koji je nastala. */
import type { Rad } from './raspored';
import type { CheckId } from './tipovi';

/** Vrijedi za svaki PDF. */
export const NEMJERLJIVO_UVIJEK: Readonly<Record<CheckId, string>> = {
  'structure.heading.word-styles': 'PDF ne nosi stilove; naslovi su prepoznati po izgledu pa bi provjera ocjenjivala prepoznavanje.',
  'structure.heading.uncertain': 'Nesigurnost dolazi iz prepoznavanja naslova u PDF-u, ne iz rada.',
  'element.empty-paragraphs': 'Prazan odlomak i razmak između odlomaka u PDF-u su ista bjelina.',
  'format.spacing.paragraph': 'Vidi se ukupna bjelina, ali ne i je li to razmak prije, poslije ili prazan redak.',
  'footnote.spacing': 'Isto kao razmak odlomka: bjelina nema zapisan uzrok.',
  'format.typography.consistency': 'Dvostruki i tvrdi razmaci te vrsta crtice na kraju retka ne postoje u PDF-u.',
  'toc.field': 'Ne vidi se je li sadržaj automatski ili utipkan.',
  'element.link-form': 'Duga poveznica prelomljena je u više redaka pa se razmak u njoj ne može pripisati autoru.',
  'legal.id-abbrev': 'Granica bilješke preko prijeloma stranice procijenjena je po izgledu.',
};

/** Vrijedi samo kad je okidac ispunjen. */
export function nemjerljivoZaRad(rad: Rad, prepoznatTekst: boolean): Record<CheckId, string> {
  const out: Record<CheckId, string> = { ...NEMJERLJIVO_UVIJEK };
  if (rad.fontNepoznat || prepoznatTekst) out['format.font.dominant'] = 'Ime fonta nije zapisano u PDF-u.';
  if (prepoznatTekst) {
    out['format.size.body'] = 'Tekst je prepoznat iz slike pa je veličina procjena.';
    out['format.spacing.body'] = 'Tekst je prepoznat iz slike pa je prored procjena.';
    out['format.justify.body'] = 'Tekst je prepoznat iz slike pa je poravnanje procjena.';
    out['structure.heading.format'] = 'Tekst je prepoznat iz slike pa nema podebljanja ni veličine naslova.';
    out['footnote.format'] = 'Tekst je prepoznat iz slike pa je oblik fusnota procjena.';
  }
  if (!rad.rubSiguran) out['page.margins'] = 'Premalo punih stranica teksta da bi se vidio rub ispisa.';
  return out;
}

/** Sto PDF uopce ne nosi, a nije zasebna provjera. */
export const IZVAN_DOSEGA = 'U PDF-u se ne vide komentari, praćene promjene, skriveni tekst ni svojstva dokumenta, pa ih provjeri u izvornoj datoteci.';
