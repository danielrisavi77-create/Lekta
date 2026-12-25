/**
 * L10: koji se izvor gdje navodi, za provjeru zakljucka (src/core/conclusion.ts). Identitet izvora je zapis u popisu
 * literature, a navode citaju postojeci citaci: autor-godina, brojcani i pravni. Navod koji se ne moze vezati uz
 * tocno jedan zapis nije dokaz novog izvora. Spomen autora bez citatnice (u tekstu, fusnoti ili ispod slike) takodjer
 * znaci da izvor nije nov. Nacin navodjenja koji Lekta ne cita daje `null`, a provjera tada suti.
 */
import { conclusionOf, type CoreCitation, type CoreDoc, type CoreSource } from '../core/index.ts';
import { croatianSurnameStems } from './author-year.ts';
import { classifyLegalBibliographyEntry, legalBibliographyMatch, legalCitationFingerprint } from './legal-citation.ts';
import { extractNumericCitations, referenceNumbers } from './numeric-citations.ts';

type Citation = { author: string; year: string; p: number };
type Reference = { text: string; author?: string; year?: string; p: number; ps?: number[] };
type Note = { id: number; type: string; text: string; anchorId: number | null };

export interface SourceUseInput {
  doc: CoreDoc;
  /** Odlomci do popisa literature i svi odlomci rada. */
  body: ReadonlyArray<{ text: string }>;
  paragraphs: ReadonlyArray<{ text: string; pProps?: { numId?: string | null; numIlvl?: number | null } | null }>;
  refs: readonly Reference[];
  mode: 'author-year' | 'numeric' | 'legal-notes';
  citations: readonly Citation[];
  matches: (citation: Citation, reference: Reference) => boolean;
  footnotes: ReadonlyArray<{ id: number; text: string }>;
  /** Broj fusnote i odlomci u kojima stoji njezina oznaka. */
  noteParagraphs: ReadonlyMap<number, number[]>;
  legalNotes?: readonly Note[];
}

const LEGAL_WORKS = new Set(['book', 'article', 'chapter', 'commentary']);
/** Toliko novih izvora u jednom zakljucku znaci da raniji navodi nisu procitani. */
const MAX_SUSPECTS = 20;
const SMALL_WORDS = new Set(['za', 'i', 'u', 'na', 'o', 'of', 'and', 'the', 'for']);

