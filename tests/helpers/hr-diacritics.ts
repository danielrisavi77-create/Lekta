/**
 * Prepoznaje hrvatske rijeci napisane bez dijakritike ("zavrsni", "racunarstvo", "Djakovo").
 *
 * Izvor je `dictionary-hr` (isti rjecnik koji nosi pravopisna provjera), prosiren vlastitim
 * afiksima. Rijec se prijavljuje SAMO kad je dijakriticki oblik poznat, a ASCII oblik nije: tako
 * strani i kratki nazivi ("Management", "Vukovar") ne dizu uzbunu, a nema ni rucnog popisa rijeci
 * koji bi trebalo dopunjavati za svaki novi studij.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const HR = /[čćžšđ]/i;

/** Oblik bez dijakritike; "đ" i zamjenski "dj" zavrse na istom "d". */
export function foldHr(word: string): string {
  return word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/dj/g, 'd');
}

interface Affix { strip: string; add: string; cond: RegExp }

/** Sufiksi po dvoslovnoj oznaci (`FLAG long`) i popis skracenica `AF`, na koje upucuje `rijec/360`. */
function readRules(aff: string): { rules: Map<string, Affix[]>; aliases: string[] } {
  const rules = new Map<string, Affix[]>();
  const aliases: string[] = [];
  for (const line of aff.split(/\r?\n/)) {
    const [kind, flag, strip, add, cond] = line.trim().split(/\s+/);
    if (kind === 'AF' && !/^\d+$/.test(flag)) aliases.push(flag);
    if (kind !== 'SFX' || add === undefined || cond === undefined) continue; // zaglavlje grupe nema uvjet
    const list = rules.get(flag) ?? [];
    list.push({ strip: strip === '0' ? '' : strip, add: add === '0' ? '' : add.split('/')[0], cond: new RegExp(`${cond}$`) });
    rules.set(flag, list);
  }
  return { rules, aliases };
}

/** Rijeci iz `tokens` koje su ocito izgubile dijakritiku, uz ispravan oblik iz rjecnika. */
export function missingDiacritics(tokens: Iterable<string>): Map<string, string> {
  const wanted = new Map<string, Set<string>>();
  for (const t of tokens) {
    if (t.length < 4 || HR.test(t) || !/^[a-z]+$/i.test(t)) continue;
    const key = foldHr(t);
    (wanted.get(key) ?? wanted.set(key, new Set()).get(key)!).add(t.toLowerCase());
  }
  const dir = path.dirname(createRequire(import.meta.url).resolve('dictionary-hr'));
  const { rules, aliases } = readRules(readFileSync(path.join(dir, 'index.aff'), 'utf8'));
  const plain = new Set<string>();
  const accented = new Map<string, string>();
  const see = (form: string) => {
    const lower = form.toLowerCase();
    if (!HR.test(lower)) plain.add(lower);
    else if (wanted.has(foldHr(lower)) && !accented.has(foldHr(lower))) accented.set(foldHr(lower), lower);
  };
  for (const line of readFileSync(path.join(dir, 'index.dic'), 'utf8').split(/\r?\n/).slice(1)) {
    const [stem, alias = ''] = line.trim().split('/');
    if (!stem) continue;
    see(stem);
    for (const flag of aliases[Number(alias) - 1]?.match(/../g) ?? []) for (const r of rules.get(flag) ?? []) {
      if (r.cond.test(stem) && stem.endsWith(r.strip)) see(stem.slice(0, stem.length - r.strip.length) + r.add);
    }
  }
  const out = new Map<string, string>();
  for (const [key, words] of wanted) {
    const good = accented.get(key);
    if (good) for (const w of words) if (!plain.has(w)) out.set(w, good);
  }
  return out;
}

/** Rijeci niza, spremne za `missingDiacritics`. */
export function wordsOf(texts: Iterable<string>): string[] {
  return [...texts].flatMap((t) => t.match(/\p{L}+/gu) ?? []);
}
