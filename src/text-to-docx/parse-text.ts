/**
 * Konzervativno i deterministicko citanje cistog teksta rada (bez DOM-a, bez modela).
 *
 * Ugovor: svaki neprazan redak je jedan odlomak, doslovno i istim redom. Prazni reci su razdjelnici.
 * Autorova eksplicitna oznaka uvijek pobjedjuje:
 *   `# Naslov` do `#### Naslov`  naslov razine 1 do 4 (oznaka ne ulazi u dokument)
 *   `\# tekst`, `\1. tekst`, `\Uvod`  obican odlomak (vodeca kosa crta ne ulazi u dokument)
 * Bez oznake se naslovom smatra samo redak koji je tocno naziv dijela rada iz profila ili decimalni
 * naslov koji se nastavlja na prethodni. Sumnjiv redak ostaje odlomak: lazan naslov je gori od propustenog.
 */
import { sectionName } from '../utils/helpers';

export interface SectionTerm {
  key: string;
  terms: string[];
}

export interface TextBlock {
  kind: 'heading' | 'paragraph';
  /** Doslovni tekst odlomka, bez eksplicitne oznake. */
  text: string;
  /** Redak u ulazu, od 1. */
  line: number;
  level?: number;
  /** Kako je naslov prepoznat; autor mora moci provjeriti svaku odluku. */
  by?: 'marker' | 'section' | 'decimal';
  /** Kljuc dijela rada iz profila (npr. `intro`, `refs`). */
  section?: string;
}

export interface ParsedText {
  blocks: TextBlock[];
  warnings: string[];
}

const MAX_HEADING_CHARS = 120;
/** Kljucne rijeci stoje uz sazetak, nisu samostalan naslov. */
const NOT_HEADINGS = new Set(['keywords']);

