import { nonChapterRows } from './chapter-sequence';
import { extractReferences } from '../citations/author-year';
import { brokenTocRows, isMeasurementLine, isTypedFootnote } from '../repair/non-heading-lines';

/**
 * Kandidati za rucno oblikovan naslov (`structure.heading.word-styles`): numeriran kratak odlomak
 * bez Heading stila, izvan sadrzaja.
 *
 * T26: numerirana stavka literature ("1. Aston, E. (1991). ...") nije rucno oblikovan naslov.
 * Izmjereno 2026-09-27: 12 od 14 uskladjenih fixtura (docx-authored) gubilo je 2/4 boda iskljucivo
 * zbog takvih stavki. Iskljucuje se odlomak koji extractReferences svrstava u zapis literature I koji
 * sam izgleda kao zapis: godina uz zavrsnu tocku ili zagradu, ili poveznica. Samo clanstvo nije dovoljno
 * (Codex #184 F1, F2): numerirani podnaslov "1. Knjige" i naslov iza zalutalog odlomka "Literatura"
 * takoder postaju zapisi, a to su upravo rucno oblikovani naslovi koje ova provjera trazi.
 *
 * Vraca i `refData`, jer ga analiza dalje koristi za citate; granica literature je jedna za oba nalaza.
 */
export interface HeadingCandidateParagraph {
  text: string;
  index?: number;
  headingLevel?: number | null;
  styleName?: string | null;
  /** Mjesto u tablici; celija nije naslov. */
  cell?: unknown;
}

const YEAR_OR_NO_DATE = /\b(?:1[5-9]|20)\d{2}[a-z]?\b|\((?:b\.g\.|b\.d\.|n\.d\.|s\.a\.)\)/i;
const ENDS_LIKE_ENTRY = /[.)\]]\s*$/;
const HAS_LINK = /https?:\/\/|doi:|doi\.org/i;
/** Redak rucno pisanog sadrzaja ("1. Uvod ........ 3" ili tabulator i broj stranice) nije naslov. */
const TOC_LINE = /(?:\.{3,}|\u2026|\t)\s*(?:\d{1,4}|[ivxlc]+)\s*$/i;
const NUMBERED_SHORT = /^\d+(?:\.\d+)*\.?\s+[\p{Lu}]/u;

function looksLikeBibEntry(text: string): boolean {
  return YEAR_OR_NO_DATE.test(text) && (ENDS_LIKE_ENTRY.test(text) || HAS_LINK.test(text));
}

export function manualHeadingCandidates<P extends HeadingCandidateParagraph>(paragraphs: P[], language: string, kind?:string) {
  const excluded = nonChapterRows(paragraphs,kind);
  const refData = extractReferences(paragraphs, language);
  const bibEntryParagraphs = new Set<number>(
    refData.entries
      .flatMap((e: { ps: number[] }) => e.ps.map((n) => n - 1))
      .filter((i: number) => looksLikeBibEntry(String(paragraphs[i]?.text || ''))),
  );
  const tocRows = brokenTocRows(paragraphs);
  // A hand-typed contents list without page numbers is only evidence when
  // several distinct entries recur verbatim later in the body.
  const contents = paragraphs.findIndex(p => /^(sadržaj|contents)$/i.test(p.text.trim()));
  if (contents >= 0) {
    const list: number[] = [];
    for (let i=contents+1; i<paragraphs.length && i<=contents+200; i++) {
      const t=paragraphs[i].text.trim();
      if (!t) continue;
      if (!NUMBERED_SHORT.test(t) || paragraphs[i].headingLevel) break;
      list.push(i);
    }
    const last = list.at(-1) ?? contents;
    const later = new Set(paragraphs.slice(last+1).map(p=>p.text.trim()));
    const repeated = list.filter(i=>later.has(paragraphs[i].text.trim()));
    if (new Set(repeated.map(i=>paragraphs[i].text.trim())).size >= 3)
      for (const i of repeated) tocRows.add(i);
  }
  // Broj pitanja u upitniku nije broj poglavlja. Zadrži hijerarhijske naslove.
  let questionnaire = false;
  const questions = new Set<number>();
  paragraphs.forEach((p,i) => {
    const t = p.text.trim();
    if (TOC_LINE.test(t) || tocRows.has(i)) return;
    if (/^(?:prilog|privitak|appendix)\s+[\dA-Z]+[.:-]?\s+/i.test(t) || p.headingLevel === 1)
      questionnaire = /\b(?:upitnik|anketa|questionnaire|survey)\b/i.test(t);
    const numberedQuestion = /^\d+[.)]\s+.+\?$/;
    const adjacent = [paragraphs[i-1], paragraphs[i+1]].some(q => q && numberedQuestion.test(q.text.trim()));
    if (/^\d+[.)]\s+/.test(t) && (questionnaire || (numberedQuestion.test(t) && adjacent))) questions.add(i);
  });
  const candidates = paragraphs.filter((p, i) => !excluded.has(p.index ?? i+1) && !bibEntryParagraphs.has(i) && !p.headingLevel
    && !/^\d+\.\s+.+,\s*(?:Narodne novine|NN)(?:\s*[-–]\s*Međunarodni ugovori)?[ ,]+(?:br\.\s*)?\d+\/\d{2,4}\b/i.test(p.text)
    && !p.cell && !questions.has(i) && !tocRows.has(i) && !isMeasurementLine(p.text) && !isTypedFootnote(p.text)
    && !/^toc/i.test(p.styleName || '') && !/sadrzaj|contents/i.test(p.styleName || '')
    && !TOC_LINE.test(p.text) && NUMBERED_SHORT.test(p.text) && p.text.length < 140);
  return { candidates, refData };
}
