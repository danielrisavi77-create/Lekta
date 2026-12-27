import { normalizeForMatch } from '../src/corpus/detect-unit';

// Match a complete study label, never a keyword from the title or bibliography.
// A recognised programme may still have only a partial institutional profile.
const labels: Record<string, [string, RegExp][]> = {
  foi: [['Informacijski sustavi', /^studij: informacijski sustavi$/]],
  fer: [['Računarstvo', /^(?:studij: racunarstvo|studij: elektrotehnika i informacijska tehnologija i racunarstvo modul: racunarstvo)$/],
    ['Elektrotehnika i informacijska tehnologija', /^studij: elektrotehnika i informacijska tehnologija$/]],
  fesb: [['Računarstvo', /^(?:sveucilisni )?(?:prijediplomski |diplomski )?studij: racunarstvo$/]],
  oss: [['Informacijska tehnologija', /^(?:prijediplomski )?strucni studij informacijska tehnologija$/]],
  tvz: [['Informatika', /^strucni studij informatike$/]],
  ferit: [['Računarstvo', /^(?:sveucilisni )?(?:prijediplomski |diplomski )?studij racunarstv[ao]$/]],
  algebra: [['Primijenjeno računarstvo – programsko inženjerstvo', /^strucni prijediplomski studij primijenjenog racunarstva, smjer programsko inzenjerstvo$/]],
  fipu: [['Sveučilišni prijediplomski studij Informatika', /^studijski smjer: informatika$/]],
};
export function programSelection(unitId: string, lines: string[], programs: string[]) {
  const key = (s: string) => normalizeForMatch(s).replace(/\bpreddiplomski\b/g, 'prijediplomski')
    .replace(/^sveucilisni prijediplomski studij informatike$/, 'sveucilisni prijediplomski studij informatika');
  const cover = lines.map(key);
  const marker = cover.findIndex(s => /^(?:sadrzaj|sazetak|uvod)$/.test(s));
  if (marker >= 0) cover.splice(marker);
  const named = cover.map(s => key(s.replace(/^(?:studij|studijski smjer)\s*:\s*/, '')));
  const exact = [...new Set(programs.filter(name => named.includes(key(name))))];
  const known = (labels[unitId] ?? []).filter(([,re]) => cover.some(s => re.test(s))).map(([name]) => name);
  const choices = [...new Set([...exact, ...known.filter(name => !exact.some(p => key(p).endsWith(' ' + key(name))))])];
  return { program: choices.length === 1 ? choices[0] : undefined, ambiguous: choices.length > 1 };
}
