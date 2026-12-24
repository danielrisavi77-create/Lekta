// Slike i tablice. Isto prepoznavanje kao Lektin analyzeElementStructure (src/analysis/element-structure.ts):
// naslov "Tablica 2." ili "Slika 3:" prepoznaje se po oznaci, a poziv je oznaka s brojem u bilo kojem padezu
// ("u Tablici 1"). Provjerava se: brojevi idu 1, 2, 3 (ili 2.1, 2.2, 3.1); broj upotrijebljen dvaput; element na koji tekst ne upucuje.
// Spomen (L10, provjera B) cita i kratice ("tabl. 2", "sl. 3"), raspone i nabrajanja ("tablicama 1-4", "slike 2 i 3"),
// broj ispred ("u 2. tablici") te spomen bez broja u odlomcima uz element ("u sljedecoj tablici", "u nastavku").
import type { CoreBlock, CoreDoc, CoreFinding } from './types.ts';
import { normalize, normalizedWithoutLeadingNumber } from './text.ts';

type Kind = 'table' | 'figure' | 'chart';
const LABELS: Record<Kind, string[]> = { table: ['tablica', 'tabela', 'table'], figure: ['slika', 'figure'], chart: ['grafikon', 'chart'] };
const CAPTION = /^\s*(Tablica|Tabela|Table|Slika|Figure|Grafikon|Chart)\s*(?:broj\s*|br\.?\s*)?(\d+(?:\.\d+)*)(?!\p{N})\s*([.:)\-\u2013]?)/iu;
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
/** Popis bilo cega, izvori ili literatura: natpisi ispod takva naslova ponavljaju elemente rada. */
const INVENTORY = new RegExp(`^(?:(?:popis|kazalo|izvori?) (?:\\p{L}+,? (?:i )?){0,3}(?:${['tabl', 'tabel', 'slik', 'graf', 'ilustr', 'prilo', 'crtez', 'kart', 'dijagr', 'shem', 'foto', 'oznak', 'krat', 'liter', 'izvor', 'refer'].join('|')})|(?:izvori?|literatura|bibliografija|references?)(?::|$| i ))`, 'u');
/** Redak uz element: izvor ili napomena. */
const NOTE = /^\W{0,3}(?:izvor|source|napomena)\b/i;
const LIST_TITLE = /^(?:popis|kazalo|list of) (?:\p{L}+ (?:i )?){0,3}(?:tablic|tabel|slik|grafikon|ilustracij|figures|tables|charts)/u;
/** Redak popisa tablica ili slika koji zavrsava brojem stranice. */
const endsWithPage = (text: string): boolean => /(?:\t|\.{2}|\u2026)\s*\d{1,4}$/.test(text.trimEnd().slice(-12));

export type Caption = {
  readonly kind: Kind; readonly number: string; readonly block: number; readonly description: string;
  /** Tekst odmah iza broja: "a" u "Slika 1a", "-2" u "Tablica 3-2". */
  readonly rest: string;
  readonly english: boolean;
  /** Natpis je u prilogu; `annex` priznaje i "Prilog 1" bez stila naslova sve ispod popisa i literature te mogucu recenicu. */
  readonly appendix: boolean; readonly annex: boolean;
  /** Natpis je u celiji tablice. */
  readonly cell: boolean;
  /** Koliko je odlomaka teksta bilo ispred; dva natpisa s istim brojem nemaju tekst izmedu sebe. */
  readonly after: number;
};
type Captions = { readonly captions: readonly Caption[]; readonly others: ReadonlySet<string> };

/** Prilog traje do naslova iste ili vise razine; podnaslov unutar priloga i dalje je prilog. */
function appendixAfter(current: number | null, b: CoreBlock): number | null {
  const level = b.level ?? 1;
  if (APPENDIX.test(normalizedWithoutLeadingNumber(b.text))) return current ?? level;
  return current !== null && level <= current ? null : current;
}

