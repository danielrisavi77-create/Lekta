import { extractCitations, extractReferences, bezVlastitogAutora, PONOVLJEN_AUTOR } from '../citations/author-year.ts';
import { parseReference } from '../citations/parse-reference.ts';
import { godinaIzvanPristupa, nosiDatumPristupa } from '../citations/zapis-datumi.ts';
import type { CitationInput } from '../tools/citation.ts';
import { normalize } from '../utils/helpers.ts';
import { broj, oblik } from '../scoring/broj.ts';

export type BibliographyConfidence = 'high' | 'medium' | 'low';

export interface BibliographyEntry {
  id: string;
  paragraphIndices: number[];
  anchorFingerprint: string;
  rawText: string;
  /**
   * Kljuc po kojem provjera "Abecedni poredak literature" (analyze-docx) SUDI: prvi autor iz
   * `extractReferences`, malim slovima, prazan kad zapis nema autora. Popravak MORA sortirati po istom
   * kljucu, inace fixer upise redoslijed koji provjera odmah proglasi neabecednim. Izmjereno 2026-09-05
   * na `local-36-diplomski`: fixer je sortirao po cijelom nizu (`fields.authors || rawText`), gdje `hr`
   * kolacija zanemaruje zarez, pa je "United Nations General Assembly, ..." otisao ispred
   * "United Nations, ...", a provjera (koja gleda samo "United Nations") pala je iz pass u warn.
   */
  sortKey?: string;
  fields: Partial<CitationInput>;
  sourceType: CitationInput['type'];
  confidence: BibliographyConfidence;
  exactKey: string;
  authorYearKey?: string;
  cited: boolean;
  evidence: string[];
  flags: string[];
}

export interface BibliographyStructure {
  startParagraphIndex: number | null;
  endParagraphIndex: number | null;
  entries: BibliographyEntry[];
  duplicateGroups: string[][];
  authorYearGroups: Array<{ authorYearKey: string; entryIds: string[]; suffixes: string[] }>;
  alphabetical: { expected: boolean; order: string[] };
  missingFromBibliography: Array<{ author: string; year: string; paragraphIndex: number }>;
  uncitedEntryIds: string[];
  incompleteEntryIds: string[];
  warnings: string[];
  safeActions: string[];
  confirmationActions: string[];
  summary: { total: number; highConfidence: number; review: number; duplicates: number; uncited: number };
}

function hash(value: string): string {
  let h = 2166136261;
  for (const ch of value) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function bibliographyAnchorFingerprint(paragraphIndices: number[], text: string): string {
  return `biblio-${hash(`${paragraphIndices.join(',')}|${normalize(text)}`)}`;
}

/**
 * Z36: konstantna polja predloska zapisa literature koji popravak umece kad korisnik ne upise zapis
 * (`citation-bibliography-sync-fixer`). Jedno mjesto za fixer i analizu: zapis koji jos nosi ijedno
 * od ovih polja je nepopunjen predlozak, a ne potpun izvor, pa ga provjera potpunosti oznacava.
 */
export const ENTRY_TEMPLATE_FIELDS = { name: '[ime]', title: '[Naslov djela]', publisher: '[Mjesto: Izdavač]' } as const;

/** Z36: nosi li tekst zapisa ijedno nepopunjeno polje predloska. */
export function hasUnfilledTemplateField(text: string): boolean {
  return Object.values(ENTRY_TEMPLATE_FIELDS).some((field) => text.includes(field));
}

/**
 * Z36 krug 4: oznake "Prezime (godina)" nepopunjenih predlozaka, ali SAMO kad su predlosci jedini razlog
 * nepotpunosti. Ako ijedan nepotpun zapis nema polje predloska ili mu fali jos nesto (autor, godina,
 * duljina), vraca prazno: pad provjere potpunosti je tada stvaran i ploca ga prikazuje kao i prije.
 */
export function unfilledTemplateLabels(incomplete: ReadonlyArray<{ text: string; author?: string; year?: string }>): string[] {
  if (!incomplete.length || !incomplete.every((ref) => hasUnfilledTemplateField(ref.text) && !!ref.author && !!ref.year && ref.text.length >= 25)) return [];
  return [...new Set(incomplete.map((ref) => `${ref.text.split(',')[0].trim()} (${ref.year})`))];
}

function firstAuthor(fields: Partial<CitationInput>, fallback: string): string {
  const parsed = String(fields.authors || fallback).split(/[;\n]/)[0] || '';
  return normalize(parsed.split(',')[0] || parsed).trim();
}

function canonical(text: string): string {
  return normalize(text)
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, (url) => url.replace(/[.,;:]+$/, ''))
    .replace(/[.]+$/, '')
    .trim();
}

function citationMatches(author: string, year: string, citation: any): boolean {
  if (!author || !year || !citation?.author || !citation?.year) return false;
  if (String(citation.year).toLowerCase() !== String(year).toLowerCase()) return false;
  const left = normalize(author).split(/[,;]/)[0];
  const right = normalize(String(citation.author)).split(/[,;]/)[0];
  return !!left && (left === right || left.includes(right) || right.includes(left));
}

