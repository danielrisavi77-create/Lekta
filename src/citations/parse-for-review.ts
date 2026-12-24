/**
 * Prepoznavanje zalijepljene reference za alat "Cijela literatura".
 *
 * `parseReference` cita i analizator, pa njegova polja ostaju kakva jesu. Alatu treba vise: sve sto
 * se iz teksta moze sigurno izvuci (datum pristupa, svi brojevi Narodnih novina, vrsta rada) i popis
 * dijelova koje parser NIJE rasporedio, da korisniku nista ne nestane bez vidljive poruke.
 */
import type { CitationInput } from '../tools/citation';
import { parseReference, type BulkStyle, type ParsedReference } from './parse-reference';
import { WORK_KINDS } from './spec-render';

export interface ReviewReference extends ParsedReference {
  /** Dijelovi izvornog zapisa kojih nema ni u jednom polju. */
  unparsed: string[];
}

const DATE = String.raw`(?:\d{1,2}\.\s*(?:\d{1,2}\.|\p{L}+\.?)\s*(?:19|20)\d{2}\.?(?:\s*(?:godine|god\.|g\.))?|(?:19|20)\d{2}-\d{2}-\d{2}|\p{L}+ \d{1,2}, (?:19|20)\d{2}|\d{1,2} \p{L}+ (?:19|20)\d{2})`;
const ACCESS_RE = new RegExp(
  String.raw`[(\[]?\s*(?:datum\s+pristupa|pristupljeno|pristup|zadnji\s+pristup|posjećeno|preuzeto|citirano|accessed(?:\s+on)?|retrieved(?:\s+on)?|cited)\s*:?\s*(?:dana\s+)?(${DATE})\s*(?:,?\s*(?:from|sa?)\s*:?\s*(?=https?:|www\.|$))?[)\]]?`, 'iu');
const GAZETTE_RE = /^(.+?)[.,(]{0,3}\s?(?:narodne novine|\bnn\b)\.?\s*[:,]?\s*(?:br(?:oj|\.)?\s*)?(\d+\/\d+(?:\s*(?:,|;|\bi\b)\s*(?:br\.\s*)?\d+\/\d+)*)/i;

const KIND = String.raw`(?:neobjavljen\p{L}*\s+)?(?:(?:zavr[sš]ni|diplomski|specijalisti[cč]ki|magistarski|doktorski)\s+rad|doktorska\s+disertacija)`;
const KIND_ANYWHERE = new RegExp(String.raw`[(\[]?(?<!\p{L})${KIND}(?!\p{L})[)\]]?`, 'giu');
// U naslovu samo kao dodatak na kraju: "Kako napisati diplomski rad" je naslov, ne oznaka.
const KIND_AT_TITLE_END = new RegExp(String.raw`(?:\s*[(\[]\s*${KIND}\s*[)\]]|[.,;:]\s*${KIND})\s*$`, 'iu');

// Rijeci koje samo povezuju dijelove reference; same po sebi ne nose podatak.
const GLUE = new Set((
  'i and et al sur u in iz str p pp vol no br broj god godine ur urednik urednici ed eds nn narodne novine '
  + 'doi https http www org dostupno na preuzeto s sa retrieved from available at online internet url '
  + 'pristupljeno accessed neobjavljen neobjavljena neobjavljeni rad'
).split(' '));

const words = (text: string) => [...text.matchAll(/[\p{L}\p{N}]+/gu)];

function leftovers(raw: string, fields: Partial<CitationInput>): string[] {
  const known = new Set(Object.values(fields).flatMap((v) => words(String(v)).map((m) => m[0].toLowerCase())));
  // Zbijeni inicijali ("Horvat AB") u polju stoje razmaknuti ("Horvat, A. B.").
  const spread = (word: string) => /^\p{Lu}{2,3}$/u.test(word) && [...word.toLowerCase()].every((c) => known.has(c));
  const text = raw.replace(/https?:\/\/\S+/g, (url) => (fields.url || fields.doi ? ' '.repeat(url.length) : url));
  const out: string[] = [];
  let start = -1;
  let end = -1;
  const flush = () => {
    if (start < 0) return;
    const part = text.slice(start, end);
    if (/\d|\p{L}{2}/u.test(part)) out.push(part);
    start = -1;
  };
  for (const m of words(text)) {
    const word = m[0].toLowerCase();
    if (known.has(word) || GLUE.has(word) || spread(m[0])) { flush(); continue; }
    if (start < 0) start = m.index;
    end = m.index + m[0].length;
  }
  flush();
  return out;
}

export function parseForReview(raw: string, style: BulkStyle = 'auto'): ReviewReference {
  const original = (raw || '').replace(/\s+/g, ' ').trim();
  const access = original.match(ACCESS_RE);
  // Datum pristupa ide van PRIJE parsiranja, inace njegova godina moze postati godina izdanja.
  const rest = access ? original.replace(access[0], ' ').replace(/\s+/g, ' ').replace(/\s+([.,;])/g, '$1').trim() : original;
  const parsed = parseReference(rest, style);
  const fields = { ...parsed.fields };
  if (access) fields.accessed = access[1].trim();

  if (parsed.type === 'propis') {
    const gazette = rest.match(GAZETTE_RE);
    if (gazette) {
      fields.title = gazette[1].replace(/^\s*(?:\[\d+\]|\d+[.)])\s+/, '').replace(/\(\d{4}[a-z]?\)\.?/g, '').replace(/[.,(\s]+$/, '').trim();
      fields.container = 'Narodne novine';
      fields.issue = gazette[2];
      delete fields.authors;
    }
  }
  if (parsed.type === 'zavrsni') {
    const low = rest.toLowerCase().replace('zavrsni', 'završni').replace('specijalisticki', 'specijalistički');
    const kind = WORK_KINDS.find((k) => low.includes(k));
    if (kind) fields.workKind = kind;
    // Vrsta rada ima svoje polje; ostavljena i u ustanovi ili naslovu ispisala bi se dvaput.
    for (const key of ['institution', 'publisher', 'place', 'container'] as const) {
      const value = (fields[key] ?? '').replace(KIND_ANYWHERE, ' ').replace(/\s+([.,;:])/g, '$1').replace(/^[\s.,;:]+|[\s.,;:]+$/g, '').replace(/([.,;:])(?:\s*[.,;:])+/g, '$1').replace(/\s+/g, ' ');
      if (value) fields[key] = value; else delete fields[key];
    }
    if (fields.title) fields.title = fields.title.replace(KIND_AT_TITLE_END, '').trim() || fields.title;
  }
  const body = rest.replace(/^\s*(?:\[\d+\]|\(\d+\)|\d+[.)])\s*/, '');
  return { ...parsed, fields, unparsed: leftovers(body.replace(/zavrsni/gi, 'završni'), fields) };
}
