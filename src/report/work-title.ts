/** Vrsta rada na naslovnici nije nužno razina studija. Dijele odabir i izvještaj. */
type TitleKind = 'doctoral' | 'specialist' | 'graduate' | 'final' | 'seminar';

// Zadržati granice riječi. "Diplomski" nije isto što i "poslijediplomski".
// Naslov može biti i u genitivu, npr. "izrada završnog rada".
const MARKERS: readonly [TitleKind, RegExp][] = [
  ['doctoral', /\b(?:disertacij[a-z]*|doktorsk[a-z]*\s*rad(?:a|u|om|ovi|ova)?)\b/],
  ['specialist', /\b(?:specijalistick[a-z]*\s*(?:zavrsn[a-z]*\s*)?|zavrsn[a-z]*\s*specijalistick[a-z]*\s*)rad(?:a|u|om|ovi|ova)?\b/],
  ['graduate', /\bdiplomsk[a-z]*\s*rad(?:a|u|om|ovi|ova)?\b/],
  ['final', /\bzavrsn[a-z]*\s*rad(?:a|u|om|ovi|ova)?\b/],
  ['seminar', /\bseminarsk[a-z]*\s*rad(?:a|u|om|ovi|ova)?\b/],
];

export function detectTitleWorkTypeMarker(text: string): TitleKind | null {
  const clean = (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  // U nazivu programa katkad je vrsta u zagradi, npr. "Poslovni odjel
  // (diplomski rad, Karlovac)". Zaseban naslov ima prednost. Kad je jedina
  // oznaka u zagradi, i dalje je koristimo.
  const outside = clean.replace(/\([^()\n]{1,140}\)/g, ' ');
  if (outside !== clean) {
    for (const [kind, pattern] of MARKERS) if (pattern.test(outside)) return kind;
  }
  for (const [kind, pattern] of MARKERS) if (pattern.test(clean)) return kind;
  return null;
}
