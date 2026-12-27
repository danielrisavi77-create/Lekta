/**
 * Broj ključnih riječi prema profilu. Granica koju izvor ne propisuje ne ograničava: profil smije
 * imati samo najmanji ili samo najveći broj. Bez uvoza (Deno Edge).
 */
type Bound = number | null | undefined;

/** `null` znači da redak s ključnim riječima nije prepoznat. */
export const withinKeywordBounds = (count: number | null | undefined, min: Bound, max: Bound): boolean =>
  count != null && (!min || count >= min) && (!max || count <= max);

/** Zapis za nalaz; poziva se samo kad je propisana barem jedna granica. */
export const keywordBoundsLabel = (min: Bound, max: Bound): string => {
  if (min && max) return min === max ? `${min}` : `${min} do ${max}`;
  return min ? `najmanje ${min}` : `do ${max}`;
};

/**
 * Jezik ključnih riječi koji izvor traži: `hr+en` obje inačice, `hr` samo hrvatska, `work` samo jezik
 * na kojem je rad napisan, `hr+foreign` hrvatska i jedan strani jezik. Bez podatka vrijedi `hr+en`,
 * kao i prije uvođenja podatka.
 */
export type KeywordLanguages = 'hr+en' | 'hr' | 'work' | 'hr+foreign';
type Line = { count: number; index: number } | null;
type Rules = { keywordMin?: Bound; keywordMax?: Bound; keywordLanguages?: KeywordLanguages };

const TERMS = {
  HR: ['ključne riječi'],
  EN: ['keywords', 'key words'],
  'drugi jezik': ['Schlüsselwörter', 'Schlagwörter', 'Schlagworte', 'parole chiave', 'mots-clés', 'palabras clave'],
};
type Label = keyof typeof TERMS;

/** Skupine oznaka; svaka skupina traži barem jedan redak s propisanim brojem riječi. */
function requiredGroups(languages: KeywordLanguages | undefined, workLanguage: unknown): Label[][] {
  if (languages === 'hr') return [['HR']];
  if (languages === 'hr+foreign') return [['HR'], ['EN', 'drugi jezik']];
  if (languages === 'work') return [workLanguage === 'en' ? ['EN'] : workLanguage === 'other' ? ['HR', 'EN', 'drugi jezik'] : ['HR']];
  return [['HR'], ['EN']];
}

/** `find` vraća broj riječi i odlomak za prvu oznaku; `workLanguage` je odabrani jezik rada (hr, en, other). */
export function evaluateKeywordLines(find: (terms: string[]) => Line, rules: Rules, workLanguage: unknown): { ok: boolean; detail: string; wrong: number[] } {
  const { keywordMin: min, keywordMax: max, keywordLanguages } = rules;
  const groups = requiredGroups(keywordLanguages, workLanguage), asked = groups.flat();
  const labels = (Object.keys(TERMS) as Label[]).filter((label) => label !== 'drugi jezik' || asked.includes(label));
  const lines = new Map(labels.map((label) => [label, find(TERMS[label])] as const));
  const failed = groups.filter((group) => !group.some((label) => withinKeywordBounds(lines.get(label)?.count, min, max)));
  const shown = labels.map((label) => `${label}: ${lines.get(label)?.count ?? 'nije prepoznato'}${asked.includes(label) ? '' : ' (profil ih ne traži)'}`);
  return {
    ok: !failed.length,
    detail: [...shown, `očekivano ${keywordBoundsLabel(min, max)}`].join(' · '),
    wrong: failed.flat().flatMap((label) => lines.get(label)?.index ?? []),
  };
}

/** Broji izraze, a ne pojedine riječi unutar višerječnog pojma. */
export function keywordLine(paragraphs: readonly {text:string;index:number}[], terms:string[]): Line {
  const pattern = new RegExp('^\\s*(?:\\d+(?:\\.\\d+)*\\.?\\s+)?(?:' +
    terms.map(term => term.replace(/ /g, '\\s+')).join('|') + ')(?:\\s*[:–—-]\\s*|\\s*$)', 'iu');
  let inBody = false, abstractAt = -Infinity;
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    if (/^\s*(?:[\d.]+\s+)?(?:uvod|introduction)\s*$/i.test(p.text)) inBody = true;
    if (/^\s*(?:[\d.]+\s+)?(?:sažetak|abstract|summary)\s*$/i.test(p.text)) abstractAt = i;
    if (inBody && i - abstractAt > 25) continue;
    const label = pattern.exec(p.text);
    if (!label) continue;
    let text = p.text.slice(label[0].length).trim(), index = p.index;
    const next = paragraphs.slice(i + 1, i + 4).find(row => row.text.trim());
    if (!text && next && !/^(?:abstract|summary|sažetak|uvod|introduction|sadržaj|key\s*words|ključne riječi)\b/i.test(next.text.trim())
        && /[,;•]/.test(next.text)) {
      text = next.text;
      index = next.index;
    }
    const count = text.split(/[,;•]/).filter(item => /\p{L}/u.test(item)).length;
    return count ? {count, index} : null;
  }
  return null;
}
