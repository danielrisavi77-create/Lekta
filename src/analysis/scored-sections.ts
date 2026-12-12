import { ownsNode } from '../docx/parser.ts';
import { tocEntryParagraphs } from '../audits/structure.ts';
import { attr, normalize, sectionName } from '../utils/helpers.ts';
import { isHeadingParagraph, tocEntryParagraphIndices, type RequiredSectionProfileEntry } from './required-sections-structure.ts';

interface SectionParagraph {
  index: number;
  text: string;
  styleId?: string | null;
  styleName?: string | null;
  headingLevel?: number | null;
}

const TOC_STYLE = /^(?:toc|sadrzaj|contents|tableofcontents)[1-9]$/;
const MANUAL_PAGE = /(?:[.\u00b7]{2}|\u2026)\s*\d{1,5}\s*$|(?:\t|[.\u00b7]{2}|\u2026)\s*[ivxlcdm]{1,10}\s*$/iu;
const BASIC = ['intro', 'conclusion', 'refs'] as const;

/**
 * sectionName spaja rijeci. Kod duljeg naslova zahtijevamo kraj cijele rijeci
 * u izvornom tekstu: "Uvod u temu" nije isto sto i "Uvodnik". Za odlomke bez
 * stila vrijedi ista heuristika naslova kao za obvezne dijelove. Duga oznaka
 * poput "Kljucne rijeci: ..." uz tekst u istom odlomku ne zahtijeva stil.
 */
function matchesTerm(p: SectionParagraph, name: string, term: string): boolean {
  if (!term || !name.startsWith(term)) return false;
  if (name === term) return true;
  for (const word of p.text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const end = word.index + word[0].length;
    const prefix = sectionName(p.text.slice(0, end));
    if (prefix.length < term.length) continue;
    if (prefix !== term) return false;
    return /^\s*[:\u2013\u2014-]/u.test(p.text.slice(end))
      || isHeadingParagraph({ text: p.text, styleId: p.styleId ?? undefined, headingLevel: p.headingLevel });
  }
  return false;
}

// Word moze sakriti brojeve i dati stavkama prilagodjeni stil. Tada samo
// granice rezultata TOC polja razlikuju stavku od naslova istog teksta.
// Za slozeno polje potvrdi tek zatvoren par: ugnijezdeni PAGEREF/HYPERLINK
// ne zatvara TOC, a prekinuto polje ne smije sakriti ostatak dokumenta.
function fieldEntries(body: readonly Element[]): Set<number> {
  const result = new Set<number>();
  const stack: string[] = [];
  let active: { depth: number; entries: Set<number> } | undefined;
  const isToc = (instruction: string) => /^\s*TOC(?:\s|$)/i.test(instruction);
  for (const [i, p] of body.entries()) {
    const index = i + 1;
    let outside = false;
    for (const node of Array.from(p.getElementsByTagName('*'))) {
      const tag = node.localName;
      if ((tag !== 'fldChar' && tag !== 'instrText' && tag !== 't') || !ownsNode(p, node)) continue;
      if (tag === 'fldChar') {
        const marker = attr(node, 'w:fldCharType');
        if (marker === 'begin') stack.push('');
        if (marker === 'separate' && !active && isToc(stack.at(-1) ?? '')) {
          active = { depth: stack.length, entries: new Set() };
        }
        if (marker === 'end') {
          if (active?.depth === stack.length) {
            for (const entry of active.entries) result.add(entry);
            active = undefined;
          }
          stack.pop();
        }
      } else if (tag === 'instrText') {
        if (stack.length) stack[stack.length - 1] += node.textContent ?? '';
      } else if (node.textContent?.trim()) {
        if (active) active.entries.add(index);
        else if (insideSimpleToc(node, p)) result.add(index);
        else outside = true;
      }
    }
    // Zavrsna oznaka polja i pocetak pravog naslova mogu dijeliti odlomak.
    if (outside) {
      result.delete(index);
      active?.entries.delete(index);
    }
  }
  return result;

  function insideSimpleToc(node: Element, p: Element): boolean {
    for (let parent = node.parentNode; parent && parent !== p; parent = parent.parentNode) {
      if (parent.nodeName === 'w:fldSimple' && isToc(attr(parent as Element, 'w:instr') ?? '')) return true;
    }
    return false;
  }
}

/** Oba bodovana nalaza koriste isti skup odlomaka, bez stavki sadrzaja.
 * Parser je vec ocitao stilove pa za tekstualne oznake nije potreban drugi prolaz kroz XML.
 */
export function detectScoredSections(
  paragraphs: readonly SectionParagraph[],
  language: string,
  requirements: readonly RequiredSectionProfileEntry[],
  body: readonly Element[] = [],
) {
  const toc = tocEntryParagraphIndices(paragraphs, () => '');
  for (const i of fieldEntries(body)) toc.add(i);
  // Dva ili vise uzastopnih kandidata u sadrzaju pokrivaju i tabulatore
  // pretvorene u razmake. Izolirani broj u naslovu nije dovoljan.
  const entries: SectionParagraph[] = tocEntryParagraphs(paragraphs);
  for (const [i, p] of entries.entries()) {
    if (entries[i - 1]?.index === p.index - 1 || entries[i + 1]?.index === p.index + 1) toc.add(p.index);
  }
  const candidates = paragraphs.filter(p =>
    !toc.has(p.index) && !MANUAL_PAGE.test(p.text) && !TOC_STYLE.test(normalize(p.styleId)) && !TOC_STYLE.test(normalize(p.styleName))
  ).map(p => ({ p, name: sectionName(p.text) }));
  const terms = language === 'en'
    ? { intro: ['introduction'], conclusion: ['conclusion'], refs: ['references', 'bibliography'] }
    : { intro: ['uvod'], conclusion: ['zakljucak'], refs: ['literatura', 'izvoriiliteratura', 'popisliterature', 'bibliografija'] };
  const names = new Set(candidates.map(c => c.name));
  const found = { intro: false, conclusion: false, refs: false };
  for (const key of BASIC) found[key] = terms[key].some(t => names.has(t));
  // Samo dva odvojena zahtjeva za HR i EN dopuštaju kratke naslove.
  // Provjeravamo oznaku poglavlja, ne jezik teksta ispod nje.
  const aliases = requirements.map(entry => (entry.terms ?? []).map(normalize));
  const hr = 'sazetaknahrvatskom';
  const en = 'sazetaknaengleskom';
  const croatian = aliases.findIndex(a => a.includes(hr) && !a.includes(en));
  const english = aliases.findIndex(a => a.includes(en) && !a.includes(hr));
  const paired = croatian >= 0 && english >= 0;
  const required = requirements.map((entry, i) => {
    const present = candidates.some(({ p, name }) => {
      if (paired && (i === croatian || i === english)) {
        if (name === 'sazetak') return i === croatian;
        if (name === 'abstract') return i === english;
        // Izričita oznaka jezika ima prednost nad kraćim prefiksom.
        if (name.startsWith('sazetakna')) return matchesTerm(p, name, i === croatian ? hr : en);
      }
      return aliases[i].some(t => matchesTerm(p, name, t));
    });
    return { label: entry.label, found: present };
  });
  return { basic: { required: BASIC, found }, required };
}
