/**
 * Popis formulaicnih akademskih fraza (hrvatski) koje same po sebi ne smiju stvoriti preklapanje
 * rada s izvorom. Fraze su normalizirane kao izlaz `wordsOf` (mala slova, bez interpunkcije,
 * hrvatska dijakritika ocuvana). Podatak, ne logika: dopuna popisa ne mijenja algoritam.
 *
 * Fraze su namjerno DULJE od jedne uobicajene rijeci ("na temelju" samo bi maskiralo pola rada).
 */
export const STOP_PHRASES: readonly string[] = [
  'cilj ovog rada je',
  'cilj ovoga rada je',
  'cilj ovog istraživanja je',
  'svrha ovog rada je',
  'svrha ovog istraživanja je',
  'predmet istraživanja je',
  'predmet ovog rada je',
  'u ovom radu',
  'u ovome radu',
  'u okviru ovog rada',
  'u ovom poglavlju',
  'u ovom istraživanju',
  'u nastavku rada',
  'u nastavku se',
  'u uvodnom dijelu rada',
  'u prvom dijelu rada',
  'u drugom dijelu rada',
  'u zaključnom dijelu rada',
  'na temelju provedenog istraživanja može se zaključiti',
  'na temelju provedenog istraživanja',
  'na temelju navedenog može se zaključiti',
  'može se zaključiti da',
  'može se reći da',
  'rezultati istraživanja pokazuju da',
  'rezultati istraživanja su pokazali da',
  'rezultati ovog istraživanja pokazuju da',
  'istraživanje je provedeno',
  'u skladu s navedenim',
  's obzirom na navedeno',
  's obzirom na to da',
  'kao što je već spomenuto',
  'kao što je navedeno',
  'treba napomenuti da',
  'važno je istaknuti da',
  'potrebno je naglasiti da',
];
