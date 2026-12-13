import { tocFieldEntries as fieldEntries } from './toc-field-entries';
import { tocEntryParagraphs } from '../audits/structure.ts';
import { normalize, sectionName } from '../utils/helpers.ts';
import { isHeadingParagraph, isHeadingStyleId, tocEntryParagraphIndices, type RequiredSectionProfileEntry } from './required-sections-structure.ts';

interface SectionParagraph {
  index: number;
  text: string;
  styleId?: string | null;
  styleName?: string | null;
  headingLevel?: number | null;
  imgRefs?: readonly { relId: string }[];
  runs?: readonly { text: string; hidden?: boolean }[];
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

// Oznaka jezika opisuje naslov ili obrazac. Ne zaključujemo na kojem je jeziku
// student napisao tekst, je li izjava potpisana ni kakva je kvaliteta projekta.
const labels = new Map<string, string>([
  ['naslovnica', 'cover'], ['naslovnastranica', 'cover'],
  ['izjavaoakademskojcestitosti', 'declaration'], ['izjavaoakademijskojcestitosti', 'declaration'],
  ['sazetak', 'hr'], ['sazetaknahrvatskom', 'hr'], ['sazetaknahrvatskomjeziku', 'hr'],
  ['abstract', 'en'], ['summary', 'en'], ['sazetaknaengleskom', 'en'], ['sazetaknaengleskomjeziku', 'en'],
  ['temeljnadokumentacijskakartica', 'card-hr'], ['basicdocumentationcard', 'card-en'],
  ['kljucnerijeci', 'keywords-hr'], ['keywords', 'keywords-en'],
  ['istrazivackoteorijskidio', 'theory'], ['istrazivackoteorijski', 'theory'],
  ['teorijskidio', 'theory'], ['istrazivackidio', 'theory'],
  ['projekt', 'project'], ['projektni', 'project'], ['projektnidio', 'project'],
  ['literatura', 'refs'], ['popisliterature', 'refs'], ['bibliografija', 'refs'],
]);
const boundary = new Set(['uvod', 'introduction', 'zakljucak', 'conclusion', 'sadrzaj', 'kazalo',
  'contents', 'zahvala', 'prilozi', 'naslovnica', 'potpis', 'datum', 'mentor', 'komentor', 'ocjenjivaci']);

// U karticama (UMAS, Prilog 4) između naslova kartice i sažetka stoje
// metapodaci. Naziv studija, autor i nepopunjene upute obrasca nisu sažetak.
const formFooter = /^(?:radjepohranjen|radsadrzi|radjeprihvacen|thesisdeposited|thesisconsistsof|thesiscontains|thesisaccepted|assistantsupervisor|supervisor|reviewers|ocjenjivaci|kljucnerijeci|keywords)/;
const instructions = /^(?:ovdjeupis|upisi|unesi|tekstsazetka|tekstizjave|abstracttext|textofabstract|loremipsum|klikniteovdje|clickhere|xxx)/;
const authorField = /^(?:imeiprezime|studentica|student|autor|mjestoidatum|potpis|usplitu)$/;

function hasText(text: string, part: string) {
  const name = normalize(text);
  if (!/\p{L}/u.test(text) || instructions.test(name) || formFooter.test(name) || /_{3}|\[XX\]/i.test(text)) return false;
  if (part.startsWith('card-')) {
    if (/^(?:sveucilisteusplitu|umjetnickaakademija|universityofsplit|theartsacademy|department|studyprogram|odjel|odsjek|naslov|thesistitle|imeiprezime|studentsname)/.test(name)) return false;
    // Bez posebne oznake sažetka tražimo trag rečenice, kako se podaci
    // autora i naslov s kartice ne bi priznali kao odlomak sažetka.
    return /[.!?…)\]»”"’]$/u.test(text);
  }
  return !authorField.test(name);
}

interface ProjectMedia {
  targets: ReadonlyMap<string, string>;
  files: ReadonlySet<string>;
}

