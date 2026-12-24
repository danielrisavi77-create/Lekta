// Slike i tablice. Isto prepoznavanje kao Lektin analyzeElementStructure (src/analysis/element-structure.ts):
// naslov "Tablica 2." ili "Slika 3:" prepoznaje se po oznaci, a poziv je oznaka s brojem u bilo kojem padezu
// ("u Tablici 1"). Provjerava se: brojevi idu 1, 2, 3; broj upotrijebljen dvaput; element na koji tekst ne upucuje.
// Spomen (L10, provjera B) cita i kratice ("tabl. 2", "sl. 3"), raspone i nabrajanja ("tablicama 1-4", "slike 2 i 3"),
// broj ispred ("u 2. tablici") te spomen bez broja u odlomcima uz element ("u sljedecoj tablici", "u nastavku").
import type { CoreBlock, CoreDoc, CoreFinding } from './types.ts';
import { normalize, normalizedWithoutLeadingNumber } from './text.ts';

type Kind = 'table' | 'figure' | 'chart';
const LABELS: Record<Kind, string[]> = { table: ['tablica', 'tabela', 'table'], figure: ['slika', 'figure'], chart: ['grafikon', 'chart'] };
const CAPTION = /^\s*(Tablica|Tabela|Table|Slika|Figure|Grafikon|Chart)\s*(?:broj\s*)?(\d+(?:\.\d+)*)(?!\p{N})\s*([.:)\-\u2013]?)/iu;
const KINDS = Object.keys(LABELS) as Kind[];
const kindOf = (label: string): Kind | null => KINDS.find((k) => LABELS[k].includes(label.toLocaleLowerCase('hr'))) ?? null;

/** Rijec koja imenuje element. `any` su opci nazivi ("dijagram 3", "prikaz 1") koji mogu znaciti bilo koju vrstu. */
const WORDS: readonly (readonly [Kind | 'any', RegExp])[] = [
  ['table', /^(?:tabli[cč]\p{L}{0,3}|tabel\p{L}{0,3}|tabl?|tables?)$/u],
  ['figure', /^(?:slik\p{L}{1,3}|slici|sl|figures?|figs?)$/u],
  ['chart', /^(?:grafikon\p{L}{0,3}|charts?)$/u],
  ['any', /^(?:graf(?:u|a|om|ovi|ova|ovima)?|dijagram\p{L}{0,3}|shem\p{L}{1,3}|prikaz(?:u|a|om|i|ima)?|crte[zž]\p{L}{0,3}|fotografij\p{L}{1,3}|ilustracij\p{L}{1,3}|kart\p{L}{1,3})$/u],
];
const wordKind = (word: string): Kind | 'any' | null => WORDS.find(([, re]) => re.test(word))?.[0] ?? null;
const ORDINALS = ['prv', 'drug', 'trec', 'cetvrt', 'pet', 'sest', 'sedm', 'osm', 'devet', 'deset'];
const ORDINAL = new RegExp(`^(${ORDINALS.join('|')})(?:i|a|e|u|o|om|oj|im|ima|ih|og)$`);
const MAX_RANGE = 200;

/** Natpisi nakon ovih naslova su prilozi: na njih se upucuje brojem priloga, ne brojem tablice. */
const APPENDIX = /^(?:prilo[gz]|dodat|dodac|privit|appendi)/;
const LIST_TITLE = /^(?:popis|kazalo|list of) (?:\p{L}+ (?:i )?){0,3}(?:tablic|tabel|slik|grafikon|ilustracij|figures|tables|charts)/u;
/** Redak popisa tablica ili slika koji zavrsava brojem stranice. */
const endsWithPage = (text: string): boolean => /(?:\t|\.{2}|\u2026)\s*\d{1,4}$/.test(text.trimEnd().slice(-12));

export type Caption = { readonly kind: Kind; readonly number: string; readonly block: number; readonly description: string };