function confidence(fields: Partial<CitationInput>, rawText: string, noDate = ''): { value: BibliographyConfidence; evidence: string[]; flags: string[] } {
  const evidence: string[] = [];
  const flags: string[] = [];
  let score = 0;
  if (fields.authors) { score += 2; evidence.push('prepoznat autor'); } else flags.push('missing-author');
  // T91 (pregled R6): izricita oznaka bez godine ("(b.g.)", "(s. a.)", "(u tisku)") nije nedostajuca godina,
  // isti kriterij kao `isIncompleteReference` u autor-godina analizi.
  if (fields.year) { score += 2; evidence.push('prepoznata godina'); } else if (noDate) { score += 2; evidence.push(`oznaka bez godine ${noDate}`); } else flags.push('missing-year');
  if (fields.title) { score += 2; evidence.push('prepoznat naslov'); } else flags.push('missing-title');
  if (fields.doi || fields.url) { score += 1; evidence.push('prepoznat DOI ili URL'); }
  if (rawText.length > 25) score += 1;
  const value: BibliographyConfidence = score >= 6 ? 'high' : score >= 4 ? 'medium' : 'low';
  if (value !== 'high') flags.push('manual-review');
  return { value, evidence, flags };
}

export function analyzeBibliographyStructure(
  paragraphs: Array<{ index: number; text: string; headingLevel?: number | null }>,
  language: string = 'hr',
): BibliographyStructure {
  const refData = extractReferences(paragraphs, language);
  const citationParagraphs = refData.start > 0
    ? paragraphs.slice(0, Math.max(0, refData.start - 1))
    : paragraphs;
  // Izvornik posrednog navoda ("(Prvi, 1975, u: Drugi, 2019)") broji se samo kad ima vlastiti zapis; datumi se ovdje ne broje.
  const citations = extractCitations(citationParagraphs, { puniDatumi: true }).filter((citation) => !citation.datum ||
    (citation.izvornik && refData.entries.some((entry) => citationMatches(entry.author, entry.year, citation))));
  const entries: BibliographyEntry[] = [];
  const bezRazrijesenogAutora = new Set<string>();

  for (const reference of refData.entries) {
    /**
     * SVI odlomci koje zapis obuhvaca, ne samo prvi. Sidro nize hashira `rawText`, a on je spoj tih
     * odlomaka; do 2026-09-05 je uz spojeni tekst isao indeks SAMO prvog, pa fixer (koji cita jedan
     * odlomak) nije mogao potvrditi sidro ni nad netaknutim dokumentom. Fixer prima iskljucivo zapise s
     * jednim odlomkom (`paragraphIndices.length === 1`), a visodlomacne sucelje ne nudi za popravak,
     * jer bi prepisivanje samo prvog odlomka udvostrucilo ostatak.
     */
    const merged = Array.isArray((reference as { ps?: unknown }).ps) ? ((reference as { ps: unknown[] }).ps).map(Number) : [Number(reference.p)];
    const paragraphIndices = merged.filter((n) => Number.isInteger(n) && n > 0);
    const rawText = String(reference.text || '').trim();
    const parsed = parseReference(rawText, 'auto');
    const fields = parsed.fields || {};
    // "———. 2012" nosi autora prethodnog zapisa, a parser polja vidi samo crtice.
    const ponovljen = PONOVLJEN_AUTOR.test(rawText);
    const author = firstAuthor(ponovljen ? {} : fields, reference.author || '');
    const year = String(fields.year || godinaIzvanPristupa(rawText, reference.year)).toLowerCase();
    // Mrezni izvor s datumom pristupa, a bez datuma objave, potpun je oblik (isti kriterij kao `samoPristup`).
    const bezGodine = String((reference as { noDate?: unknown }).noDate || '') || (!year && /https?:\/\/|www\./i.test(rawText) && nosiDatumPristupa(rawText) ? '(samo datum pristupa)' : '');
    const quality = confidence(fields, rawText, bezGodine);
    // Zapis s crticama je isti samo uz isti cijeli zapis autora iznad; prezime nije dovoljno (Kos, Ana i Kos, Ivan).
    const glava = String((reference as { glava?: unknown }).glava || '');
    const key = canonical(glava ? `${glava} ${rawText}` : rawText);
    if (!glava && bezVlastitogAutora(rawText)) bezRazrijesenogAutora.add(`bibliography-${paragraphIndices[0]}`);
    entries.push({
      id: `bibliography-${paragraphIndices[0]}`,
      paragraphIndices,
      anchorFingerprint: bibliographyAnchorFingerprint(paragraphIndices, rawText),
      rawText,
      sortKey: String(reference.author || '').trim().toLowerCase(),
      fields,
      sourceType: parsed.type,
      confidence: quality.value,
      exactKey: key,
      ...(author && year ? { authorYearKey: `${author}|${year}` } : {}),
      cited: citations.some((citation) => citationMatches(author, year, citation)),
      evidence: [...quality.evidence, ...(parsed.lowConfidence ? ['parser označio zapis kao nesiguran'] : [])],
      flags: [...quality.flags, ...(parsed.type === 'propis' ? ['legal-source'] : []), ...(fields.url ? ['online-source'] : []), ...(hasUnfilledTemplateField(rawText) ? ['unfilled-template'] : [])],
    });
  }

  const grouped = new Map<string, BibliographyEntry[]>();
  for (const entry of entries) if (!bezRazrijesenogAutora.has(entry.id)) (grouped.get(entry.exactKey) ?? (grouped.set(entry.exactKey, []), grouped.get(entry.exactKey)!)).push(entry);
  const duplicateGroups = [...grouped.values()].filter((group) => group.length > 1).map((group) => group.map((entry) => entry.id));
  const authorYearMap = new Map<string, BibliographyEntry[]>();
  for (const entry of entries) if (entry.authorYearKey) (authorYearMap.get(entry.authorYearKey) ?? (authorYearMap.set(entry.authorYearKey, []), authorYearMap.get(entry.authorYearKey)!)).push(entry);
  const authorYearGroups = [...authorYearMap.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([authorYearKey, group]) => ({
      authorYearKey,
      entryIds: group.map((entry) => entry.id),
      suffixes: group.map((_entry, index) => String.fromCharCode(97 + index)),
    }));
  // Isti kljuc kao bodovana provjera (vidi `sortKey`); do 2026-09-05 su tri mjesta imala tri kljuca.
  const order = entries.map((entry) => entry.sortKey || canonical(entry.rawText));
  const sorted = [...order].sort((a, b) => a.localeCompare(b, language === 'en' ? 'en' : 'hr'));
  const alphabetical = { expected: order.every((value, index) => value === sorted[index]), order };
  const missingFromBibliography = citations
    .filter((citation) => !entries.some((entry) => (PONOVLJEN_AUTOR.test(entry.rawText)
      ? citationMatches(entry.sortKey ?? '', entry.authorYearKey?.split('|')[1] ?? '', citation)
      : citationMatches(firstAuthor(entry.fields, ''), String(entry.fields.year || ''), citation))))
    .map((citation) => ({ author: String(citation.author || ''), year: String(citation.year || ''), paragraphIndex: Number(citation.p || 0) }));
  const uncitedEntryIds = entries.filter((entry) => !entry.cited && !!entry.authorYearKey).map((entry) => entry.id);
  const incompleteEntryIds = entries.filter((entry) => entry.flags.some((flag) => ['missing-author', 'missing-year', 'missing-title', 'unfilled-template'].includes(flag))).map((entry) => entry.id);
  const warnings: string[] = [];
  if (!alphabetical.expected && entries.length > 1) warnings.push('Bibliografija nije abecedno poredana.');
  if (duplicateGroups.length) warnings.push(`${oblik(duplicateGroups.length, ['Pronađena je', 'Pronađene su', 'Pronađeno je'])} ${broj(duplicateGroups.length, ['grupa', 'grupe', 'grupa'])} potpuno identičnih duplikata.`);
  if (authorYearGroups.length) warnings.push(`${oblik(authorYearGroups.length, ['Pronađena je', 'Pronađene su', 'Pronađeno je'])} ${broj(authorYearGroups.length, ['grupa', 'grupe', 'grupa'])} istog autora i godine za moguće a/b/c oznake.`);
  if (missingFromBibliography.length) warnings.push(`${broj(missingFromBibliography.length, ['citatnica nema', 'citatnice nemaju', 'citatnica nema'])} sigurno podudaranje u bibliografiji.`);
  if (uncitedEntryIds.length) warnings.push(`${broj(uncitedEntryIds.length, ['bibliografski zapis nema', 'bibliografska zapisa nemaju', 'bibliografskih zapisa nema'])} pronađenu citatnicu.`);
  return {
    startParagraphIndex: refData.start >= 0 ? refData.start + 1 : null,
    endParagraphIndex: entries.length ? entries.at(-1)?.paragraphIndices.at(-1) ?? null : null,
    entries,
    duplicateGroups,
    authorYearGroups,
    alphabetical,
    missingFromBibliography,
    uncitedEntryIds,
    incompleteEntryIds,
    warnings,
    safeActions: [
      'sort-alphabetically', 'remove-exact-duplicates', 'hanging-indent', 'normalize-spacing',
      'normalize-doi', 'normalize-url', 'remove-url-terminal-punctuation',
    ],
    confirmationActions: ['merge-similar', 'enrich-metadata', 'add-missing-reference', 'remove-uncited', 'rewrite-style', 'author-order', 'author-year-suffixes'],
    summary: {
      total: entries.length,
      highConfidence: entries.filter((entry) => entry.confidence === 'high').length,
      review: entries.filter((entry) => entry.confidence !== 'high').length,
      duplicates: duplicateGroups.length,
      uncited: uncitedEntryIds.length,
    },
  };
}