// Vizualni prilog može biti jedini sadržaj projektnog dijela. Veza bez datoteke
// u paketu nije prilog. Ne otvaramo cilj veze niti učitavamo sliku u memoriju.
function hasProjectMedia(p: SectionParagraph, media?: ProjectMedia) {
  return media && p.imgRefs?.some(({ relId }) => {
    const target = media.targets.get(relId);
    if (!target || !/^(?:\/?word\/)?media\/[^/]+$/i.test(target)) return false;
    return media.files.has(target.startsWith('media/') ? 'word/' + target : target.replace(/^\//, ''));
  });
}

function populatedParts(paragraphs: readonly SectionParagraph[], excluded: ReadonlySet<number>, media?: ProjectMedia) {
  const found = new Set<string>();
  let pending = '';
  let pendingLevel = 0;
  for (const p of paragraphs) {
    if (excluded.has(p.index)) {
      pending = '';
      continue;
    }
    const text = (p.runs?.some(r => r.hidden)
      ? p.runs.filter(r => !r.hidden).map(r => r.text).join('') : p.text).trim();
    if (!text) {
      if (pending === 'project' && hasProjectMedia(p, media)) {
        found.add(pending);
        pending = '';
      }
      continue;
    }
    const separator = text.search(/:|\s+[\u2013\u2014-]\s+/u);
    const title = sectionName(separator < 0 ? text : text.slice(0, separator));
    if (!pending.startsWith('card-') && (title === 'sveucilisteusplitu' || title.startsWith('umjetnickaakademija'))) {
      found.add('cover');
      pending = '';
      continue;
    }
    const part = labels.get(title);
    if ((title === 'projekt' && separator >= 0 && !p.headingLevel && !isHeadingStyleId(p.styleId ?? undefined))
        || (pending && !part && (formFooter.test(normalize(text)) || (!pending.startsWith('card-') && authorField.test(title))))) {
      pending = '';
      continue;
    }
    if (part) {
      pending = part;
      pendingLevel = p.headingLevel ?? 0;
      if (separator >= 0 && !['theory', 'project', 'refs'].includes(part)) {
        const inline = text.slice(separator).replace(/^[\s:\u2013\u2014-]+/u, '');
        if (inline) {
          if (hasText(inline, part)) found.add(part);
          pending = '';
        }
      }
      continue;
    }
    if (boundary.has(title) || isHeadingStyleId(p.styleId ?? undefined) || p.headingLevel) {
      const subsection = (pending === 'project' || pending === 'theory') && pendingLevel > 0 && (p.headingLevel ?? 0) > pendingLevel;
      if (boundary.has(title) || !(subsection || pending.startsWith('card-'))) pending = '';
      continue;
    }
    if (pending && hasText(text, pending)) {
      found.add(pending);
      pending = '';
    } else if (!pending.startsWith('card-')) {
      pending = '';
    }
  }
  return found;
}

function sectionEvidence(id: string, paragraphs: readonly SectionParagraph[], excluded: ReadonlySet<number>, contents: boolean, media?: ProjectMedia) {
  const result = new Map<string, boolean>();
  const missing = new Map<string, string>();
  const umas = id === 'umas-zavrsni' || id === 'umas-diplomski';
  const par = id === 'par-zavrsni' || id === 'par-diplomski';
  if (!umas && !par && id !== 'dizajn-diplomski') return { result, missing };
  const found = populatedParts(paragraphs, excluded, media);
  if (par) result.set('declaration', found.has('declaration'));
  if (umas) {
    result.set('naslovnica', found.has('cover'));
    result.set('izjava-cestitost', found.has('declaration'));
    const pair = (key: string, label: string, hr: boolean, en: boolean) => {
      result.set(key, hr && en);
      if (!hr || !en) {
        const lang = hr ? 'engleskom' : en ? 'hrvatskom' : 'hrvatskom i engleskom';
        missing.set(key, label + ' na ' + lang + ' jeziku');
      }
    };
    pair('sazetak', 'Sažetak', found.has('hr') || found.has('card-hr'), found.has('en') || found.has('card-en'));
    pair('kljucne-rijeci', 'Ključne riječi', found.has('keywords-hr'), found.has('keywords-en'));
    result.set('literatura', found.has('refs'));
    result.set('sadrzaj', contents);
  }
  if (id === 'dizajn-diplomski') {
    result.set('istrazivacko-teorijski', found.has('theory'));
    result.set('projektni', found.has('project'));
  }
  return { result, missing };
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
  profileId = '',
  projectMedia?: ProjectMedia,
) {
  const toc = tocEntryParagraphIndices(paragraphs, () => '');
  for (const i of fieldEntries(body)) toc.add(i);
  // Dva ili vise uzastopnih kandidata u sadrzaju pokrivaju i tabulatore
  // pretvorene u razmake. Izolirani broj u naslovu nije dovoljan.
  const entries: SectionParagraph[] = tocEntryParagraphs(paragraphs);
  for (const [i, p] of entries.entries()) {
    if (entries[i - 1]?.index === p.index - 1 || entries[i + 1]?.index === p.index + 1) toc.add(p.index);
  }
  const candidates = paragraphs.filter(p => {
    const eligible = !toc.has(p.index) && !MANUAL_PAGE.test(p.text) && !TOC_STYLE.test(normalize(p.styleId)) && !TOC_STYLE.test(normalize(p.styleName));
    if (!eligible) toc.add(p.index);
    return eligible;
  }).map(p => ({ p, name: sectionName(p.text) }));
  const evidence = sectionEvidence(profileId, paragraphs, toc, hasContents || entries.length > 0, projectMedia);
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
    if (entry.key && evidence.result.has(entry.key)) {
      return { label: evidence.missing.get(entry.key) ?? entry.label, found: evidence.result.get(entry.key) === true };
    }
    if (entry.key === 'toc' || entry.key === 'sadrzaj') {
      return { label: entry.label, found: hasContents || candidates.some(({ name }) => aliases[i].includes(name)) };
    }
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