/** Natpisi i `others`: brojevi redaka koji nalikuju natpisu ("Sl. 2.", "Slike 3 i 4.", "Shema 5."), kljuc "vrsta broj". */
function readCaptions(doc: CoreDoc): Captions {
  const captions: Caption[] = [];
  const others = new Set<string>();
  let list = false;
  let appendix: number | null = null;
  let annex = false;
  let prose = 0;
  for (const b of doc.blocks) {
    if (!b.text.trim()) continue;
    if (b.kind === 'heading') {
      appendix = appendixAfter(appendix, b);
      annex = INVENTORY.test(normalizedWithoutLeadingNumber(b.text));
    }
    const m = CAPTION.exec(b.text);
    if (b.kind === 'heading' || !m) {
      if (b.kind === 'heading' || (b.kind === 'paragraph' && b.text.length > 60 && !NOTE.test(b.text))) prose += 1;
      const bare = b.text.length < 80 ? normalizedWithoutLeadingNumber(b.text) : '';
      list = LIST_TITLE.test(bare);
      if (b.kind === 'paragraph' && (APPENDIX.test(bare) || INVENTORY.test(bare)) && !/[.!?;,]$/.test(b.text.trim()) && !/\d{4}/.test(bare)) annex = true;
      if (b.kind !== 'heading' && !list && !endsWithPage(b.text)) for (const key of captionLike(b.text)) others.add(key);
      continue;
    }
    const label = m[1] as string;
    const kind = kindOf(label);
    const number = m[2] as string;
    const description = b.text.slice(m[0].length).trim();
    // "Tablica 1 prikazuje dob ispitanika." je recenica: malo slovo odmah iza broja i tocka na kraju.
    const sentence = /^\p{Ll}/u.test(description) && !/[:)\-\u2013]/.test(m[3] as string) && (/[.!?]$/.test(description) || description.length > 120);
    if (!kind || list || sentence || endsWithPage(b.text)) continue;
    const rest = b.text.slice(b.text.indexOf(number, b.text.indexOf(label) + label.length) + number.length);
    // Recenica velikim slovom ("Slika 12 (Kovac, 2018) pokazuje suprotno.") ostaje natpis za spomen, ali ne ulazi u niz brojeva.
    const loose = /^\s*(?:$|[^\s.:)\-\u2013])/.test(rest) && /[.!?]$/.test(description);
    if (loose) others.add(`${kind} ${number}`);
    captions.push({ kind, number, block: b.index, description, rest, english: /^(?:table|figure|chart)$/i.test(label), appendix: appendix !== null, annex: annex || loose || appendix !== null, cell: b.kind === 'table', after: prose });
  }
  return { captions, others };
}

/** Naslovi elemenata: blok koji pocinje oznakom i brojem. Redak popisa tablica i recenica "Tablica 1 prikazuje ..." nisu naslov. */
export const captionsOf = (doc: CoreDoc): readonly Caption[] => readCaptions(doc).captions;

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

/** Brojevi retka koji pocinje kraticom, mnozinom ili drugim nazivom elementa, a nije recenica. */
function captionLike(text: string): string[] {
  const start = /^[\s([]{0,8}(\p{L}+)\.?\s*(?:br(?:oj)?\.?\s*)?((?:\d[\d.]{0,8}|\s|,|i|do|[-\u2013]){1,40})/u.exec(text);
  const kind = start ? wordKind((start[1] as string).toLocaleLowerCase('hr')) : null;
  if (!start || !/\d/.test(start[2] as string) || /^\p{Ll}/u.test(text.slice(start[0].length))) return [];
  // Nepoznata rijec s brojem i interpunkcijom ("Skica 2. Polozaj") moze biti element zajednickog niza.
  if (!kind) return [...(start[2] as string).matchAll(/^(\d{1,3}(?:\.\d+)*)(?=[.\s\-\u2013]|$)/g)].map((m) => `any ${m[1] as string}`);
  const out: string[] = [];
  mentions(start[0], (k, n) => out.push(`${k} ${n}`), () => undefined);
  return out;
}

type Numbered = { readonly caption: Caption; readonly prefix: string; readonly value: number; readonly letter: string };
type Problem = { readonly id: 'caption-number' | 'caption-duplicate'; readonly caption: Caption; readonly number: string; readonly expected?: string | number };
const MAX_NUMBER = 500;
/** "Slika 1 i 2.", "Tablica 1/2.", "Tablica 2. 1. Vrste": natpis nosi vise brojeva ili nepoznat oblik, pa se niz te vrste ne cita. */
const UNREADABLE = /^\.?\s*(?:(?:i|do|te|and|to)\s+|[,/&+]\s*)\d|^\.\s\d{1,2}\.\s/i;

/** "2.1" je prvi u drugom poglavlju; "3-2" isto kao "3.2"; "1a" i "1b" su dijelovi istoga elementa. */
function numberedOf(caption: Caption): Numbered | null {
  const dash = /^[-\u2013](\d{1,3})(?=[.:)\s]|$)/.exec(caption.rest);
  const parts = [...caption.number.split('.'), ...(dash ? [dash[1] as string] : [])];
  const value = Number(parts.pop());
  const part = /^(?:\s?([a-z])(?=[.:)])|\.?([a-z])(?=[\s.:)]|$)|[.:]?\s*\(?([a-z])\))/i.exec(caption.rest);
  const letter = (part?.[1] ?? part?.[2] ?? part?.[3] ?? '').toLowerCase();
  return value > MAX_NUMBER ? null : { caption, prefix: parts.map((x) => `${Number(x)}.`).join(''), value, letter };
}

