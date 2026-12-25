import choices from '../../data/catalog/program-selection.json';
import type { UnitLike } from '../ui/work-selection';
import { programNames } from './program-names';
import { allUnits } from './catalog-loader';
import { WORK_TYPE_BY_LETTER } from './work-type-letters';

// Obje osi slijede katalog prije sortiranja. Test verified-split uspoređuje
// svaku odluku sa živim registrom, i kad se promijeni redoslijed jedinica.
const byUnit = new Map(allUnits().map((u, i) => [u.id, choices[i]?.split(',')]));
export function programSelection(unit?: UnitLike) {
  const options = new Map<string, string[]>();
  if (unit) {
    programNames(unit).forEach((name, i) => {
      const types = byUnit.get(unit.id)?.[i];
      if (types !== '-') options.set(name, [...types ?? ''].map((letter) => WORK_TYPE_BY_LETTER[letter]));
    });
  }
  return {
    programs: [...options.keys()].sort((a, b) => a.localeCompare(b, 'hr')),
    pick(name: string, current: string) {
      const types = options.get(name);
      return types?.length && !types.includes(current) ? types[0] : current;
    },
  };
}
