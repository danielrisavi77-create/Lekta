/**
 * Savjeti uz sažetak i ključne riječi. Broj dolazi samo iz odabranog profila; bez propisane granice
 * savjet nema broja. Samo tekst, bez utjecaja na bodove.
 */
import { oblik } from '../broj.ts';

type Limit = number | null | undefined;

const words = (n: number): string => `najviše ${n} ${oblik(n, ['riječ', 'riječi', 'riječi'])}`;

/**
 * Zaseban Word dokument nakon obrane aplikacija prati samo za Pravni fakultet u Zagrebu
 * (`profileSubmissionBlueprint` u src/ui/submission-readiness.ts); oznake njegovih profila počinju s `pravo-`.
 */
const hasSeparateDocument = (definitionId: unknown): boolean => String(definitionId ?? '').startsWith('pravo-');

export function abstractAdvice(maxHr: Limit, maxEn: Limit, bothRequired: boolean, definitionId: unknown): string {
  const parts = [bothRequired ? 'Oba sažetka trebaju biti jasno naslovljena.' : 'Sažetak treba biti jasno naslovljen.'];
  if (maxHr && maxHr === maxEn) parts.push(`Svaki sažetak smije imati ${words(maxHr)}.`);
  else if (maxHr && maxEn) parts.push(`Hrvatski sažetak smije imati ${words(maxHr)}, a engleski ${words(maxEn)}.`);
  else if (maxHr) parts.push(`Hrvatski sažetak smije imati ${words(maxHr)}.`);
  else if (maxEn) parts.push(`Engleski sažetak smije imati ${words(maxEn)}.`);
  if (hasSeparateDocument(definitionId)) {
    parts.push('Zahtjevi zasebnog Word dokumenta nakon obrane prikazuju se u kartici Spremnost za predaju kad odabereš fazu nakon obrane.');
  }
  return parts.join(' ');
}

export const keywordAdvice = (definitionId: unknown): string =>
  'U samom radu ključne riječi trebaju biti jasno označene i odvojene zarezima ili točkom sa zarezom.'
  + (hasSeparateDocument(definitionId) ? ' Za zaseban dokument nakon obrane može vrijediti drugi raspon.' : '');