const mixed = (items: readonly Numbered[]): boolean => new Set(items.map((x) => x.prefix.split('.').length)).size > 1;

/** Preskoceni i ponovljeni brojevi u jednom nizu natpisa. Mijesani oblici ("1" i "2.1") nisu citljiv niz, pa je popis prazan. */
function sequenceProblems(items: readonly Numbered[], others: Captions['others']): Problem[] {
  if (mixed(items)) return [];
  // "2.1, 2.2, 3.3": broj poglavlja uz jedan niz kroz cijeli rad.
  if (items.every((x, i) => x.value === i + 1)) return [];
  const out: Problem[] = [];
  const groups = new Map<string, Numbered[]>();
  for (const x of items) {
    const group = groups.get(x.prefix);
    if (group) group.push(x);
    else groups.set(x.prefix, [x]);
  }
  for (const [prefix, group] of groups) {
    const seen = new Map<string, Caption[]>();
    let expected = 1;
    for (const x of [...group].sort((a, b) => a.value - b.value)) {
      const number = `${prefix}${x.value}`;
      const key = `${x.value}${x.letter}`;
      const earlier = seen.get(key) ?? [];
      if (earlier.length > 0 && !earlier.some((c) => sameElement(c, x.caption))) out.push({ id: 'caption-duplicate', caption: x.caption, number });
      seen.set(key, [...earlier.slice(-20), x.caption]);
      while (expected < x.value && (others.has(`${x.caption.kind} ${prefix}${expected}`) || others.has(`any ${prefix}${expected}`))) expected += 1;
      if (x.value > expected) out.push({ id: 'caption-number', caption: x.caption, number, expected: prefix ? `${prefix}${expected}` : expected });
      expected = Math.max(expected, x.value + 1);
    }
  }
  return out;
}

/** Iza broja stoji tocka, dvotocka, zagrada ili crtica; bez toga je "Tablica 7 iz izvjesca ..." mozda recenica. */
const marked = (c: Caption): boolean => /^\s?[a-z]?\s*[.:)\-\u2013]/i.test(c.rest);

/** Isti element dvaput: dijelovi bez teksta izmedu, nastavak tablice, redak popisa, recenica bez interpunkcije iza broja ili natpis koji ponavlja pocetak drugoga. */
function sameElement(a: Caption, b: Caption): boolean {
  const [x, y] = [a, b].map((c) => normalize(c.description).replace(/\s*\d{1,3}$/, '')) as [string, string];
  if ([x, y].some((t) => /(?:^|[^a-z])(?:nast|continued)/.test(t))) return true;
  const lower = (c: Caption) => /^\p{Ll}/u.test(c.description);
  return a.after === b.after || lower(a) !== lower(b) || marked(a) !== marked(b) || (x.length > 2 && y.startsWith(x)) || (y.length > 2 && x.startsWith(y));
}

/**
 * Numeriranje po vrstama. Nalaz postoji samo kad niz nije uredan ni u jednom uobicajenom citanju: s natpisima u celijama,
 * dvojezicno, ili sa zajednickim brojevima slika, grafikona i tablica. Prilozi se ne citaju jer smiju brojati iznova.
 */
