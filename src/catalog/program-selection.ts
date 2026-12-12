import choices from '../../data/catalog/program-selection.json';
import type { UnitLike } from '../ui/work-selection';
import { programNames } from './program-names';

// Izlaz gen-verified-split koristi položaj imena prije sortiranja kataloga.
const byUnit: Record<string, (string[] | null)[]> = choices;
export function programSelection(unit?: UnitLike) {
  const options = new Map<string, string[]>();
  if (unit) {
    programNames(unit).forEach((name, i) => {
      const types = byUnit[unit.id]?.[i];
      if (types !== null) options.set(name, types ?? []);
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
