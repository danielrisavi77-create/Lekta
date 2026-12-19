// L1 (DAN-1629): tekstna pravila koja dijele jezgra i Lektini analizatori. Ovo je JEDINI izvor:
// src/analysis/heading-structure.ts i src/analysis/required-sections-structure.ts uvoze odavde, pa se jezgra i
// .docx analiza ne mogu razici (test: tests/l1-core-identitet.test.ts).

/** Broj kojim naslov pocinje ("2.", "2.1", "IV."), ili null. */
export function headingNumberPrefix(text: string): string | null {
  return text.match(/^\s*((?:(?:\d+\.){1,8}\d*|[IVXLCDM]+)(?:[.)])?)\s+/i)?.[1] ?? null;
}

/** Usporedivi oblik oznake: velika slova, dijakritici, crtice i interpunkcija se zanemaruju. */
export function normalize(value: string): string {
  return value.toLocaleLowerCase('hr-HR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2013\u2014]/g, '-').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

/** Oznaka bez vodeceg broja ili rijeci "Poglavlje". Skida se sa sirovog teksta, prije nego `normalize` ukloni interpunkciju. */
export function normalizedWithoutLeadingNumber(raw: string): string {
  return normalize(raw.replace(/^(?:(?:Poglavlje|POGLAVLJE|Chapter|CHAPTER|Dio|DIO|Part|PART)\s+)?(?:[0-9]+(?:[.][0-9]+)*[.)]?|[IVXLCDM]+[.)]?|[A-ZČĆŽŠĐ][.)])\s+/, ''));
}

/** Naslov odgovara aliasu kad je alias ili njime pocinje, s brojem ili bez. */
export function matchesAlias(rawText: string, normalizedAliases: readonly string[]): boolean {
  const text = normalize(rawText);
  const bare = normalizedWithoutLeadingNumber(rawText);
  return normalizedAliases.some((alias) => text === alias || text.startsWith(`${alias} `) || bare === alias || bare.startsWith(`${alias} `));
}

/** Rijec je niz znakova bez razmaka koji sadrzi slovo ili znamenku. */
export const countWords = (text: string): number => text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** Naslov koji otvara popis literature; opseg i provjere tijela izostavljaju ono sto slijedi. */
export const LITERATURE = /^(?:\d+(?:\.\d+)*\.?\s*)?(?:literatura|popis literature|bibliografija|izvori|popis izvora|reference)\s*$/iu;

export type LevelWarning = { readonly kind: 'skipped-level' | 'orphan-level'; readonly index: number };

/**
 * Upozorenja razina, isto pravilo kao Lektin `warningsFor` (src/analysis/heading-structure.ts): naslov koji
 * preskace razinu, i podnaslov bez naslova iznad sebe kojem bi pripadao.
 */
export function levelWarnings(levels: readonly { readonly index: number; readonly level: number }[]): LevelWarning[] {
  const out: LevelWarning[] = [];
  let previous: { index: number; level: number } | null = null;
  for (const current of levels) {
    if (previous && current.level > previous.level + 1) out.push({ kind: 'skipped-level', index: current.index });
    if (current.level > 1 && (!previous || previous.level < current.level - 1)) out.push({ kind: 'orphan-level', index: current.index });
    previous = current;
  }
  return out;
}
