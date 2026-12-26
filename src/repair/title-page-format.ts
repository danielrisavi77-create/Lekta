/**
 * Oblikovanje izvorne naslovnice koje predlozak ne propisuje: poravnanje, uvlaka, razmaci, prazni retci, font,
 * velicina i isticanje. Zamjena naslovnice slaze nove odlomke, pa bez ovoga sve to nestaje.
 *
 * Svaka rijec novog retka uzima oblik rijeci iz koje je prenesena, a odlomak oblik svojeg izvornog retka. Novi
 * redak bez izvora uzima ono sto na izvornoj naslovnici prevladava. Vrijednosti imenovanog stila prenose se kao
 * izravne; sto dolazi iz zadanog stila odlomka ne zapisuje se, jer ga i novi odlomak nasljeduje.
 */
import { decodeXmlText, resolveDefaultParagraphStyleId } from './xml-patch.ts';
import { titlePageWords } from '../shared/title-page-carry.ts';

/** Svojstva redom iz CT_PPr i CT_RPr. Numeriranje, razina naslova i prijelom stranice nisu izgled retka. */
const P_PROPS = ['pBdr', 'shd', 'spacing', 'ind', 'contextualSpacing', 'jc'] as const;
const R_PROPS = ['rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'color', 'spacing', 'sz', 'szCs', 'highlight', 'u'] as const;

type Props = Record<string, string>;

export interface TitlePageLineFormat {
  pPr: Props;
  /** Oblik pojedinih dijelova retka; `start` je pomak u tekstu, prvi je uvijek 0. */
  runs: Array<{ start: number; rPr: Props }>;
  /** Prazni odlomci izvorne naslovnice ispred retka. */
  blanks: string[];
}

interface SourceLine {
  text: string;
  paragraph: number;
  pPr: Props;
  /** Oblik na pocetku retka; jedini za redak bez slova (crta, zvjezdice). */
  rPr: Props;
  words: Array<{ word: string; rPr: Props }>;
  blanks: string[];
}

function props(xml: string, names: readonly string[]): Props {
  const out: Props = {};
  for (const match of xml.matchAll(/<w:(\w+)(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/w:\1\s*>)/g)) {
    if (names.includes(match[1])) out[match[1]] = match[0];
  }
  return out;
}

function attributes(element: string | undefined): Map<string, string> {
  return new Map([...(element ?? '').matchAll(/\s(w:\w+)="([^"]*)"/g)].map((match) => [match[1], match[2]]));
}

function element(name: string, attrs: Map<string, string>): string {
  return `<w:${name}${[...attrs].map(([key, value]) => ` ${key}="${value}"`).join('')}/>`;
}

/** Blize svojstvo nadjacava dalje; font te razmak i uvlaka odlomka spajaju se po atributima, kao u Wordu. */
function over(base: Props, next: Props, mergeSpacing = false): Props {
  const out = { ...base, ...next };
  if (base.rFonts && next.rFonts) {
    const fonts = attributes(base.rFonts);
    const closer = attributes(next.rFonts);
    // Font iz teme nadjacava izravni u istom elementu, pa blizi izravni mora ukloniti dalju temu.
    for (const key of closer.keys()) fonts.delete(key === 'w:cs' ? 'w:cstheme' : `${key}Theme`);
    for (const [key, value] of closer) fonts.set(key, value);
    out.rFonts = element('rFonts', fonts);
  }
  if (mergeSpacing) for (const name of ['spacing', 'ind']) {
    if (base[name] && next[name]) out[name] = element(name, new Map([...attributes(base[name]), ...attributes(next[name])]));
  }
  return out;
}

const inner = (xml: string, name: string): string => xml.match(new RegExp(`<w:${name}(?:\\s[^>]*)?>([\\s\\S]*?)</w:${name}\\s*>`))?.[1] ?? '';

/** Svojstva stila i njegovih predaka, bez zadanog stila odlomka. */
function styleReader(stylesXml: string): (id: string | undefined) => { pPr: Props; rPr: Props } {
  const styles = new Map([...stylesXml.matchAll(/<w:style\b[^>]*\bw:styleId="([^"]*)"[^>]*>[\s\S]*?<\/w:style>/g)].map((match) => [match[1], match[0]]));
  const fallback = resolveDefaultParagraphStyleId(stylesXml);
  return (id) => {
    let out: { pPr: Props; rPr: Props } = { pPr: {}, rPr: {} };
    const seen = new Set<string>();
    for (let at = id; at && at !== fallback && !seen.has(at); at = styles.get(at)?.match(/<w:basedOn\b[^>]*\bw:val="([^"]*)"/)?.[1]) {
      seen.add(at);
      const xml = styles.get(at) ?? '';
      out = {
        pPr: over(props(inner(xml, 'pPr'), P_PROPS), out.pPr, true),
        rPr: over(props(inner(xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, ''), 'rPr'), R_PROPS), out.rPr),
      };
    }
    return out;
  };
}

function readSource(paragraphs: readonly string[], stylesXml: string): { lines: SourceLine[]; tail: string[] } {
  const style = styleReader(stylesXml);
  const lines: SourceLine[] = [];
  let blanks: string[] = [];
  paragraphs.forEach((raw, paragraph) => {
    const xml = raw.replace(/<w:rPrChange\b[\s\S]*?<\/w:rPrChange>/g, '');
    const own = (xml.match(/^<w:p(?:\s[^>]*)?>\s*(<w:pPr(?:\s[^>]*)?>[\s\S]*?<\/w:pPr>)/)?.[1] ?? '').replace(/<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g, '');
    const inherited = style(own.match(/<w:pStyle\b[^>]*\bw:val="([^"]*)"/)?.[1]);
    const pPr = over(inherited.pPr, props(inner(own, 'pPr').replace(/<w:rPr>[\s\S]*?<\/w:rPr>/g, ''), P_PROPS), true);
    // Prijelom retka unutar odlomka (Shift+Enter) na naslovnici je novi redak.
    const rows: Array<{ text: string; marks: Array<{ at: number; rPr: Props }> }> = [{ text: '', marks: [] }];
    let rPr = inherited.rPr;
    const body = xml.replace(/<w:pPr(?:\s[^>]*)?>[\s\S]*?<\/w:pPr>/, '');
    for (const match of body.matchAll(/<w:r(?:\s[^>]*)?>|<w:rPr>([\s\S]*?)<\/w:rPr>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)\b[^>]*>/g)) {
      const row = rows[rows.length - 1];
      if (match[1] !== undefined) {
        rPr = over(over(inherited.rPr, style(match[1].match(/<w:rStyle\b[^>]*\bw:val="([^"]*)"/)?.[1]).rPr), props(match[1], R_PROPS));
      } else if (match[2] !== undefined || match[3] === 'tab' || match[3] === 'noBreakHyphen') {
        row.marks.push({ at: row.text.length, rPr });
        row.text += match[2] === undefined ? ' ' : decodeXmlText(match[2]);
      } else if (match[3] === undefined) rPr = inherited.rPr;
      else if (!/w:type="(?:page|column)"/.test(match[0])) rows.push({ text: '', marks: [] });
    }
    const empty = rows.every((row) => !row.text.trim());
    for (const row of rows) {
      if (!row.text.trim()) {
        blanks.push(`<w:p>${empty ? own : pPrXml(edges(pPr, false, false))}</w:p>`);
        continue;
      }
      lines.push({
        text: row.text.trim(), paragraph, pPr, blanks,
        rPr: row.marks.filter((mark) => mark.at <= row.text.search(/\S/)).at(-1)!.rPr,
        words: titlePageWords(row.text).map(({ word, start }) => ({ word, rPr: row.marks.filter((mark) => mark.at <= start).at(-1)!.rPr })),
      });
      blanks = [];
    }
  });
  return { lines, tail: blanks };
}

/** Odlomak razdijeljen u vise redaka zadrzava razmak samo na svojem pocetku i kraju. */
function edges(pPr: Props, first: boolean, last: boolean): Props {
  if (first && last) return pPr;
  const spacing = attributes(pPr.spacing);
  for (const [side, keep] of [['before', first], ['after', last]] as const) {
    if (keep) continue;
    spacing.delete(`w:${side}Lines`);
    spacing.delete(`w:${side}Autospacing`);
    spacing.set(`w:${side}`, '0');
  }
  return { ...pPr, spacing: element('spacing', spacing) };
}

/** Najcesca vrijednost svakog svojstva; izostanak svojstva je takoder vrijednost, a kod jednakog broja vrijedi prva. */
function prevailing(all: readonly Props[], names: readonly string[]): Props {
  const out: Props = {};
  for (const name of names) {
    const counts = new Map<string, number>();
    for (const item of all) counts.set(item[name] ?? '', (counts.get(item[name] ?? '') ?? 0) + 1);
    const best = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0] as [string, number])[0];
    if (best) out[name] = best;
  }
  return out;
}