/** Naslovi elemenata: blok koji pocinje oznakom i brojem. Redak popisa tablica i recenica "Tablica 1 prikazuje ..." nisu naslov. */
export function captionsOf(doc: CoreDoc): Caption[] {
  const out: Caption[] = [];
  let list = false;
  for (const b of doc.blocks) {
    if (!b.text.trim()) continue;
    const m = CAPTION.exec(b.text);
    if (b.kind === 'heading' || !m) {
      list = LIST_TITLE.test(normalizedWithoutLeadingNumber(b.text)) && b.text.length < 80;
      continue;
    }
    const kind = kindOf(m[1] as string);
    const description = b.text.slice(m[0].length).trim();
    // "Tablica 1 prikazuje dob ispitanika." je recenica: malo slovo odmah iza broja i tocka na kraju.
    const sentence = /^\p{Ll}/u.test(description) && !/[:)\-\u2013]/.test(m[3] as string) && (/[.!?]$/.test(description) || description.length > 120);
    if (kind && !list && !sentence && !endsWithPage(b.text)) out.push({ kind, number: m[2] as string, block: b.index, description });
  }
  return out;
}

/** Brojevi od `from` do `to` po zadnjoj znamenci: "1" do "4", "2.1" do "2.3". */
function range(from: string, to: string): string[] {
  const a = from.split('.');
  const b = to.split('.');
  const start = Number(a.pop());
  const stop = Number(b.pop());
  if (a.join('.') !== b.join('.') || stop < start || stop - start > MAX_RANGE) return [to];
  return Array.from({ length: stop - start + 1 }, (_x, i) => [...a, start + i].join('.'));
}

type Word = { readonly text: string; readonly gap: string };
const wordsOf = (text: string): Word[] => {
  const found = [...text.matchAll(/\p{N}+(?:\.\p{N}+)*|\p{L}+/gu)];
  return found.map((m, i) => ({ text: m[0].toLocaleLowerCase('hr'), gap: text.slice((m.index ?? 0) + m[0].length, found[i + 1]?.index ?? text.length) }));
};
const isNumber = (w: Word | undefined): boolean => w !== undefined && /^\d/.test(w.text);

/** Spomeni u tekstu: `numbers` su kljucevi "vrsta broj", a `loose` vrste spomenute bez broja. */
function mentions(text: string, onNumber: (kind: Kind | 'any', n: string) => void, onLoose: (kind: Kind | 'any') => void): void {
  const words = wordsOf(text);
  for (let i = 0; i < words.length; i += 1) {
    const kind = wordKind((words[i] as Word).text);
    if (!kind) continue;
    let j = i + 1;
    while (j < words.length && /^(?:br|broj|brojem|brojevima|pod|od|rednim)$/.test((words[j] as Word).text)) j += 1;
    let last: string | null = null;
    while (isNumber(words[j])) {
      const n = (words[j] as Word).text;
      const between = j > i + 1 ? words[j - 1] as Word : null;
      const spans = last !== null && between !== null && (between.text === 'do' || (isNumber(between) && /^\.?\s*[-\u2010-\u2015]\s*$/.test(between.gap)));
      for (const k of spans ? range(last as string, n) : [n]) onNumber(kind, k);
      last = n;
      j += 1;
      // "slika 1a i 1b", "tablice br. 1 i br. 2": slovo uz broj i ponovljena kratica ne prekidaju nabrajanje.
      while (j < words.length && !isNumber(words[j]) && /^(?:[a-h]|i|te|ili|do|odnosno|and|br|broj)$/.test((words[j] as Word).text)) j += 1;
    }
    if (last !== null) continue;
    // Broj ispred: "u 2. tablici", "na prvoj slici", "u drugoj i prvoj tablici", "prve dvije tablice".
    let before = 0;
    for (let k = i - 1; k >= Math.max(0, i - 5); k -= 1) {
      const w = words[k] as Word;
      const ordinal = ORDINAL.exec(normalize(w.text));
      if (ordinal) for (let n = ORDINALS.indexOf(ordinal[1] as string) + 1, left = before > 0 && /^(?:dvije|dva)$/.test((words[k + 1] as Word).text) ? 2 : 1; left > 0; left -= 1, n += 1) onNumber(kind, String(n));
      else if (/^\d{1,3}$/.test(w.text) && /^\.\s/.test(w.gap)) onNumber(kind, w.text);
      else if (!/^(?:i|te|dvije|dva|tri)$/.test(w.text)) break;
      before += 1;
    }
    if (before === 0) onLoose(kind);
  }
}

const NEAR = /(?:^|[^\p{L}])(?:u nastavku|slijed\p{L}{1,4}|sljede[cć]\p{L}{1,4}|ispod|ni[zž]e|ovako)(?:$|[^\p{L}])/iu;
/** Koliko odlomaka ispred i iza natpisa jos vrijedi kao "uz element". */
const WINDOW = 3;

