// L10: izvor koji se prvi put navodi tek u zakljucku. Jezgra zna samo gradu rada i popis navoda (`CoreDoc.citations`);
// tko je koji izvor, odlucuje citac navoda. Zakljucak koji nije sigurno nadjen ili malo procitanih navoda znaci sutnju.
import type { CoreBlock, CoreDoc, CoreFinding } from './types.ts';
import { normalizedWithoutLeadingNumber } from './text.ts';

/** Zakljucak rada. "Rasprava i zakljucak" nije ovdje: rasprava smije i treba navoditi izvore. */
const CONCLUSION = /^(?:umjesto zakljucka|zakljuc(?:ak|ci)(?: (?:rada|i (?:preporuk[ea]|prijedlo(?:zi|g)|smjernice)(?: \p{L}+){0,5}))?|zakljucn[aeio] (?:razmatranj[ae]|napomen[ae]|rijec|misli|dio)|zavrsna razmatranja)$/u;
/** Ono sto slijedi iza zakljucka i kad naslov nema Wordov stil. */
const AFTER = /^(?:literatura|popis|bibliografija|izvor|reference|prilo[gz]|dodat|dodac|privit|sazetak|summary|abstract|zivotopis|izjava|zahvala|kljucne rijeci|keywords)/;
const SHORT = 60;
/** S manje procitanih izvora prije zakljucka nije sigurno da citac uopce cita nacin navodjenja ovog rada. */
const MIN_EARLIER = 2;

type Conclusion = { readonly start: number; readonly end: number };

const isTitle = (b: CoreBlock): boolean => b.kind === 'heading' || (b.kind === 'paragraph' && b.text.trim().length <= SHORT && !/[.,:;!?]$/.test(b.text.trim()));

/** Raspon indeksa blokova zakljucka (oba ukljucena), ili `null` kad ih je vise ili nijedan. */
export function conclusionOf(doc: CoreDoc): Conclusion | null {
  const blocks = doc.blocks.filter((b) => b.text.trim());
  const named = blocks.flatMap((b, at) => (isTitle(b) && CONCLUSION.test(normalizedWithoutLeadingNumber(b.text)) ? [at] : []));
  const styled = named.filter((at) => (blocks[at] as CoreBlock).kind === 'heading');
  // Bez stila je i redak rucno pisanog sadrzaja; naslov je tek onaj iza kojeg slijedi tekst.
  const found = styled.length > 0 ? styled : named.filter((at) => (blocks[at + 1]?.text.length ?? 0) > 90);
  const at = found[0];
  if (at === undefined || found.length > 1) return null;
  const title = blocks[at] as CoreBlock;
  let end = at;
  while (end + 1 < blocks.length) {
    const next = blocks[end + 1] as CoreBlock;
    if (next.kind === 'heading' && (title.kind !== 'heading' || (next.level ?? 1) <= (title.level ?? 1))) break;
    if (isTitle(next) && AFTER.test(normalizedWithoutLeadingNumber(next.text))) break;
    end += 1;
  }
  return end > at ? { start: title.index, end: (blocks[end] as CoreBlock).index } : null;
}

/** Nalaz `conclusion-new-source` po izvoru koji se navodi samo u zakljucku. */
export function checkConclusion(doc: CoreDoc): CoreFinding[] {
  const citations = doc.citations ?? [];
  const part = citations.length > 0 ? conclusionOf(doc) : null;
  if (!part) return [];
  const earlier = new Set(citations.filter((c) => c.block < part.start).map((c) => c.sourceId));
  const fresh = new Map<string, number>();
  for (const c of citations) {
    if (c.block < part.start || c.block > part.end || earlier.has(c.sourceId)) continue;
    fresh.set(c.sourceId, Math.min(c.block, fresh.get(c.sourceId) ?? c.block));
  }
  if (earlier.size < MIN_EARLIER || fresh.size > earlier.size) return [];
  const label = new Map((doc.sources ?? []).map((s) => [s.id, s.label]));
  return [...fresh].map(([id, block]): CoreFinding => ({ area: 'references', id: 'conclusion-new-source', status: 'info', values: { source: label.get(id) ?? id }, block }))
    .sort((a, b) => (a.block ?? 0) - (b.block ?? 0));
}