/** Oblik u kojem je najvise rijeci. */
function mostWords(items: readonly Props[]): Props {
  const counts = new Map<string, { rPr: Props; n: number }>();
  for (const rPr of items) {
    const key = rPrXml(rPr);
    counts.set(key, { rPr, n: (counts.get(key)?.n ?? 0) + 1 });
  }
  return [...counts.values()].reduce((a, b) => (b.n > a.n ? b : a), { rPr: {}, n: 0 }).rPr;
}

export function titlePageLineFormats(paragraphs: readonly string[], stylesXml: string, texts: readonly string[]): { lines: TitlePageLineFormat[]; tail: string[] } {
  const source = readSource(paragraphs, stylesXml);
  const next = texts.flatMap((text, line) => titlePageWords(text).map((item) => ({ ...item, line, from: null as SourceLine | null, rPr: null as Props | null })));
  const lengths = texts.map((text) => titlePageWords(text).length);
  const linesBySource = new Map<SourceLine, number>();
  const claim = (item: SourceLine, whole: boolean): void => {
    if (!item.words.length) {
      const line = texts.findIndex((text, i) => text.trim() === item.text && ![...linesBySource.values()].includes(i));
      if (line >= 0) linesBySource.set(item, line);
      return;
    }
    const at = next.findIndex((_word, i) => item.words.every(({ word }, k) => next[i + k]?.word === word && !next[i + k].from)
      && (!whole || (next[i].line !== next[i - 1]?.line && lengths[next[i].line] === item.words.length)));
    if (at < 0) return;
    linesBySource.set(item, next[at].line);
    item.words.forEach(({ rPr }, k) => Object.assign(next[at + k], { from: item, rPr }));
  };
  // Prvo cijeli isti retci, da kratki redak ne uzme rijeci iz drugoga.
  for (const item of source.lines) claim(item, true);
  for (const item of source.lines) if (!linesBySource.has(item)) claim(item, false);

  const common = {
    pPr: prevailing(source.lines.map((item) => item.pPr), P_PROPS),
    rPr: prevailing(source.lines.map((item) => mostWords(item.words.length ? item.words.map((word) => word.rPr) : [item.rPr])), R_PROPS),
  };
  const owners = texts.map((_text, line) => {
    if (!lengths[line]) return source.lines.find((item) => linesBySource.get(item) === line) ?? null;
    const counts = new Map<SourceLine, number>();
    for (const word of next) if (word.line === line && word.from) counts.set(word.from, (counts.get(word.from) ?? 0) + 1);
    return [...counts].reduce((a, b) => (b[1] > a[1] ? b : a), [null, 0] as [SourceLine | null, number])[0];
  });
  const ownerParagraphs = owners.map((owner) => owner?.paragraph);
  const lines = texts.map((_text, line): TitlePageLineFormat => {
    const owner = owners[line];
    const own = next.filter((word) => word.line === line);
    const base = owner && !own.length ? owner.rPr : owner ? mostWords(own.flatMap((word) => (word.rPr ? [word.rPr] : []))) : common.rPr;
    return {
      pPr: owner ? edges(owner.pPr, ownerParagraphs.indexOf(owner.paragraph) === line, ownerParagraphs.lastIndexOf(owner.paragraph) === line) : common.pPr,
      runs: own.length ? own.map((word, i) => ({ start: i ? word.start : 0, rPr: word.rPr ?? base })) : [{ start: 0, rPr: base }],
      blanks: source.lines.find((item) => linesBySource.get(item) === line)?.blanks ?? [],
    };
  });
  // Dodani retci zauzimaju mjesto visestrukih praznih, da naslovnica ne prijede na drugu stranicu.
  const gaps = [...lines.map((line) => (line.blanks = [...line.blanks])), source.tail];
  for (let extra = texts.length - source.lines.length; extra > 0; extra -= 1) {
    const widest = gaps.reduce((a, b) => (b.length > a.length ? b : a));
    if (widest.length < 2) break;
    widest.pop();
  }
  return { lines, tail: source.tail };
}

export const hasSpaceBefore = (pPr: Props): boolean => /\sw:before(?:Lines|Autospacing)?="/.test(pPr.spacing ?? '');

export function withSpaceBefore(pPr: Props, twips: number): Props {
  return { ...pPr, spacing: element('spacing', attributes(pPr.spacing).set('w:before', String(twips))) };
}

/** Propisano poravnanje vrijedi za cijeli redak, pa uvlaka drukcije poravnanog izvora vise nema smisla. */
export function withAlignment(pPr: Props, align: string): Props {
  const current = attributes(pPr.jc).get('w:val') ?? 'left';
  const out: Props = { ...pPr, jc: `<w:jc w:val="${align}"/>` };
  if ({ start: 'left', end: 'right' }[current] !== align && current !== align) delete out.ind;
  return out;
}

export function pPrXml(pPr: Props): string {
  const xml = P_PROPS.map((name) => pPr[name] ?? '').join('');
  return xml && `<w:pPr>${xml}</w:pPr>`;
}

export function rPrXml(rPr: Props): string {
  const xml = R_PROPS.map((name) => rPr[name] ?? '').join('');
  return xml && `<w:rPr>${xml}</w:rPr>`;
}