/** Znak koji XML 1.0 ne smije nositi. Tiho brisanje bi promijenilo autorov tekst, zato je greska. */
export function illegalCharacter(line: string): string | null {
  for (const ch of line) {
    const c = ch.codePointAt(0)!;
    if ((c < 0x20 && c !== 0x09) || (c >= 0xd800 && c <= 0xdfff) || c === 0xfffe || c === 0xffff) {
      return `U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
    }
  }
  return null;
}

const decimalPrefix = (text: string): { parts: number[]; title: string } | null => {
  const m = /^(\d{1,2}(?:\.\d{1,2}){0,5})\.?[ \t]+(\S.*)$/.exec(text.trim());
  // Jedna razina bez tocke ("5 zupanija", "10 Studenata") nije naslov.
  if (!m || (!m[1].includes('.') && !/^\d{1,2}\./.test(text.trim()))) return null;
  return { parts: m[1].split('.').map(Number), title: m[2] };
};

export function parseText(input: string, sections: SectionTerm[], maxLevels: number): ParsedText {
  const lines = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const warnings: string[] = [];
  const headingSections = sections.filter((s) => !NOT_HEADINGS.has(s.key));
  const levels = Math.max(1, Math.min(4, maxLevels));

  const manualToc = new Set<number>();
  const sectionOf = (text: string): string | undefined => {
    // Kosa crta i zavrsna tocka znace da redak nije goli naziv dijela.
    if (/^\\|[.;,]\s*$/.test(text)) return undefined;
    const name = sectionName(text);
    return name ? headingSections.find((s) => s.terms.some((t) => sectionName(t) === name))?.key : undefined;
  };

  // Zalijepljen rucni sadrzaj: zbijen niz kratkih redaka ispod naslova "Sadržaj" nisu poglavlja.
  lines.forEach((raw, i) => {
    if (sectionOf(raw.replace(/^#{1,4}[ \t]+/, '')) !== 'toc') return;
    let from = i + 1;
    while (from < lines.length && !lines[from].trim()) from++;
    let to = from;
    while (to < lines.length && lines[to].trim()) to++;
    const rows = lines.slice(from, to);
    if (rows.length > 1 && rows.every((r) => r.trim().length <= MAX_HEADING_CHARS && !/^#|[.?!]$/.test(r.trim()))) {
      for (let j = from; j < to; j++) manualToc.add(j);
    }
  });

  // Isti naziv dijela na vise mjesta je dvosmislen: ne pogadjamo.
  const plainSections = new Map<string, number[]>();
  const markedSections = new Set<string>();
  lines.forEach((raw, i) => {
    if (manualToc.has(i)) return;
    const marker = /^#{1,4}[ \t]+(\S.*)$/.exec(raw);
    const key = sectionOf(marker ? marker[1] : raw);
    if (!key) return;
    if (marker) markedSections.add(key);
    else plainSections.set(key, [...(plainSections.get(key) ?? []), i + 1]);
  });
  for (const [key, at] of plainSections) {
    if (at.length > 1 && !markedSections.has(key)) {
      warnings.push(`Naziv dijela "${lines[at[0] - 1].trim()}" stoji u recima ${at.join(', ')}; nijedan nije uzet kao naslov. Pravi naslov oznaci s "# ".`);
    }
  }

  const blocks: TextBlock[] = [];
  /** Decimalni broj zadnjeg prihvacenog naslova. */
  let counter: number[] = [];
  let blankBefore = true;

  const follows = (parts: number[]): boolean => {
    if (parts.length > levels || parts.length > counter.length + 1) return false;
    const depth = parts.length - 1;
    return parts.slice(0, depth).every((n, i) => n === counter[i]) && parts[depth] === (counter[depth] ?? 0) + 1;
  };

  lines.forEach((raw, i) => {
    if (!raw.trim()) {
      blankBefore = true;
      return;
    }
    const line = i + 1;
    const bad = illegalCharacter(raw);
    if (bad) throw new Error(`Redak ${line} sadrzi znak ${bad} koji .docx ne moze zapisati; ukloni ga u izvornom tekstu.`);

    const previous = blocks[blocks.length - 1];
    const push = (block: TextBlock) => {
      blocks.push(block);
      blankBefore = false;
    };

    if (/^\\(?=#|\d)/.test(raw) || (raw.startsWith('\\') && sectionOf(raw.slice(1)))) return push({ kind: 'paragraph', text: raw.slice(1), line });

    if (manualToc.has(i)) return push({ kind: 'paragraph', text: raw, line });

    const marker = /^(#{1,4})[ \t]+(\S.*)$/.exec(raw);
    const text = marker ? marker[2] : raw;
    const decimal = decimalPrefix(text);
    const section = sectionOf(text);
    if (marker) {
      if (decimal) counter = decimal.parts;
      return push({ kind: 'heading', text, line, level: marker[1].length, by: 'marker', ...(section ? { section } : {}) });
    }
    if (section && !markedSections.has(section) && plainSections.get(section)!.length === 1) {
      if (decimal) counter = decimal.parts;
      return push({ kind: 'heading', text, line, level: 1, by: 'section', section });
    }
    const trimmed = text.trim();
    if (
      decimal && (blankBefore || previous?.kind === 'heading') && follows(decimal.parts)
      && !listNeighbour(lines, i, decimal.parts.length)
      && trimmed.length <= MAX_HEADING_CHARS && !/[.;:,]$/.test(trimmed) && /^[\p{Lu}"„«]/u.test(decimal.title)
    ) {
      counter = decimal.parts;
      return push({ kind: 'heading', text, line, level: decimal.parts.length, by: 'decimal' });
    }
    if (decimal && blankBefore && /^\p{Lu}/u.test(decimal.title) && trimmed.length <= MAX_HEADING_CHARS && !listNeighbour(lines, i, decimal.parts.length)) {
      warnings.push(`Redak ${line} ("${trimmed}") lici na naslov, ali je ostao odlomak. Ako jest naslov, oznaci ga s "# ".`);
    }
    push({ kind: 'paragraph', text, line });
  });

  if (!blocks.length) throw new Error('Ulazni tekst je prazan.');
  return { blocks, warnings };
}

/** Susjedni neprazan redak iste decimalne dubine znaci popis, ne poglavlje. */
function listNeighbour(lines: string[], at: number, depth: number): boolean {
  for (const step of [-1, 1]) {
    let j = at + step;
    while (j >= 0 && j < lines.length && !lines[j].trim()) j += step;
    const other = decimalPrefix(lines[j] ?? '');
    if (other && other.parts.length === depth) return true;
  }
  return false;
}
