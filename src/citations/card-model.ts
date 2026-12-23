/**
 * Zajednicka pravila obrasca za citat.html i staticke stranice /alati/citati (bez DOM-a):
 * koja se polja prikazuju, sto pise ispod citata i kojim redom ide popis literature.
 */
import { FIELD_NAMES, parseAuthors, SOURCE_TYPE_FIELDS, type CitationInput, type CitationResult, type SourceType } from '../tools/citation';
import { specFields, type CitationSpec } from './citation-spec';

/** Polja za vrstu izvora, uz ona koja odabrani stil obvezno ispisuje i ona koja vec imaju vrijednost
 *  (uvezeni ili prepoznati podatak se nikad ne skriva samo zato sto ga vrsta izvora inace nema). */
export function visibleFields(type: SourceType, spec?: CitationSpec | null, values?: Partial<CitationInput>): Array<keyof CitationInput> {
  const base = (SOURCE_TYPE_FIELDS[type] ?? SOURCE_TYPE_FIELDS.knjiga).map((f) => f.key as keyof CitationInput)
    .filter((key) => !(key === 'accessed' && spec?.accessDate === false));
  const filled = (Object.keys(FIELD_NAMES) as Array<keyof CitationInput>)
    .filter((key) => String(values?.[key] ?? '').trim() !== '');
  return [...new Set([...base, ...(spec ? specFields(spec, type) : []), ...filled])];
}

/** Poruka ispod citata: nikad "sve je uneseno" ako stil nesto ne ispisuje ili autora nema. */
export function resultHint(result: CitationResult): { text: string; complete: boolean } {
  const parts: string[] = [];
  if (result.missing.length) {
    parts.push(`Nacrt citata. Provjeri podatke. Preporučeno dodati: ${result.missing.join(', ')}.`);
  }
  parts.push(...result.notes);
  return parts.length
    ? { text: parts.join(' '), complete: false }
    : { text: 'Unesena su sva preporučena polja.', complete: true };
}

const hr = new Intl.Collator('hr', { numeric: true });

type SortItem = Partial<CitationInput> & Pick<CitationResult, 'sortAs'>;

/** Abecedni red literature: prezime (ili ono sto je ispisano umjesto autora), ime (redom po autorima), godina od starije, pa naslov. */
export function compareReferences(a: SortItem, b: SortItem): number {
  const people = (inp: SortItem) => {
    const list = parseAuthors(inp.authors);
    return (list.length ? list.flatMap((p) => [p.last, p.first]) : [inp.sortAs ?? inp.title ?? '', '']).map((x) => x.toLocaleLowerCase('hr-HR'));
  };
  const left = people(a);
  const right = people(b);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const order = hr.compare(left[i], right[i]);
    if (order) return order;
  }
  const year = (inp: Partial<CitationInput>) => (inp.year ?? '').trim() || '\uFFFF'; // bez godine na kraj
  return left.length - right.length || hr.compare(year(a), year(b)) || hr.compare(a.title ?? '', b.title ?? '');
}
