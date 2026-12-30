/** Tumacenje naziva obveznih dijelova iz profila: upute ih opisuju rijecima koje u radu nisu naslov. */
import { normalize } from '../utils/helpers.ts';

import { referenceTitles } from './basic-section-variants';

/** Opis stranice ili cjeline ("Naslovna stranica", "Glavni dio"): student ga ne pise kao naslov. */
const DESCRIPTION = /^(?:(?:druga(?:ili)?|unutarnj[ae]|unutrasnj[ae])*naslovn(?:a|ic[au])|koric[ae]|po[dt]koric[ae]|titelblatt$|(?:glavni|sredisnji)dio(?:rada)?$|tekstrada$|hauptteil$)/;
const withoutNote = (text: string): string => normalize(text.replace(/\([^)]*\)/g, ' '));
const isDescription = (text: string): boolean => DESCRIPTION.test(withoutNote(text));

/** Dio bez ijednog mjerljivog naziva: smije se pronaci, ali izostanak naslova nije nalaz. */
export const isDescriptiveSection = (label: string, terms: readonly string[]): boolean =>
  isDescription(label) || (terms.length > 0 && terms.every(isDescription));

const REFERENCES = ['literatura', 'popisliterature', ...referenceTitles];
/** Isti dio pod drugim cijelim naslovom; "Literatura i film" zato nije popis literature. */
const SAME_SECTION: Readonly<Record<string, readonly string[]>> = {
  literatura: REFERENCES,
  popisliterature: REFERENCES,
  popisoznakaimjernihjedinica: ['popisoznaka', 'popisoznakaijedinica'],
};
export const sameSectionNames = (term: string): readonly string[] => SAME_SECTION[term] ?? [];

export interface AbstractParts { hr: boolean; en: boolean; summary: boolean; keywords: boolean }

/**
 * "Sazetak i kljucne rijeci (na hrvatskom i engleskom jeziku)": zahtjev koji rad ispunjava kroz vise naslova.
 * `null` za sve ostale nazive, i za sazetak na jednom jeziku, koji ima vlastito pravilo o jezicnom paru.
 */
export function abstractParts(term: string): AbstractParts | null {
  const match = /^(sazetak)?[is]?(kljucnerijeci|kljucnimrijecima)?(?:na)?(hrvatskom?i)?(hrvatsk(?:om|i)|englesk(?:om|i))?(?:jeziku)?$/.exec(term);
  if (!match || (!match[1] && !match[2])) return null;
  const [, summary, keywords, both, language] = match;
  if (both && !language?.startsWith('englesk')) return null;
  if (!both && !(summary && keywords)) return null;
  const en = !!language?.startsWith('englesk');
  return { hr: !!both || !en, en, summary: !!summary, keywords: !!keywords };
}

const AUTHORSHIP = /^izjava(?:autora|studenta)?(?:$|o(?:autorstv|izvornost|samostaln|akademskojcestitost|autenticnost))/;
export const isAuthorshipStatement = (names: readonly string[]): boolean => names.some((name) => AUTHORSHIP.test(name));

/** Recenica izjave bez naslova: "Izjavljujem da sam ovaj rad izradila samostalno ...". */
export const isAuthorshipSentence = (text: string): boolean =>
  /^[^.!?]{0,160}?(?<!\p{L})izjavljujem(?!\p{L})[^.!?]{0,200}?(?<!\p{L})da(?!\p{L})[\s\S]{0,300}?(?:samostaln|(?:rezultat|djelo)\p{L}*\s+(?:isključivo\s+)?(?:moj|vlastit))/iu.test(text);