function numberingProblems({ captions, others: outside }: Captions): Problem[] {
  const body = captions.filter((c) => !c.annex);
  // Natpis bez interpunkcije medu natpisima s njom cita se kao moguca recenica.
  const punctuated = new Set(body.filter(marked).map((c) => c.kind));
  const doubtful = new Set(body.filter((c) => !marked(c) && punctuated.has(c.kind)));
  const others = new Set([...outside, ...[...doubtful].map((c) => `${c.kind} ${c.number}`)]);
  const items = body.filter((c) => !doubtful.has(c)).flatMap((c) => numberedOf(c) ?? []);
  const of = (kinds: readonly Kind[], cells: boolean) => {
    const own = items.filter((x) => kinds.includes(x.caption.kind) && (cells || !x.caption.cell));
    const croatian = own.filter((x) => !x.caption.english);
    return [own, ...(croatian.length > 0 && croatian.length < own.length ? [croatian] : [])].filter((x) => kinds.length === 1 || !mixed(x)).map((x) => sequenceProblems(x, others));
  };
  return KINDS.flatMap((kind) => {
    if (body.some((c) => c.kind === kind && UNREADABLE.test(c.rest))) return [];
    const shared = [KINDS, ...KINDS.filter((k) => k !== kind).map((k) => [kind, k])];
    const readings = [...of([kind], false), ...[[kind], ...shared].flatMap((kinds) => of(kinds, true))];
    if (readings.some((x) => x.length === 0)) return [];
    return of([kind], false).at(-1) as Problem[];
  });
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
      list = LIST_TITLE.test(normalizedWithoutLeadingNumber(text));
      continue;
    }
    if (captionAt.has(b.index)) {
      place.set(b.index, prose.length);
      continue;
    }
    if (!text) continue;
    if (LIST_TITLE.test(normalize(text)) && text.length < 80) { list = true; continue; }
    if (endsWithPage(text) || (list && CAPTION.test(text))) continue;
    list = false;
    read(text, b.index);
    if (b.kind === 'table' || NOTE.test(text)) continue;
    if (nearWords(b)) loose.set(b.index, (loose.get(b.index) ?? new Set()).add('any'));
    prose.push(b.index);
  }
  for (const text of elsewhere) read(text, null);
  const seen = new Set<string>();
  return captions.filter((c) => {
    const key = `${c.kind} ${c.number}`;
    if (seen.has(key) || c.appendix || referred.has(key) || referred.has(`any ${c.number}`)) return false;
    seen.add(key);
    const at = place.get(c.block) ?? 0;
    return !prose.slice(Math.max(0, at - WINDOW), at + WINDOW).some((p) => loose.get(p)?.has(c.kind) || loose.get(p)?.has('any'));
  });
}

/** "Raspodjela je dana u nastavku": spomen bez oznake; dvotocka na kraju odlomka isto najavljuje ono sto slijedi. */
const nearWords = (b: CoreBlock): boolean => NEAR.test(b.text) || b.text.trim().endsWith(':');

export function checkElements(doc: CoreDoc, options: { readonly unreferenced?: boolean; readonly numbering?: boolean; readonly elsewhere?: readonly string[] } = {}): CoreFinding[] {
  const read = readCaptions(doc);
  const { captions } = read;
  if (captions.length === 0) return [{ area: 'elements', id: 'elements-none', status: 'none', values: {} }];
  const out: CoreFinding[] = [];
  const silent = options.unreferenced === false ? [] : unreferencedCaptions(doc, captions, options.elsewhere);
  const problems = options.numbering === false ? [] : numberingProblems(read);
  for (const kind of KINDS) {
    for (const p of problems) {
      if (p.caption.kind === kind) out.push({ area: 'elements', id: p.id, status: 'deviation', values: { kind, number: p.number, ...(p.expected ? { expected: p.expected } : {}) }, block: p.caption.block });
    }
    for (const c of silent) if (c.kind === kind) out.push({ area: 'elements', id: 'caption-unreferenced', status: 'info', values: { kind, number: c.number }, block: c.block });
  }
  if (out.length === 0) out.push({ area: 'elements', id: 'elements-ok', status: 'ok', values: { n: captions.length } });
  return out;
}