/** Naslovi elemenata na koje rad nigdje ne upucuje. `elsewhere` su tekstovi izvan blokova, npr. fusnote. */
function unreferencedCaptions(doc: CoreDoc, captions: readonly Caption[], elsewhere: readonly string[] = []): Caption[] {
  if (captions.length === 0) return [];
  const captionAt = new Map(captions.map((c) => [c.block, c]));
  const referred = new Set<string>();
  const loose = new Map<number, Set<Kind | 'any'>>();
  /** Razina naslova priloga; podnaslov unutar priloga i dalje je prilog. */
  let appendix: number | null = null;
  const inAppendix = new Set<number>();
  /** Odlomci teksta po redu, bez celija, naslova, natpisa i izvora; natpis pamti gdje medu njima stoji. */
  const prose: number[] = [];
  const place = new Map<number, number>();
  const read = (text: string, block: number | null) => mentions(text, (kind, n) => referred.add(`${kind} ${n}`), (kind) => {
    if (block !== null) loose.set(block, (loose.get(block) ?? new Set()).add(kind));
  });
  let list = false;
  for (const b of doc.blocks) {
    const text = b.text.trim();
    if (b.kind === 'heading') {
      const level = b.level ?? 1;
      if (APPENDIX.test(normalizedWithoutLeadingNumber(text))) appendix ??= level;
      else if (appendix !== null && level <= appendix) appendix = null;
      list = LIST_TITLE.test(normalizedWithoutLeadingNumber(text));
      continue;
    }
    if (captionAt.has(b.index)) {
      place.set(b.index, prose.length);
      if (appendix !== null) inAppendix.add(b.index);
      continue;
    }
    if (!text) continue;
    if (LIST_TITLE.test(normalize(text)) && text.length < 80) { list = true; continue; }
    if (endsWithPage(text) || (list && CAPTION.test(text))) continue;
    list = false;
    read(text, b.index);
    if (b.kind === 'table' || /^(?:izvor|source|napomena)\b/i.test(text)) continue;
    if (nearWords(b)) loose.set(b.index, (loose.get(b.index) ?? new Set()).add('any'));
    prose.push(b.index);
  }
  for (const text of elsewhere) read(text, null);
  const seen = new Set<string>();
  return captions.filter((c) => {
    const key = `${c.kind} ${c.number}`;
    if (seen.has(key) || inAppendix.has(c.block) || referred.has(key) || referred.has(`any ${c.number}`)) return false;
    seen.add(key);
    const at = place.get(c.block) ?? 0;
    return !prose.slice(Math.max(0, at - WINDOW), at + WINDOW).some((p) => loose.get(p)?.has(c.kind) || loose.get(p)?.has('any'));
  });
}

/** "Raspodjela je dana u nastavku": spomen bez oznake; dvotocka na kraju odlomka isto najavljuje ono sto slijedi. */
const nearWords = (b: CoreBlock): boolean => NEAR.test(b.text) || b.text.trim().endsWith(':');

export function checkElements(doc: CoreDoc, options: { readonly unreferenced?: boolean; readonly elsewhere?: readonly string[] } = {}): CoreFinding[] {
  const captions = captionsOf(doc);
  if (captions.length === 0) return [{ area: 'elements', id: 'elements-none', status: 'none', values: {} }];
  const out: CoreFinding[] = [];
  const silent = options.unreferenced === false ? [] : unreferencedCaptions(doc, captions, options.elsewhere);
  for (const kind of KINDS) {
    const own = captions.filter((c) => c.kind === kind);
    if (own.length === 0) continue;
    const seen = new Set<string>();
    own.forEach((c, i) => {
      const repeated = seen.has(c.number);
      seen.add(c.number);
      if (repeated) out.push({ area: 'elements', id: 'caption-duplicate', status: 'deviation', values: { kind, number: c.number }, block: c.block });
      else if (/^\d+$/.test(c.number) && c.number !== String(i + 1)) out.push({ area: 'elements', id: 'caption-number', status: 'deviation', values: { kind, number: c.number, expected: i + 1 }, block: c.block });
    });
    for (const c of silent) if (c.kind === kind) out.push({ area: 'elements', id: 'caption-unreferenced', status: 'info', values: { kind, number: c.number }, block: c.block });
  }
  if (out.length === 0) out.push({ area: 'elements', id: 'elements-ok', status: 'ok', values: { n: captions.length } });
  return out;
}
