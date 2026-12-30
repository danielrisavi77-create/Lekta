import { conclusionVariant, referenceTitles, sourceList } from './basic-section-variants';
import { sectionEvidence, type Inventory } from './section-evidence';
import { tocFieldEntries as fieldEntries } from './toc-field-entries';
import { tocEntryParagraphs } from '../audits/structure.ts';
import { normalize, sectionName } from '../utils/helpers.ts';
import { abstractParts, isAuthorshipSentence, isAuthorshipStatement, isDescriptiveSection, sameSectionNames, type AbstractParts } from './section-terms.ts';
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
/** Naziv osnovnog dijela za korisnika; kljucevi su interni. */
export const BASIC_SECTION_LABEL: Record<(typeof BASIC)[number], string> = { intro: 'uvod', conclusion: 'zaključak', refs: 'popis literature' };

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

/** Oba bodovana nalaza koriste isti skup odlomaka, bez stavki sadrzaja.
 * Parser je vec ocitao stilove pa za tekstualne oznake nije potreban drugi prolaz kroz XML.
 */
export function detectScoredSections(
  paragraphs: readonly SectionParagraph[],
  language: string,
  requirements: readonly RequiredSectionProfileEntry[],
  body: readonly Element[] = [],
  hasContents = false,
  inventory?: Inventory,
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
    ? { intro: ['introduction'], conclusion: ['conclusion', 'conclusions'], refs: ['references', 'bibliography'] }
    : { intro: ['uvod'], conclusion: ['zakljucak', 'zakljucci'], refs: ['literatura', 'izvoriiliteratura', 'popisliterature', 'spisakliterature', 'bibliografija'] };
  const names = new Set(candidates.map(c => c.name));
  const found = { intro: false, conclusion: false, refs: false };
  for (const key of BASIC) found[key] = terms[key].some(t => names.has(t));
  if (language !== 'en') {
    const rows = candidates.map(c => c.p);
    found.conclusion ||= rows.some((_, i) => conclusionVariant(rows, i));
    found.refs ||= referenceTitles.some(t => names.has(t)) || rows.some((_, i) => sourceList(rows, i, !inventory?.profileId));
  }
  // Samo dva odvojena zahtjeva za HR i EN dopuštaju kratke naslove.
  // Provjeravamo oznaku poglavlja, ne jezik teksta ispod nje.
  const aliases = requirements.map(entry => (entry.terms ?? []).map(normalize));
  const hr = 'sazetaknahrvatskom';
  const en = 'sazetaknaengleskom';
  const croatian = aliases.findIndex(a => a.includes(hr) && !a.includes(en));
  const english = aliases.findIndex(a => a.includes(en) && !a.includes(hr));
  const paired = croatian >= 0 && english >= 0;
  const has = (...terms: string[]) => candidates.some(({ p, name }) => terms.some(t => matchesTerm(p, name, t)));
  /** Sazetak i kljucne rijeci pod zasebnim naslovima, ili pod jednim zajednickim. */
  const hasParts = (parts: AbstractParts): boolean =>
    (!parts.hr || ((!parts.summary || has('sazetak')) && (!parts.keywords || has('kljucnerijeci', 'sazetakikljucnerijeci', 'sazetakskljucnimrijecima'))))
    && (!parts.en || ((!parts.summary || has('summary', 'abstract')) && (!parts.keywords || has('keywords', 'summaryandkeywords', 'abstractandkeywords'))));
  // `measurable: false`: naziv iz profila opisuje stranicu ili cjelinu, pa izostanak naslova nije nalaz.
  const evidence = sectionEvidence(candidates.map(({p})=>p), inventory, paragraphs.filter(p=>toc.has(p.index) || TOC_STYLE.test(normalize(p.styleId)) || TOC_STYLE.test(normalize(p.styleName))), paragraphs);
  const required = requirements.map((entry, i) => {
    const measurable = !isDescriptiveSection(entry.label, entry.terms ?? []);
    if (entry.key === 'toc' || entry.key === 'sadrzaj') {
      return { label: entry.label, measurable, found: hasContents || candidates.some(({ name }) => aliases[i].includes(name)) };
    }
    const contextual = evidence(entry.label);
    const present = contextual === 'present' || candidates.some(({ p, name }) => {
      if (paired && (i === croatian || i === english)) {
        if (name === 'sazetak') return i === croatian;
        if (name === 'abstract') return i === english;
        // Izričita oznaka jezika ima prednost nad kraćim prefiksom.
        if (name.startsWith('sazetakna')) return matchesTerm(p, name, i === croatian ? hr : en);
      }
      return aliases[i].some(t => matchesTerm(p, name, t) || sameSectionNames(t).includes(name));
    }) || aliases[i].some(t => { const parts = abstractParts(t); return parts !== null && hasParts(parts); })
      || (isAuthorshipStatement([normalize(entry.label), ...aliases[i]]) && candidates.some(({ p }) => isAuthorshipSentence(p.text)));
    if (!present && contextual === 'manual') return {label:entry.label,measurable:false,found:false,manual:true};
    return { label: entry.label, measurable, found: present };
  });
  return { basic: { required: BASIC, found }, required };
}
