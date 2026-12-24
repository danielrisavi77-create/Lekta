/**
 * Tekst koji student vidi za brojcanu dosljednost. Dijele ga rezultatni panel i oznaceni pregled.
 * Prikazuju se samo provjere o istrazivanju (`study`): stara usporedba po tehnickom pojmu
 * ("stup", "okvir") ne razlikuje dva predmeta iste vrste pa bi ispravnom radu davala lazne nalaze.
 */
import type { NumericConflictCandidate } from './numeric-consistency';

export const NUMERIC_CONSISTENCY_TITLE = 'Brojke koje se ne slažu';

export interface NumericConflictText {
  title: string;
  message: string;
  paragraphIndexes: number[];
}

/** "120 (odlomak 3) i 95 (odlomak 8)": svaka vrijednost jednom, s prvim mjestom na kojem stoji. */
function valuesWithPlaces(c: NumericConflictCandidate): string {
  const places = c.values.map((value) => {
    const found = c.occurrences.find((o) => o.value === value);
    return found ? `${value} (odlomak ${found.paragraphIndex})` : value;
  });
  return `${places.slice(0, -1).join(', ')} i ${places[places.length - 1]}`;
}

export function describeNumericConflict(c: NumericConflictCandidate): NumericConflictText | null {
  if (!c.study || !c.occurrences.length) return null;
  const paragraphIndexes = [...new Set(c.occurrences.map((o) => o.paragraphIndex))];
  const at = paragraphIndexes[0];
  const kind = c.id.split('|')[0];
  const make = (title: string, message: string): NumericConflictText => ({ title, message, paragraphIndexes });
  switch (kind) {
    case 'uzorak':
      return make(
        'Veličina uzorka',
        `Veličina uzorka${c.subject ? ` (${c.subject})` : ''} navedena je s različitim brojevima: ${valuesWithPlaces(c)}. Provjerite odnose li se na istu skupinu.`,
      );
    case 'intervju':
      return make('Broj intervjua', `Broj intervjua naveden je različito: ${valuesWithPlaces(c)}. Provjerite odnose li se na iste intervjue.`);
    case 'razdoblje':
      return make(
        'Razdoblje istraživanja',
        `Za provedbu istraživanja navedena su različita razdoblja: ${valuesWithPlaces(c)}. Provjerite odnose li se na isto istraživanje.`,
      );
    case 'udio':
      return make('Udio i broj', `U odlomku ${at} piše ${c.values[0]}, a iz brojeva u istoj rečenici proizlazi ${c.values[1]}. Provjerite izračun.`);
    default:
      return make(
        'Zbroj po spolu',
        c.unit === '%'
          ? `U odlomku ${at} udjeli po spolu zajedno daju ${c.values[1]}. Provjerite udjele.`
          : `U odlomku ${at} zbroj po spolu je ${c.values[1]}, a kao ukupan broj naveden je ${c.values[0]}. Provjerite brojeve.`,
      );
  }
}
