import { classifyLegalBibliographyEntry, legalYears } from '../citations/legal-citation.ts';
import { unmeasurableCheck, type Check } from '../scoring/checks.ts';

interface Entry {
  text: string;
  p: number;
}

/**
 * Oslanjamo se na isti klasifikator kao kod povezivanja fusnota s literaturom.
 * Ovo su signali da je vrsta zapisa uopće prepoznatljiva, ne popis novih
 * obveznih polja. Na knjigu iz literature ne prenosimo broj stranice iz fusnote,
 * a na propise i sudske odluke ne prenosimo obrazac autor-godina.
 */
function identifiable(raw: string): boolean {
  // Redni broj stavke nije ni ime autora ni broj akta.
  const text = raw.replace(/^\s*(?:\d+[.)]|\[\d+\])\s+/u, '');
  switch (classifyLegalBibliographyEntry(text)) {
    case 'book':
    case 'article':
      return true; // Klasifikator već traži godinu uz autora ili časopis.
    case 'chapter':
    case 'commentary':
      return legalYears(text).length > 0;
    case 'domesticCase':
    case 'echrCase':
    case 'cjeuCase':
    case 'law':
    case 'euAct':
    case 'international':
      return /\d/.test(text); // Sam naziv suda ili propisa ne identificira zapis.
    case 'web':
      return /https?:\/\/\S|\bwww\.\S/i.test(text);
    default:
      return false; // Neznana vrsta ili uputnica poput Ibid. izvan fusnote.
  }
}

/** Samo kad nema već otkrivene manjkavosti. Ne skriva nepopunjena polja predloška. */
export function unmeasuredLegalBibliography(refs: readonly Entry[]): Check | null {
  const unknown = refs.find(ref => !identifiable(ref.text));
  if (!unknown) return null;
  return unmeasurableCheck('citations', 'Potpunost bibliografskih zapisa',
    `Barem jedan zapis nije dovoljno prepoznatljiv za provjeru potpunosti (odlomak ${unknown.p}). Ručno provjeri podatke prema vrsti izvora.`);
}