const words = (text: string): string[] => text.match(/\p{L}[\p{L}'’-]*/gu) ?? [];

/** Imenuje li tekst nositelja zapisa: prezime u bilo kojem padezu, puni naziv ustanove ili njezina kratica. */
function namesHolder(tokens: ReadonlySet<string>, author: string, acronyms: readonly string[] = []): boolean {
  const own = words(author.split(',')[0] ?? '');
  if (!own.length) return false;
  const has = (word: string): boolean => {
    const low = word.toLowerCase();
    const stem = low.length > 4 ? low.replace(/[aeiou]$/u, '') : low;
    for (const t of tokens) {
      if (!/^\p{Lu}/u.test(t) && own.length === 1) continue;
      const seen = t.toLowerCase();
      // "Svjetska banka" i "Svjetskoj banci".
      if (/[kgh]$/u.test(stem) && seen === `${stem.slice(0, -1)}${({ k: 'c', g: 'z', h: 's' } as Record<string, string>)[stem.slice(-1)]}i`) return true;
      if (seen === low || croatianSurnameStems(seen).includes(low) || (stem.length >= 4 && seen.startsWith(stem) && seen.length <= low.length + 4)) return true;
    }
    return false;
  };
  if (own.length === 1 || author.includes(',')) return has(own[0] as string);
  const long = own.filter((w) => w.length >= 4);
  const initials = (list: readonly string[]) => list.map((w) => w.charAt(0).toUpperCase()).join('');
  return (long.length > 0 && long.every(has)) || [...acronyms, initials(own), initials(own.filter((w) => !SMALL_WORDS.has(w.toLowerCase())))].some((a) => a.length >= 2 && tokens.has(a));
}

function references(input: SourceUseInput): Array<{ author: string; year: string; label: string; acronyms: string[] }> {
  return input.refs.map((r) => {
    const legal = input.mode === 'legal-notes' ? legalCitationFingerprint(r.text, classifyLegalBibliographyEntry(r.text)) : null;
    // Naziv ustanove ide cijel; `author` ga reze na vezniku ("Ministarstvo znanosti i obrazovanja").
    const whole = /^\s*([^(),.;]{3,90}?)\s*\((?:18|19|20)\d{2}[a-z]?\)/u.exec(r.text)?.[1];
    const author = String(legal?.author || whole || r.author || '').replace(/[\s.,;:]+$/u, '');
    const year = String(legal?.year || r.year || '');
    // Kratica koju zapis sam navodi ("Zagreb: AZOO") vrijedi samo ako pocinje kao naziv ustanove.
    const acronyms = (r.text.match(/(?<!\p{L})\p{Lu}{3,8}(?!\p{L})/gu) ?? []).filter((a) => a.charAt(0) === author.charAt(0).toUpperCase());
    return { author, year, acronyms, label: `${author.slice(0, 60)}${year ? ` ${year}` : ''}`.trim() };
  });
}

/** Navodi vezani uz zapise literature, ili `null` kad se nacin navodjenja ne cita pouzdano. */
function resolved(input: SourceUseInput, start: number): CoreCitation[] | null {
  const { refs } = input;
  const at = (block: number, hits: number[]): CoreCitation[] => (block >= start && hits.length !== 1 ? [] : hits.map((i) => ({ block, sourceId: String(i) })));
  if (input.mode === 'legal-notes') {
    const byId = new Map((input.legalNotes ?? []).map((n) => [n.id, n]));
    return (input.legalNotes ?? []).flatMap((n) => {
      const source = (n.anchorId === null ? undefined : byId.get(n.anchorId)) ?? n;
      const block = input.noteParagraphs.get(n.id)?.[0];
      if (block === undefined || !LEGAL_WORKS.has(source.type)) return [];
      const fingerprint = legalCitationFingerprint(source.text, source.type);
      if (!fingerprint.author || !fingerprint.year) return [];
      return at(block, refs.flatMap((r, i) => (legalBibliographyMatch({ fingerprint }, r) ? [i] : [])));
    });
  }
  if (input.mode === 'author-year') return input.citations.flatMap((c) => at(c.p, refs.flatMap((r, i) => (input.matches(c, r) ? [i] : []))));
  const { brojevi } = referenceNumbers(refs, input.paragraphs);
  const numeric = extractNumericCitations(input.body);
  // Raspon preko dviju zagrada ("[2]-[4]") citac ne cita, pa se ne zna sto je vec navedeno.
  if (!brojevi || input.body.some((b) => /\]\s?[-\u2013]\s?\[/.test(b.text)) || numeric.some((c) => c.siguran && c.broj > refs.length)) return null;
  return numeric.flatMap((c) => (c.broj > refs.length || (c.p >= start && !c.siguran) ? [] : [{ block: c.p, sourceId: String(brojevi.indexOf(c.broj)) }]));
}

export function sourceUse(input: SourceUseInput): Pick<CoreDoc, 'citations' | 'sources'> | null {
  const part = input.refs.length ? conclusionOf(input.doc) : null;
  const found = part && resolved(input, part.start);
  if (!part || !found) return null;
  const earlier = new Set(found.filter((c) => c.block < part.start).map((c) => c.sourceId));
  const suspects = [...new Set(found.filter((c) => c.block >= part.start && c.block <= part.end && !earlier.has(c.sourceId)).map((c) => c.sourceId))];
  if (!suspects.length || suspects.length > MAX_SUSPECTS) return null;
  const refs = references(input);
  // Pravne op. cit. i ibid. vec je razrijesio citac. Fusnota bez mjesta u tijelu racuna se kao ranija.
  const legal = new Map((input.legalNotes ?? []).map((n) => [n.id, n.type]));
  const inside = (id: number): boolean => (input.noteParagraphs.get(id) ?? []).some((p) => p >= part.start);
  const text = (value: string, authors: readonly string[] | null) => ({
    tokens: new Set(words(value)), authors: authors?.map((a) => new Set(words(a))) ?? null, years: value.match(/(?<!\d)(?:18|19|20)\d{2}(?:[a-z](?!\p{L}))?(?!\d)/gu) ?? [],
  });
  const cited = new Map<number, string[]>();
  for (const c of input.mode === 'author-year' ? input.citations : []) cited.set(c.p, [...(cited.get(c.p) ?? []), c.author]);
  const texts = [
    ...input.doc.blocks.filter((b) => b.index < part.start).map((b) => text(b.text, cited.get(b.index) ?? [])),
    ...input.footnotes.filter((f) => !inside(f.id) && !['opcit', 'ibid'].includes(legal.get(f.id) ?? '')).map((f) => text(f.text, null)),
  ];
  const fresh = suspects.filter((id) => {
    const ref = refs[Number(id)];
    if (!ref?.author) return false;
    const sameYear = (y: string) => y === ref.year || y === ref.year.slice(0, 4) || y.slice(0, 4) === ref.year;
    // Ime uz ovu godinu ili bez citatnice istog imena spominje ovaj izvor; ime uz drugu godinu drugi je rad istog autora.
    const other = (t: (typeof texts)[number]) => (t.authors ? t.authors.some((a) => namesHolder(a, ref.author, ref.acronyms)) : t.years.length > 0);
    return !texts.some((t) => (t.years.some(sameYear) || !other(t)) && namesHolder(t.tokens, ref.author, ref.acronyms));
  });
  return {
    citations: found.filter((c) => c.block < part.start || fresh.includes(c.sourceId)),
    sources: fresh.map((id): CoreSource => ({ id, label: refs[Number(id)]?.label || id })),
  };
}
